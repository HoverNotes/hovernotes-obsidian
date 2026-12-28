/** Shows, over the end of the note, that AI Notes is watching, and makes new notes stand out. None of it is saved in the note. */
import { type EditorState, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { type App, type MarkdownPostProcessorContext, MarkdownView, type TFile, setIcon } from "obsidian";
import { t } from "./i18n";
import type { Watching } from "./listener";
import { addToDock, dockedOver, dockMargins, leaveDock, placeDock } from "./note-dock";
import { formatTimestamp } from "./video-url";

export interface LiveState {
	/** Null once AI Notes is off and only the last notes are still being written. */
	watching: Watching | null;
	writing: { start: number; end: number } | null;
	offline: boolean;
	/** Null while there are plenty. */
	minutesLeft: number | null;
}

const FRESH_MS = 6_000;
/** Pictures load after the text around them, and push it down. */
const PICTURES_MS = 900;
const SETTLING_MS = [200, 600, 1_200, 2_400];
const ROOM = 24;
/** Room under the last notes when the note goes on to them. */
const BELOW = 24;

/** One line over the buttons for the video. Pressing it goes to the newest notes. */
class LiveCard {
	readonly el: HTMLElement;
	private readonly icon: HTMLElement;
	private readonly text: HTMLElement;
	private readonly minutes: HTMLElement;
	private readonly pictures: HTMLElement;
	private readonly count: HTMLElement;
	private shown = "";
	private latest = "";

	constructor(onPress: () => void) {
		this.el = createEl("button", { cls: "hn-live", attr: { type: "button" } });
		this.icon = this.el.createSpan({ cls: "hn-live-icon" });
		// The wave goes over the words, not over the room next to them.
		this.text = this.el.createSpan({ cls: "hn-live-text", attr: { role: "status" } }).createSpan();
		this.minutes = this.el.createSpan({ cls: "hn-live-minutes" });
		this.pictures = this.el.createSpan({ cls: "hn-live-pictures", attr: { "aria-hidden": "true" } });
		this.count = this.el.createSpan({ cls: "hn-live-count", attr: { "aria-hidden": "true" } });
		// The cursor stays where they are writing.
		this.el.addEventListener("mousedown", (evt) => evt.preventDefault());
		this.el.addEventListener("click", onPress);
	}

	update({ watching, writing, offline, minutesLeft }: LiveState): void {
		if (offline) this.say("wifi-off", t("No connection. Your notes will be added once you're back online."));
		else if (writing)
			this.say("loader-circle", t("Making your notes for {from}–{to}", { from: formatTimestamp(writing.start), to: formatTimestamp(writing.end) }), "is-writing");
		else if (watching?.now === "blocked") this.say("circle-alert", t("This video can't play here. Open it in your browser."));
		else if (watching?.now === "sign-in") this.say("log-in", t("The site asks you to sign in. Do that or close its window, and your notes go on."));
		else if (watching?.now === "waiting") this.say("hourglass", t("Waiting for the video to play"));
		else if (watching?.now === "paused") this.say("pause", t("Paused. Play the video and your notes go on."));
		else if (watching?.now === "muted") this.say("volume-x", t("The video is muted, so AI Notes can't hear it. Turn the sound on, even very low."));
		else if (watching?.now === "ad") this.say("hourglass", t("Waiting for the ad to end"));
		else if (watching) this.say("eye", t("HoverNotes is watching your video"), "is-watching");

		const minutes = minutesLeft === null ? "" : t("{minutes} min left", { minutes: String(minutesLeft) });
		if (this.minutes.textContent !== minutes) this.minutes.setText(minutes);

		// They stay while the last part is written up: it watches on meanwhile.
		const playing = watching?.now === "playing" ? watching : null;
		const latest = playing?.pictures.slice(-3) ?? [];
		const pictures = latest.map((picture) => picture.length).join();
		if (pictures !== this.latest) {
			this.latest = pictures;
			this.pictures.empty();
			for (const picture of latest) this.pictures.createEl("img", { attr: { src: `data:image/jpeg;base64,${picture}`, alt: "" } });
		}
		const left = playing && playing.secondsLeft !== null ? `${Math.max(0, Math.ceil(playing.secondsLeft))}s` : "";
		if (this.count.textContent !== left) this.count.setText(left);
	}

	private say(icon: string, text: string, state = ""): void {
		if (this.shown === text) return;
		this.shown = text;
		setIcon(this.icon, icon);
		this.text.setText(text);
		this.el.toggleClass("is-writing", state === "is-writing");
		this.el.toggleClass("is-watching", state === "is-watching");
	}
}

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

export const liveNotesExtension: Extension = [freshField, dockMargins];

export const editorOf = (view: MarkdownView): EditorView => (view.editor as unknown as { cm: EditorView }).cm;

const pageOf = (view: MarkdownView): HTMLElement =>
	view.previewMode.containerEl.querySelector<HTMLElement>(".markdown-preview-view") ?? view.previewMode.containerEl;
const leftBelow = (page: HTMLElement): number => page.scrollHeight - page.clientHeight - page.scrollTop;

export class LiveNotes {
	private readonly cards = new Map<MarkdownView, LiveCard>();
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
		for (const view of this.cards.keys()) {
			if (!view.contentEl.contains(target as Node | null)) continue;
			this.busyAt = Date.now();
			this.following.delete(view);
		}
	}

	isBusy(since = Date.now() - 5_000): boolean {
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
		for (const view of [...this.cards.keys()]) {
			if (open.has(view)) continue;
			this.hide(view);
		}
	}

	private show(view: MarkdownView, state: LiveState): void {
		let card = this.cards.get(view);
		if (!card) this.cards.set(view, (card = new LiveCard(() => view.file && this.reveal(view.file))));
		card.update(state);
		if (card.el.isConnected) placeDock(view);
		else addToDock(view, card.el, "top");
	}

	private hide(view: MarkdownView): void {
		const card = this.cards.get(view);
		if (!card) return;
		this.cards.delete(view);
		this.following.delete(view);
		leaveDock(view, card.el);
	}

	/** Show them where the notes will go. */
	reveal(file: TFile): void {
		const pressedAt = Date.now();
		const show = (): void => {
			if (this.isBusy(pressedAt)) return;
			for (const view of this.cards.keys()) if (view.file === file) this.toEnd(view);
		};
		show();
		// A note that was just opened grows while its pictures load.
		for (const later of SETTLING_MS) window.setTimeout(show, later);
	}

	private toEnd(view: MarkdownView): void {
		this.following.add(view);
		if (view.getMode() === "source") {
			const cm = editorOf(view);
			cm.dispatch({ effects: EditorView.scrollIntoView(cm.state.doc.length, { y: "end", yMargin: BELOW }) });
		} else pageOf(view).scrollTop = pageOf(view).scrollHeight;
	}

	/** Call it before the notes go in, and what it returns after. */
	follow(view: MarkdownView): (from: number) => void {
		const cm = editorOf(view);
		/** The part of the note that nothing lies over. */
		const box = (): { top: number; bottom: number } => {
			const { top, bottom } = cm.scrollDOM.getBoundingClientRect();
			return { top, bottom: bottom - dockedOver(view.containerEl) };
		};
		const last = cm.documentTop + cm.contentHeight - cm.defaultLineHeight;
		const seen = last > box().top && last < box().bottom;
		const stay = this.isBusy() || !(seen || this.following.has(view));
		if (!stay) this.following.add(view);
		return (from) => {
			const startedAt = Date.now();
			const move = (): void => {
				cm.requestMeasure({
					read: () => {
						const start = cm.documentTop + cm.lineBlockAt(Math.min(from, cm.state.doc.length)).top;
						const end = cm.documentTop + cm.contentHeight;
						return { start: start - box().top, over: end + BELOW - box().bottom, height: box().bottom - box().top };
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
		const pages = [...this.cards.keys()]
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
			() => cm.scrollDOM.scrollTop + cm.scrollDOM.clientHeight - dockedOver(view.containerEl) > cm.lineBlockAt(at()).top + ROOM * 3,
			() => cm.dispatch({ effects: EditorView.scrollIntoView(at(), { y: "start", yMargin: ROOM }) }),
		);
	}

	/** They're reading further up: don't pull them away. */
	private offer(view: MarkdownView, scroller: HTMLElement, reached: () => boolean, go: () => void): void {
		this.offers.get(view)?.();
		const { file } = view;
		const mode = view.getMode();
		const { workspace } = this.app;
		const button = view.contentEl.createEl("button", { cls: "hn-live-more", attr: { type: "button" } });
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
		for (const view of [...this.cards.keys()]) this.hide(view);
		for (const close of [...this.offers.values()]) close();
	}
}
