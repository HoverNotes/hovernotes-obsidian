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
import { formatTimestamp, parseTimestampSeconds, parseVideoUrl } from "./video-url";

const TIMESTAMP_LINK_RE =
	/\[(\d{1,2}:\d{2}(?::\d{2})?)\]\(((?:[^()\n]|\([^()\n]*\))+)\)/g;

export interface LivePreviewCallbacks {
	getSettings: () => HoverNotesSettings;
	onPlay: (req: PlaybackRequest) => void;
}

class TimestampWidget extends WidgetType {
	constructor(
		private readonly label: string,
		private readonly seconds: number,
		private readonly url: string,
		private readonly callbacks: LivePreviewCallbacks,
	) {
		super();
	}

	eq(other: TimestampWidget): boolean {
		return (
			other.label === this.label &&
			other.seconds === this.seconds &&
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
				"aria-label": `Play video at ${this.label}`,
				title: `Jump to ${this.label}`,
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

			const seconds = parseTimestampSeconds(match[1]);
			if (seconds === null) continue;
			const label = formatTimestamp(seconds);
			const url = match[2].trim();
			if (!parseVideoUrl(url)) continue;

			builder.add(
				start,
				end,
				Decoration.replace({
					widget: new TimestampWidget(label, seconds, url, callbacks),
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
