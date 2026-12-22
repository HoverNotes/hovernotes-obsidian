import { Prec, RangeSetBuilder, type Extension } from "@codemirror/state";
import {
	Decoration,
	ViewPlugin,
	WidgetType,
	type DecorationSet,
	type EditorView,
	type ViewUpdate,
} from "@codemirror/view";
import type { HoverNotesSettings, PlaybackRequest } from "./types";
import { formatMoment, MOMENT_LINK_SOURCE, parseMoment, parseVideoUrl } from "./video-url";
import { t } from "./i18n";

const TIMESTAMP_LINK_RE = new RegExp(MOMENT_LINK_SOURCE, "g");

export interface LivePreviewCallbacks {
	getSettings: () => HoverNotesSettings;
	onPlay: (req: PlaybackRequest) => void;
}

class TimestampWidget extends WidgetType {
	constructor(
		private readonly label: string,
		private readonly seconds: number,
		private readonly end: number | null,
		private readonly url: string,
		private readonly callbacks: LivePreviewCallbacks,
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

		return el;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

function buildDecorations(view: EditorView, callbacks: LivePreviewCallbacks): DecorationSet {
	const settings = callbacks.getSettings();
	if (!settings.enhanceTimestamps) return Decoration.none;

	// Only decorate in Live Preview (not raw Source Mode).
	if (!view.dom.closest(".is-live-preview")) return Decoration.none;

	const builder = new RangeSetBuilder<Decoration>();
	const selection = view.state.selection;

	for (const { from, to } of view.visibleRanges) {
		const text = view.state.doc.sliceString(from, to);
		TIMESTAMP_LINK_RE.lastIndex = 0;

		let match: RegExpExecArray | null;
		while ((match = TIMESTAMP_LINK_RE.exec(text)) !== null) {
			const start = from + match.index;
			const end = start + match[0].length;

			// Reveal raw Markdown whenever the user's cursor or selection touches the link.
			const cursorInside = selection.ranges.some(
				(range) => range.from <= end && range.to >= start,
			);
			if (cursorInside) continue;

			const moment = parseMoment(match[1]);
			if (!moment) continue;
			const label = formatMoment(moment.seconds, moment.end);
			const url = match[2].trim();
			if (!parseVideoUrl(url)) continue;

			builder.add(
				start,
				end,
				Decoration.replace({
					widget: new TimestampWidget(label, moment.seconds, moment.end, url, callbacks),
				}),
			);
		}
	}

	return builder.finish();
}

export function createLivePreviewExtension(callbacks: LivePreviewCallbacks): Extension {
	// Obsidian hides link syntax with its own decorations over the same text. Without the
	// highest precedence, badges vanish when the plugin is enabled while Obsidian is running.
	return Prec.highest(ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = buildDecorations(view, callbacks);
			}

			update(update: ViewUpdate): void {
				if (update.docChanged || update.viewportChanged || update.selectionSet) {
					this.decorations = buildDecorations(update.view, callbacks);
				}
			}
		},
		{
			decorations: (plugin) => plugin.decorations,
		},
	));
}
