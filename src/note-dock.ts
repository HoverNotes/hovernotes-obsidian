/** What floats over the end of a note: how AI Notes is doing, and the buttons for the video under that. */
import { EditorView } from "@codemirror/view";
import type { MarkdownView } from "obsidian";

/** Between the words and what floats under them. */
const GAP = 16;
/** Between them and the sides of the note. */
const EDGE = 12;

const dockIn = (pane: Element | null): HTMLElement | null => pane?.querySelector<HTMLElement>(":scope > .hn-note-dock") ?? null;

/** How much of the note's height they lie over. */
export function dockedOver(pane: HTMLElement): number {
	const dock = dockIn(pane);
	return dock ? pane.getBoundingClientRect().bottom - dock.getBoundingClientRect().top + GAP : 0;
}

/** The line they are on stays above it, however they get there. */
export const dockMargins = EditorView.scrollMargins.of((cm) => {
	const pane = cm.dom.closest<HTMLElement>(".workspace-leaf-content");
	return pane ? { bottom: dockedOver(pane) } : null;
});

export function addToDock(note: MarkdownView, el: HTMLElement, where: "top" | "bottom"): void {
	const pane = note.containerEl;
	const dock = dockIn(pane) ?? pane.createDiv({ cls: "hn-note-dock" });
	pane.addClass("hn-has-dock");
	if (where === "top") dock.prepend(el);
	else dock.append(el);
	placeDock(note);
}

export function leaveDock(note: MarkdownView, el: HTMLElement): void {
	el.remove();
	const dock = dockIn(note.containerEl);
	if (dock?.childElementCount) return placeDock(note);
	dock?.remove();
	note.containerEl.removeClass("hn-has-dock");
	note.containerEl.setCssProps({ "--hn-docked": "" });
}

/** In the middle of the words, and clear of Obsidian's status bar, which lies over the bottom right corner of the window. */
export function placeDock(note: MarkdownView): void {
	const pane = note.containerEl;
	const dock = dockIn(pane);
	if (!dock) return;
	const box = pane.getBoundingClientRect();
	const bar = pane.ownerDocument.querySelector(".status-bar")?.getBoundingClientRect();
	const over = bar?.height && box.right > bar.left ? Math.max(box.bottom - bar.top, 0) : 0;
	const text = note.contentEl.querySelector(note.getMode() === "preview" ? ".markdown-preview-sizer" : ".cm-content")?.getBoundingClientRect();
	const words = text?.width ? text : box;
	const middle = (words.left + words.right) / 2;
	const half = Math.max(Math.min(middle - box.left, box.right - middle) - EDGE, 0);
	dock.setCssProps({
		"--hn-status-bar": `${over}px`,
		"--hn-left": `${Math.round(middle - half - box.left)}px`,
		"--hn-room": `${Math.round(half * 2)}px`,
		"--hn-words": `${Math.round(words.width)}px`,
	});
	const before = parseFloat(pane.style.getPropertyValue("--hn-docked")) || 0;
	const now = Math.round(dockedOver(pane));
	if (now === before) return;
	pane.setCssProps({ "--hn-docked": `${now}px` });
	// It got taller, and may now lie over the line they are writing.
	const at = note.getMode() === "source" ? cursorPlace(note) : null;
	if (!at || at.bottom <= box.bottom - now || at.top >= box.bottom - before) return;
	const cursor = note.editor.getCursor();
	window.requestAnimationFrame(() => note.editor.scrollIntoView({ from: cursor, to: cursor }));
}

/** Where the cursor is in the window, or null when its line isn't drawn. */
function cursorPlace(note: MarkdownView): { top: number; bottom: number } | null {
	const { cm } = note.editor as unknown as { cm?: EditorView };
	return cm?.coordsAtPos(note.editor.posToOffset(note.editor.getCursor())) ?? null;
}
