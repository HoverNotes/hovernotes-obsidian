/** The ways in: "New video note" on Obsidian's New tab page, and a video button at the top of every note. */
import { MarkdownView, setIcon, type App } from "obsidian";
import { t } from "./i18n";

const LINE = "hn-new-tab-line";
const BUTTON = "hn-note-video";

/** That page isn't in Obsidian's public API. When it looks different one day, the line just isn't there. */
export function showOnNewTabs(app: App, onPress: () => void): void {
	for (const { view } of app.workspace.getLeavesOfType("empty")) {
		const list = view.containerEl.querySelector(".empty-state-action-list");
		const first = list?.querySelector<HTMLElement>(".empty-state-action");
		if (!first || list?.querySelector(`.${LINE}`)) continue;
		// It looks like the line above it, in every version of Obsidian and every theme.
		const line = first.cloneNode(true) as HTMLElement;
		const text = t("New video note");
		line.addClass(LINE);
		line.querySelector(".empty-state-hotkey")?.remove();
		const icon = line.querySelector("svg")?.parentElement;
		if (icon && icon !== line) setIcon(icon, "file-video");
		(line.querySelector<HTMLElement>(".text-button-label") ?? line).setText(text);
		if (line.hasAttribute("aria-label")) line.setAttribute("aria-label", text);
		line.addEventListener("click", onPress);
		first.after(line);
	}
}

export interface NoteButtonCallbacks {
	hasVideo: (note: MarkdownView) => boolean;
	onPress: (note: MarkdownView) => void;
}

export function showInNotes(app: App, { hasVideo, onPress }: NoteButtonCallbacks): void {
	for (const { view } of app.workspace.getLeavesOfType("markdown")) {
		if (!(view instanceof MarkdownView)) continue;
		const btn = view.containerEl.querySelector<HTMLElement>(`.${BUTTON}`) ?? view.addAction("circle-play", "", () => onPress(view));
		const has = hasVideo(view);
		if (btn.dataset.video === String(has)) continue;
		btn.addClass(BUTTON);
		btn.dataset.video = String(has);
		btn.setAttribute("aria-label", has ? t("Watch this note's video") : t("Add a video to this note"));
		setIcon(btn, has ? "circle-play" : "video");
	}
}

export function removeEntryPoints(app: App): void {
	app.workspace.iterateAllLeaves(({ view }) => view.containerEl.querySelectorAll(`.${LINE}, .${BUTTON}`).forEach((el) => el.remove()));
}
