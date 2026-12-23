import { Prec, RangeSetBuilder, StateField, type EditorState, type Extension } from "@codemirror/state";
import {
	Decoration,
	ViewPlugin,
	WidgetType,
	type DecorationSet,
	EditorView,
	type ViewUpdate,
} from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import type { HoverNotesSettings, PlaybackRequest, TimestampBlock, TimestampMatch } from "./types";
import { extractTimestampsFromMarkdown, findTimestampBlocks } from "./video-url";
import { siteName, t } from "./i18n";

export interface LivePreviewCallbacks {
	getSettings: () => HoverNotesSettings;
	/** The video of the note in this editor, for timestamps with an empty link. */
	ownVideo: (state: EditorState) => string | undefined;
	onPlay: (req: PlaybackRequest) => void;
	/** False while another plugin shows these code blocks. */
	showsBlocks: () => boolean;
}

class TimestampWidget extends WidgetType {
	constructor(
		private readonly label: string,
		private readonly seconds: number,
		private readonly end: number | null,
		private readonly url: string,
		private readonly callbacks: LivePreviewCallbacks,
		/** On a line of its own, in place of a code block. */
		private readonly block = false,
	) {
		super();
	}

	eq(other: TimestampWidget): boolean {
		return (
			other.label === this.label &&
			other.seconds === this.seconds &&
			other.end === this.end &&
			other.url === this.url
		);
	}

	toDOM(): HTMLElement {
		const el = createEl("a", {
			cls: "hn-timestamp hn-timestamp-live",
			href: this.url,
			attr: {
				target: "_blank",
				rel: "noopener noreferrer",
				"aria-label": t("Play video at {time}", { time: this.label }),
				title: t("Jump to {time}", { time: this.label }),
			},
		});

		el.dataset.hnSeconds = String(this.seconds);
		el.createSpan({ cls: "hn-play-triangle", text: "▶" });
		el.createSpan({ cls: "hn-time-label", text: this.label });

		el.addEventListener("mousedown", (evt) => {
			// Prevent CM6 from moving the cursor into the raw Markdown link before click fires.
			if (evt.button === 0 && !evt.altKey) {
				evt.preventDefault();
				evt.stopPropagation();
			}
		});

		el.addEventListener("click", (evt) => {
			if (evt.button !== 0 || evt.altKey) return;
			evt.preventDefault();
			evt.stopPropagation();

			const forceBrowser = evt.metaKey || evt.ctrlKey;
			this.callbacks.onPlay({
				url: this.url,
				seconds: this.seconds,
				end: this.end,
				label: this.label,
				forceBrowser,
			});
		});

		return this.block ? createDiv({ cls: "hn-timestamp-block" }, (line) => line.append(el)) : el;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

function buildDecorations(view: EditorView, moments: TimestampMatch[], callbacks: LivePreviewCallbacks): DecorationSet {
	const settings = callbacks.getSettings();
	if (!settings.enhanceTimestamps) return Decoration.none;

	// Only decorate in Live Preview (not raw Source Mode).
	if (!view.dom.closest(".is-live-preview")) return Decoration.none;

	const builder = new RangeSetBuilder<Decoration>();
	const selection = view.state.selection;

	for (const { label, seconds, end, url, lineNumber, from, to, inBlock } of moments) {
		if (inBlock) continue;
		const line = view.state.doc.line(lineNumber).from;
		// Reveal raw Markdown whenever the user's cursor or selection touches the link.
		if (selection.ranges.some((range) => range.from <= line + to && range.to >= line + from)) continue;
		builder.add(
			line + from,
			line + to,
			Decoration.replace({ widget: new TimestampWidget(label, seconds, end, url, callbacks) }),
		);
	}

	return builder.finish();
}

interface Blocks {
	found: TimestampBlock[];
	ownVideo: string | undefined;
	decorations: DecorationSet;
}

/** Only a state field may put one thing in place of several lines. */
function blockExtension(callbacks: LivePreviewCallbacks): Extension {
	const read = (state: EditorState): Omit<Blocks, "decorations"> => {
		const ownVideo = callbacks.ownVideo(state);
		return { ownVideo, found: findTimestampBlocks(state.doc.toString(), ownVideo) };
	};
	const show = (state: EditorState, { found, ownVideo }: Omit<Blocks, "decorations">): Blocks => {
		const live = state.field(editorLivePreviewField, false) && callbacks.getSettings().enhanceTimestamps && callbacks.showsBlocks();
		const decorations = (live ? found : []).flatMap(({ line, lastLine, moment, video }) => {
			const { from } = state.doc.line(line);
			const { to } = state.doc.line(lastLine);
			if (state.selection.ranges.some((range) => range.from <= to && range.to >= from)) return [];
			const widget = moment
				? new TimestampWidget(moment.label, moment.seconds, moment.end, moment.url, callbacks, true)
				: video && new TimestampWidget(siteName(video), video.seconds, null, video.originalUrl, callbacks, true);
			return widget ? [Decoration.replace({ widget, block: true }).range(from, to)] : [];
		});
		return { found, ownVideo, decorations: Decoration.set(decorations) };
	};
	return Prec.highest(
		StateField.define<Blocks>({
			create: (state) => show(state, read(state)),
			update: (value, tr) => {
				const newVideo = callbacks.ownVideo(tr.state) !== value.ownVideo;
				return show(tr.state, tr.docChanged || newVideo ? read(tr.state) : value);
			},
			provide: (field) => EditorView.decorations.from(field, ({ decorations }) => decorations),
		}),
	);
}

export function createLivePreviewExtension(callbacks: LivePreviewCallbacks): Extension {
	return [blockExtension(callbacks), linkExtension(callbacks)];
}

function linkExtension(callbacks: LivePreviewCallbacks): Extension {
	// Obsidian hides link syntax with its own decorations over the same text. Without the
	// highest precedence, badges vanish when the plugin is enabled while Obsidian is running.
	return Prec.highest(ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			private moments: TimestampMatch[] = [];
			private ownVideo: string | undefined;

			constructor(view: EditorView) {
				this.read(view);
				this.decorations = buildDecorations(view, this.moments, callbacks);
			}

			update(update: ViewUpdate): void {
				const newVideo = callbacks.ownVideo(update.state) !== this.ownVideo;
				if (update.docChanged || newVideo) this.read(update.view);
				if (update.docChanged || newVideo || update.viewportChanged || update.selectionSet) {
					this.decorations = buildDecorations(update.view, this.moments, callbacks);
				}
			}

			private read({ state }: EditorView): void {
				this.ownVideo = callbacks.ownVideo(state);
				this.moments = extractTimestampsFromMarkdown(state.doc.toString(), this.ownVideo);
			}
		},
		{
			decorations: (plugin) => plugin.decorations,
		},
	));
}
