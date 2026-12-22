import { FuzzySuggestModal, type App } from "obsidian";
import type { TranscriptSegment } from "./types";
import { t } from "./i18n";

export class TranscriptSearchModal extends FuzzySuggestModal<TranscriptSegment> {
	private readonly segments: TranscriptSegment[];
	private readonly onPick: (segment: TranscriptSegment) => void;

	constructor(
		app: App,
		segments: TranscriptSegment[],
		onPick: (segment: TranscriptSegment) => void,
	) {
		super(app);
		this.segments = segments;
		this.onPick = onPick;
		this.setPlaceholder(t("Search transcript"));
	}

	getItems(): TranscriptSegment[] {
		return this.segments;
	}

	getItemText(item: TranscriptSegment): string {
		return `${item.label} ${item.text}`;
	}

	renderSuggestion(match: { item: TranscriptSegment }, el: HTMLElement): void {
		const row = el.createDiv({ cls: "hn-picker-row hn-transcript-row" });
		row.createSpan({ cls: "hn-picker-time", text: match.item.label });
		const textWrap = row.createDiv({ cls: "hn-picker-text" });
		textWrap.createDiv({ cls: "hn-transcript-quote", text: match.item.text });
	}

	onChooseItem(item: TranscriptSegment): void {
		this.onPick(item);
	}
}
