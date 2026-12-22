import { FuzzySuggestModal, type App } from "obsidian";
import type { TimestampMatch } from "./types";
import { t } from "./i18n";

export class TimestampPickerModal extends FuzzySuggestModal<TimestampMatch> {
	private readonly items: TimestampMatch[];
	private readonly onPick: (item: TimestampMatch) => void;

	constructor(app: App, items: TimestampMatch[], onPick: (item: TimestampMatch) => void) {
		super(app);
		this.items = items;
		this.onPick = onPick;
		this.setPlaceholder(t("Jump to timestamp in current note"));
	}

	getItems(): TimestampMatch[] {
		return this.items;
	}

	getItemText(item: TimestampMatch): string {
		return `${item.label} ${item.context}`;
	}

	renderSuggestion(match: { item: TimestampMatch }, el: HTMLElement): void {
		const row = el.createDiv({ cls: "hn-picker-row" });
		row.createSpan({ cls: "hn-picker-time", text: match.item.label });
		const textWrap = row.createDiv({ cls: "hn-picker-text" });
		textWrap.createDiv({ cls: "hn-picker-context", text: match.item.context || t("Screenshot") });
		if (match.item.heading && match.item.heading !== match.item.context) {
			textWrap.createDiv({ cls: "hn-picker-heading", text: match.item.heading });
		}
	}

	onChooseItem(item: TimestampMatch): void {
		this.onPick(item);
	}
}
