import { setIcon, type App } from "obsidian";
import { t } from "./i18n";
import { chooseShortcut, shortcutFor } from "./shortcuts";
import type { ButtonLabel } from "./types";

/** `command` is the one that does the same as the button, so that hovering can show its shortcut. */
export function videoButton(app: App, parent: HTMLElement, icon: string, label: string, onClick: () => void, command?: string): HTMLElement {
	const btn = parent.createEl("button", { cls: "clickable-icon hn-watch-btn", attr: { type: "button" } });
	setIcon(btn, icon);
	if (command) {
		btn.dataset.hnCommand = command;
		// They may have changed it since the button was made.
		btn.addEventListener("mouseover", () => describe(app, btn, btn.dataset.hnLabel ?? label));
		btn.addEventListener("contextmenu", (evt) => {
			evt.preventDefault();
			chooseShortcut(app, command);
		});
	}
	describe(app, btn, label);
	// Keep the text cursor in the note, so the learner can go on typing.
	btn.addEventListener("mousedown", (evt) => evt.preventDefault());
	btn.addEventListener("click", onClick);
	return btn;
}

/** What a button says on hover: what it does, and under that the shortcut for it. */
export function describe(app: App, btn: HTMLElement, label: string): void {
	const { hnCommand: command } = btn.dataset;
	btn.dataset.hnLabel = label;
	const shortcut = command ? shortcutFor(app, command) : null;
	btn.setAttribute("aria-label", shortcut === null ? label : `${label}\n${shortcut || t("Right-click to set a shortcut")}`);
}

/** Room for words that can be long: they scroll by. */
export function scrollingText(btn: HTMLElement, text = ""): void {
	btn.createSpan({ cls: "hn-scroll" }).createSpan({ cls: "hn-scroll-text", text });
}

/** For a button that says something else while it's on. */
export function showLabel(app: App, btn: HTMLElement, { text, hint, on }: ButtonLabel): void {
	const span = btn.querySelector<HTMLElement>(".hn-scroll-text") ?? btn.querySelector("span");
	if (span && span.textContent !== text) {
		span.setText(text);
		// As fast for a long title as for a short one.
		span.setCssProps({ "--hn-letters": String(text.length) });
	}
	if (btn.dataset.hnLabel !== hint) describe(app, btn, hint);
	btn.toggleClass("is-active", on);
	btn.setAttribute("aria-pressed", String(on));
}
