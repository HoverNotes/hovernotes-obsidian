/** Shows, in the note itself, that AI Notes is watching and where the next notes will go. None of it is saved in the note. */
import { type EditorState, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { type App, type MarkdownPostProcessorContext, MarkdownView, type TFile, setIcon } from "obsidian";
import { t } from "./i18n";
import type { Watching } from "./listener";
import { formatTimestamp } from "./video-url";

export interface LiveState {
	/** Null once AI Notes is off and only the last notes are still being written. */
	watching: Watching | null;
	writing: { start: number; end: number } | null;
	offline: boolean;
}

const FRESH_MS = 6_000;
/** Pictures load after the text around them, and push it down. */
const PICTURES_MS = 900;
const SETTLING_MS = [200, 600, 1_200, 2_400];
const ROOM = 24;
/** Obsidian's status bar lies over the end of the note. */
const BELOW = 48;
/** The live block with two lines. */
const BLOCK = 84;
/** The brief block and the space around it. */
const BRIEF = 92;

class LiveBlock {
	readonly el: HTMLElement;
	private readonly rows: HTMLElement;
	private shown = "";

	/** `brief`: one line, for when the end of the note is off screen. */
	constructor(private readonly brief = false) {
		this.el = brief
			? createEl("button", { cls: "hn-live hn-live-brief", attr: { type: "button" } })
			: createDiv({ cls: "hn-live", attr: { role: "status" } });
		this.rows = this.el.createDiv({ cls: "hn-live-rows" });
	}

	update(state: LiveState): void {
		const { watching, writing, offline } = state;
		const shown = JSON.stringify([writing, offline, watching?.now, watching?.pictures.length, watching?.pictures[0]?.length]);
		if (shown !== this.shown) {
			this.shown = shown;
			this.rows.empty();
			if (offline) this.row("wifi-off", t("No connection. Your notes will be added once you're back online."));
			else if (writing)
				this.row(
					"loader-circle",
					t("Making your notes for {from}–{to}", { from: formatTimestamp(writing.start), to: formatTimestamp(writing.end) }),
				).addClass("is-writing");
			if (watching && !(this.brief && (writing || offline))) this.watchingRow(watching);
		}
		const left = watching?.now === "playing" && watching.secondsLeft !== null ? `${Math.max(0, Math.ceil(watching.secondsLeft))}s` : "";
		const count = this.el.querySelector(".hn-live-count");
		if (count && count.textContent !== left) count.setText(left);
	}

	private watchingRow({ now, pictures }: Watching): void {
		if (now === "paused") this.row("pause", t("Paused. Play the video and your notes go on."));
		else if (now === "muted") this.row("volume-x", t("The video is muted, so AI Notes can't hear it. Turn the sound on, even very low."));
		else if (now === "ad") this.row("hourglass", t("Waiting for the ad to end"));
		else {
			const row = this.row("eye", t("HoverNotes is watching your video"));
			row.addClass("is-watching");
			const seen = row.createDiv({ cls: "hn-live-pictures", attr: { "aria-hidden": "true" } });
			for (const picture of pictures.slice(-3)) seen.createEl("img", { attr: { src: `data:image/jpeg;base64,${picture}`, alt: "" } });
			row.createSpan({ cls: "hn-live-count", attr: { "aria-hidden": "true" } });
		}
	}

	private row(icon: string, text: string): HTMLElement {
		const row = this.rows.createDiv({ cls: "hn-live-row" });
		setIcon(row.createSpan({ cls: "hn-live-icon" }), icon);
		row.createSpan({ cls: "hn-live-text", text });
		return row;
	}
}

class LiveWidget extends WidgetType {
	constructor(readonly block: LiveBlock) {
		super();
	}

	eq(other: LiveWidget): boolean {
		return other.block === this.block;
	}

	get estimatedHeight(): number {
		return BLOCK;
	}

	toDOM(): HTMLElement {
		return this.block.el;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

const setBlock = StateEffect.define<LiveBlock | null>();
const blockField = StateField.define<LiveBlock | null>({
	create: () => null,
	update: (value, tr) => tr.effects.reduce<LiveBlock | null>((block, effect) => (effect.is(setBlock) ? effect.value : block), value),
	provide: (field) =>
		EditorView.decorations.compute([field, "doc"], (state) => {
			const block = state.field(field);
			return block
				? Decoration.set(Decoration.widget({ widget: new LiveWidget(block), block: true, side: 1 }).range(state.doc.length))
				: Decoration.none;
		}),
});

/** The notes that just came in. Send it along with them. */
export const markFresh = StateEffect.define<{ from: number; to: number } | null>();
const freshLines = (state: EditorState, from: number, to: number): DecorationSet => {
	const lines = [];
	for (let n = state.doc.lineAt(from).number, i = 0; n <= state.doc.lineAt(to).number; n++) {
		const line = state.doc.line(n);
		if (line.from < from) continue;
		lines.push(Decoration.line({ class: "hn-fresh", attributes: { style: `--hn-nth:${Math.min(i++, 16)}` } }).range(line.from));
	}
	return Decoration.set(lines);
};
const freshField = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(value, tr) {
		let lines = value.map(tr.changes);
		for (const effect of tr.effects) {
			if (effect.is(markFresh)) lines = effect.value ? freshLines(tr.state, effect.value.from, effect.value.to) : Decoration.none;
		}
		return lines;
	},
	provide: (field) => EditorView.decorations.from(field),
});

/** Keeps the line they type on above the brief block. */
const clearOfBrief = EditorView.scrollMargins.of((cm) =>
	cm.dom.closest(".view-content")?.querySelector(":scope > .hn-live-brief.is-away") ? { bottom: BRIEF } : null,
);

export const liveNotesExtension: Extension = [blockField, freshField, clearOfBrief];

export const editorOf = (view: MarkdownView): EditorView => (view.editor as unknown as { cm: EditorView }).cm;

const pageOf = (view: MarkdownView): HTMLElement =>
	view.previewMode.containerEl.querySelector<HTMLElement>(".markdown-preview-view") ?? view.previewMode.containerEl;
const leftBelow = (page: HTMLElement): number => page.scrollHeight - page.clientHeight - page.scrollTop;

export class LiveNotes {
	private readonly blocks = new Map<MarkdownView, LiveBlock>();
	private readonly briefs = new Map<MarkdownView, { block: LiveBlock; place: () => void; remove: () => void }>();
	/** Notes left where we last scrolled them, so they go on to the next notes. */
	private readonly following = new Set<MarkdownView>();
	/** When they last typed, clicked or scrolled in one: then it stays where it is. */
	private busyAt = 0;
	/** The "New notes" buttons on screen, and how to take them away. */
	private readonly offers = new Map<MarkdownView, () => void>();
	/** The notes that just came in, for Reading view. */
	private fresh: { path: string; line: number; sections: HTMLElement[] } | null = null;

	constructor(private readonly app: App) {}

	busy(target: EventTarget | null): void {
		for (const view of this.blocks.keys()) {
			if (!view.contentEl.contains(target as Node | null)) continue;
			this.busyAt = Date.now();
			this.following.delete(view);
		}
	}

	private isBusy(since = Date.now() - 5_000): boolean {
		return this.busyAt > since;
	}

	/** Called again and again: notes get opened, closed and switched to Reading view meanwhile. */
	sync(stateFor: (file: TFile) => LiveState | null): void {
		const open = new Set<MarkdownView>();
		for (const { view } of this.app.workspace.getLeavesOfType("markdown")) {
			if (!(view instanceof MarkdownView)) continue;
			open.add(view);
			const state = view.file && stateFor(view.file);
			if (state) this.show(view, state);
			else this.hide(view);
		}
		for (const view of [...this.blocks.keys()]) {
			if (open.has(view)) continue;
			this.blocks.delete(view);
			this.forget(view);
		}
	}

	private show(view: MarkdownView, state: LiveState): void {
		let block = this.blocks.get(view);
		if (!block) this.blocks.set(view, (block = new LiveBlock()));
		const height = block.el.offsetHeight;
		block.update(state);
		const cm = editorOf(view);
		if (view.getMode() === "source") {
			if (cm.state.field(blockField, false) !== block) cm.dispatch({ effects: setBlock.of(block) });
			else if (block.el.offsetHeight !== height) cm.requestMeasure();
			this.showBrief(view, block, state);
			return;
		}
		this.briefs.get(view)?.remove();
		if (cm.state.field(blockField, false)) cm.dispatch({ effects: setBlock.of(null) });
		const page = pageOf(view);
		if (block.el.parentElement !== page) page.append(block.el);
	}

	private showBrief(view: MarkdownView, { el }: LiveBlock, state: LiveState): void {
		let brief = this.briefs.get(view);
		if (!brief) {
			const cm = editorOf(view);
			const block = new LiveBlock(true);
			const place = (): void =>
				cm.requestMeasure({
					key: block,
					read: () => !el.isConnected || el.getBoundingClientRect().top > cm.scrollDOM.getBoundingClientRect().bottom - BELOW,
					write: (away) => block.el.toggleClass("is-away", away),
				});
			const remove = (): void => {
				this.briefs.delete(view);
				cm.scrollDOM.removeEventListener("scroll", place);
				block.el.remove();
			};
			cm.scrollDOM.addEventListener("scroll", place, { passive: true });
			block.el.addEventListener("click", () => view.file && this.reveal(view.file));
			view.contentEl.append(block.el);
			this.briefs.set(view, (brief = { block, place, remove }));
		}
		brief.block.update(state);
		brief.place();
	}

	private forget(view: MarkdownView): void {
		this.briefs.get(view)?.remove();
		this.following.delete(view);
	}

	private hide(view: MarkdownView): void {
		const block = this.blocks.get(view);
		if (!block) return;
		this.blocks.delete(view);
		this.forget(view);
		// The last notes are in, and they may still be reading further up.
		const more = block.el.querySelector(".hn-live-more");
		if (more) view.contentEl.append(more);
		const cm = editorOf(view);
		if (cm.state.field(blockField, false)) cm.dispatch({ effects: setBlock.of(null) });
		block.el.remove();
	}

	/** Show them where the notes will go. */
	reveal(file: TFile): void {
		const pressedAt = Date.now();
		const show = (): void => {
			if (this.isBusy(pressedAt)) return;
			for (const view of this.blocks.keys()) if (view.file === file) this.toEnd(view);
		};
		show();
		// A note that was just opened grows while its pictures load.
		for (const later of SETTLING_MS) window.setTimeout(show, later);
	}

	private toEnd(view: MarkdownView): void {
		this.following.add(view);
		if (view.getMode() === "source") {
			const cm = editorOf(view);
			this.briefs.get(view)?.block.el.removeClass("is-away");
			// It has no height while the end of the note is off screen.
			const height = this.blocks.get(view)?.el.offsetHeight || BLOCK;
			cm.dispatch({ effects: EditorView.scrollIntoView(cm.state.doc.length, { y: "end", yMargin: height + BELOW }) });
		} else pageOf(view).scrollTop = pageOf(view).scrollHeight;
	}

	/** Call it before the notes go in, and what it returns after. */
	follow(view: MarkdownView): (from: number) => void {
		const cm = editorOf(view);
		const box = (): DOMRect => cm.scrollDOM.getBoundingClientRect();
		const el = this.blocks.get(view)?.el;
		const seen = !!el?.isConnected && el.getBoundingClientRect().top < box().bottom && el.getBoundingClientRect().bottom > box().top;
		const stay = this.isBusy() || !(seen || this.following.has(view));
		if (!stay) this.following.add(view);
		return (from) => {
			const startedAt = Date.now();
			const move = (): void => {
				cm.requestMeasure({
					read: () => {
						const start = cm.documentTop + cm.lineBlockAt(Math.min(from, cm.state.doc.length)).top;
						const end = cm.documentTop + cm.contentHeight;
						const bottom = el?.isConnected ? el.getBoundingClientRect().bottom : end;
						return { start: start - box().top, over: bottom + BELOW - box().bottom, height: box().height };
					},
					write: ({ start, over, height }) => {
						if (stay) {
							if (start > height - ROOM) this.offerIn(view, from);
							return;
						}
						// All of the new notes if they fit, or else from their first line.
						const by = Math.min(over, start - ROOM);
						if (by > 1) cm.scrollDOM.scrollBy({ top: by, behavior: "smooth" });
					},
				});
			};
			move();
			window.setTimeout(() => {
				if (!stay && !this.isBusy(startedAt)) move();
			}, PICTURES_MS);
			window.setTimeout(() => cm.dispatch({ effects: markFresh.of(null) }), FRESH_MS);
		};
	}

	/** The same for Reading view. Call what it returns just before the notes are saved. */
	followReading(file: TFile): (line: number) => void {
		const pages = [...this.blocks.keys()]
			.filter((view) => view.file === file && view.getMode() === "preview")
			.map((view) => {
				const page = pageOf(view);
				const stay = this.isBusy() || !(leftBelow(page) <= ROOM * 3 || this.following.has(view));
				if (!stay) this.following.add(view);
				return { view, page, stay, height: page.scrollHeight };
			});
		return (line) => {
			const startedAt = Date.now();
			this.settle();
			const fresh = (this.fresh = { path: file.path, line, sections: [] });
			window.setTimeout(() => this.fresh === fresh && this.settle(), FRESH_MS);
			for (const { view, page, stay, height } of pages) {
				const go = (smooth: boolean): void => {
					const first = page.querySelector(".hn-fresh");
					if (!first) return view.previewMode.applyScroll(line);
					const by = Math.min(leftBelow(page), first.getBoundingClientRect().top - page.getBoundingClientRect().top - ROOM);
					page.scrollBy({ top: by, behavior: smooth ? "smooth" : "auto" });
				};
				const move = (): void => {
					if (page.scrollHeight === height || view.getMode() !== "preview" || view.file !== file) return;
					if (!stay && !this.isBusy(startedAt)) go(true);
					else if (leftBelow(page) > ROOM * 3) this.offer(view, page, () => leftBelow(page) < ROOM * 3, () => go(false));
				};
				window.setTimeout(move, PICTURES_MS);
				if (!stay) window.setTimeout(move, PICTURES_MS * 2);
			}
		};
	}

	onRender(el: HTMLElement, context: MarkdownPostProcessorContext): void {
		const { fresh } = this;
		if (!fresh || context.sourcePath !== fresh.path) return;
		const section = context.getSectionInfo(el);
		if (!section || section.lineStart < fresh.line) return;
		el.addClass("hn-fresh");
		el.style.setProperty("--hn-nth", String(Math.min(fresh.sections.push(el) - 1, 16)));
	}

	/** They're no longer new, also when they scroll back to them. */
	private settle(): void {
		for (const el of this.fresh?.sections ?? []) el.removeClass("hn-fresh");
		this.fresh = null;
	}

	private offerIn(view: MarkdownView, from: number): void {
		const cm = editorOf(view);
		const at = (): number => Math.min(from, cm.state.doc.length);
		this.offer(
			view,
			cm.scrollDOM,
			() => cm.scrollDOM.scrollTop + cm.scrollDOM.clientHeight > cm.lineBlockAt(at()).top + ROOM * 3,
			() => cm.dispatch({ effects: EditorView.scrollIntoView(at(), { y: "start", yMargin: ROOM }) }),
		);
	}

	/** They're reading further up: don't pull them away. */
	private offer(view: MarkdownView, scroller: HTMLElement, reached: () => boolean, go: () => void): void {
		this.offers.get(view)?.();
		const { file } = view;
		const mode = view.getMode();
		const { workspace } = this.app;
		// In Reading view the block stays at the bottom of the screen, so the button goes on top of it.
		const parent = (mode === "preview" && this.blocks.get(view)?.el) || view.contentEl;
		const button = parent.createEl("button", { cls: "hn-live-more", attr: { type: "button" } });
		setIcon(button.createSpan(), "arrow-down");
		button.createSpan({ text: t("New notes") });
		const close = (): void => {
			button.remove();
			this.offers.delete(view);
			workspace.offref(switched);
			workspace.offref(opened);
			scroller.removeEventListener("scroll", onScroll);
		};
		// Another note, or Reading view turned on or off: it would lead nowhere.
		const check = (): void => {
			if (view.file !== file || view.getMode() !== mode) close();
		};
		const switched = workspace.on("layout-change", check);
		const opened = workspace.on("file-open", check);
		this.offers.set(view, close);
		const onScroll = (): void => {
			if (!button.isConnected || reached()) close();
		};
		scroller.addEventListener("scroll", onScroll, { passive: true });
		button.addEventListener("click", () => {
			go();
			this.following.add(view);
			close();
		});
	}

	close(): void {
		for (const view of [...this.blocks.keys()]) this.hide(view);
		for (const close of [...this.offers.values()]) close();
	}
}
