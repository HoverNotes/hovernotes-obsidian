import { getLanguage, setIcon, setTooltip } from "obsidian";
import { type CaptionTrack, type Cue, lineAt, preferredTrack } from "./captions";
import type { Chapter } from "./chapters";
import { formatTimestamp } from "./video-url";
import { t } from "./i18n";

/** How long a page gets to show its captions once the video is running. */
const FIND_TRIES = 12;
/** After that, look now and then: an ad can come before the lesson. */
const LATE_TICKS = 10;
const LAST_TICK = 400;
/** Some sites hand over subtitles a few minutes at a time, as the video loads. */
const REFRESH_MS = 8000;

export interface TranscriptCallbacks {
	tracks: () => Promise<CaptionTrack[]>;
	lines: (track: CaptionTrack) => Promise<Cue[]>;
	seek: (seconds: number) => void;
	quote: (text: string, seconds: number) => void;
	/** False when there was no note to save it with. */
	save: (lines: Cue[]) => Promise<boolean>;
	/** Give the text cursor back to the note. */
	backToNote: () => void;
	chosenLanguage: () => string | null;
	onLanguage: (lang: string) => void;
	/** Local videos: choose a subtitle file. */
	pickFile?: () => void;
	/** There is a transcript, or there isn't one yet. */
	onFound: (found: boolean) => void;
}

/** What is being said, under the video: read along, search, jump, and quote into the note. */
export class TranscriptPanel {
	lines: Cue[] = [];
	private readonly el: HTMLElement;
	private readonly listEl: HTMLElement;
	private readonly searchEl: HTMLInputElement;
	private readonly languageEl: HTMLSelectElement;
	private readonly saveBtn: HTMLElement;
	private readonly followBtn: HTMLElement;
	private readonly quoteBtn: HTMLElement;
	private readonly selectionBtn: HTMLElement;
	private rows: HTMLElement[] = [];
	private chapters: Chapter[] = [];
	private messageText = "";
	private tracks: CaptionTrack[] = [];
	private track: CaptionTrack | null = null;
	private current = -1;
	private following = true;
	private tries = 0;
	private refreshedAt = 0;
	private busy = false;
	private closed = false;

	constructor(
		parent: HTMLElement,
		private readonly callbacks: TranscriptCallbacks,
	) {
		this.el = parent.createDiv({ cls: "hn-transcript" });
		const bar = this.el.createDiv({ cls: "hn-transcript-bar" });
		this.searchEl = bar.createEl("input", {
			cls: "hn-transcript-search",
			attr: { type: "search", placeholder: t("Search transcript"), "aria-label": t("Search transcript") },
		});
		this.searchEl.addEventListener("input", () => this.filter());
		this.searchEl.addEventListener("keydown", (evt) => {
			if (evt.key === "Escape") {
				this.searchEl.value = "";
				this.filter();
				callbacks.backToNote();
			} else if (evt.key === "Enter") {
				const at = this.rows.findIndex((row) => !row.hasClass("is-hidden"));
				if (at >= 0 && this.searchEl.value.trim()) callbacks.seek(this.lines[at].start);
			}
		});
		this.languageEl = bar.createEl("select", { cls: "dropdown", attr: { "aria-label": t("Transcript language") } });
		this.languageEl.addEventListener("change", () => {
			const track = this.tracks[this.languageEl.selectedIndex];
			callbacks.onLanguage(track.lang);
			void this.open(track);
		});
		if (callbacks.pickFile) this.iconButton(bar, "file-plus", t("Choose a subtitle file"), callbacks.pickFile);
		this.saveBtn = this.iconButton(bar, "download", t("Save the transcript in your vault"), () => {
			void callbacks.save(this.lines).then((saved) => saved && this.saveBtn.hide());
		});

		this.listEl = this.el.createDiv({ cls: "hn-transcript-lines" });
		this.listEl.addEventListener("wheel", () => this.setFollowing(false), { passive: true });
		this.listEl.addEventListener("scroll", () => this.selectionBtn.hide());
		this.listEl.addEventListener("click", (evt) => this.onClick(evt));
		this.listEl.addEventListener("mouseup", () => window.setTimeout(() => this.onSelect()));
		this.listEl.addEventListener("mouseover", (evt) => {
			const row = (evt.target as HTMLElement).closest<HTMLElement>(".hn-transcript-line");
			if (row && this.quoteBtn.parentElement !== row) row.append(this.quoteBtn);
		});

		this.quoteBtn = createEl("button", { cls: "clickable-icon hn-transcript-quote-btn", attr: { type: "button" } });
		setIcon(this.quoteBtn, "text-quote");
		setTooltip(this.quoteBtn, t("Add to your note"));
		this.selectionBtn = this.floatingButton("text-quote", t("Add to your note"), () => this.quoteSelection());
		this.followBtn = this.floatingButton("arrow-down", t("Follow the video"), () => {
			this.setFollowing(true);
			this.reveal();
		});
		this.followBtn.addClass("hn-transcript-follow");
		this.languageEl.hide();
		this.saveBtn.hide();
		this.message(t("Looking for captions…"));
	}

	close(): void {
		this.closed = true;
		this.el.remove();
	}

	focusSearch(): void {
		this.searchEl.focus();
		this.searchEl.select();
	}

	/** The line being said now, for the "add what was just said" command. */
	quoteNow(seconds: number): boolean {
		// Someone reacting to a line that has only just ended means that one.
		const at = lineAt(this.lines, seconds - 1);
		const line = this.lines[Math.max(0, at)];
		if (!line) return false;
		this.callbacks.quote(line.text, line.start);
		return true;
	}

	/** Runs with the player, a few times a second. */
	tick(seconds: number): void {
		if (this.busy) return;
		if (!this.track) {
			this.tries++;
			if (this.tries <= FIND_TRIES || (this.tries % LATE_TICKS === 0 && this.tries < LAST_TICK)) void this.find();
			return;
		}
		if (this.track.id.startsWith("track:") && Date.now() - this.refreshedAt > REFRESH_MS) void this.refresh();
		const at = lineAt(this.lines, seconds);
		if (at === this.current) return;
		this.rows[this.current]?.removeClass("is-current");
		this.rows[at]?.addClass("is-current");
		this.current = at;
		if (this.following) this.reveal();
	}

	/** Look again, for example after choosing a subtitle file. */
	reload(id?: string): void {
		this.track = null;
		this.tries = 0;
		void this.find(id);
	}

	private async find(id?: string): Promise<void> {
		this.busy = true;
		const tracks = await this.callbacks.tracks().catch(() => []);
		this.busy = false;
		if (this.closed) return;
		if (tracks.length === 0) {
			if (this.tries === FIND_TRIES) {
				this.message(this.callbacks.pickFile ? t("No subtitles found. Choose a subtitle file to read along.") : t("This video has no captions."));
				this.callbacks.onFound(false);
			}
			return;
		}
		this.tracks = tracks;
		this.callbacks.onFound(true);
		const track =
			tracks.find((item) => item.id === id) ??
			preferredTrack(tracks, this.callbacks.chosenLanguage(), getLanguage());
		this.languageEl.empty();
		for (const item of tracks) this.languageEl.createEl("option", { text: item.label === "Captions" ? t("Captions") : item.label });
		this.languageEl.toggle(tracks.length > 1);
		if (track) await this.open(track);
	}

	private async open(track: CaptionTrack): Promise<void> {
		this.track = track;
		this.busy = true;
		this.languageEl.selectedIndex = this.tracks.indexOf(track);
		this.setLines([]);
		this.message(t("Loading transcript…"));
		const lines = await this.callbacks.lines(track).catch(() => []);
		this.busy = false;
		this.refreshedAt = Date.now();
		if (this.closed || this.track !== track) return;
		if (lines.length) this.setLines(lines);
		else if (!track.id.startsWith("track:")) this.message(t("The captions for this video didn't load."));
	}

	private async refresh(): Promise<void> {
		const { track } = this;
		if (!track) return;
		this.busy = true;
		const lines = await this.callbacks.lines(track).catch(() => []);
		this.busy = false;
		this.refreshedAt = Date.now();
		const same = lines.length === this.lines.length && lines[lines.length - 1]?.text === this.lines[this.lines.length - 1]?.text;
		if (this.closed || this.track !== track || !lines.length || same) return;
		const { scrollTop } = this.listEl;
		this.setLines(lines);
		if (!this.following) this.listEl.scrollTop = scrollTop;
	}

	private message(text: string): void {
		this.messageText = text;
		this.lines = [];
		this.show();
	}

	/** They become headings between the lines. */
	setChapters(chapters: Chapter[]): void {
		if (chapters.length === 0 && this.chapters.length === 0) return;
		this.chapters = chapters;
		const { scrollTop } = this.listEl;
		this.show();
		this.listEl.scrollTop = scrollTop;
	}

	private setLines(lines: Cue[]): void {
		this.lines = lines;
		this.messageText = "";
		this.show();
	}

	private show(): void {
		const { lines, chapters, messageText } = this;
		this.current = -1;
		this.el.toggleClass("is-empty", lines.length === 0);
		this.saveBtn.toggle(lines.length > 0 && this.track?.id !== "note");
		this.quoteBtn.remove();
		this.listEl.empty();
		if (messageText) this.listEl.createDiv({ cls: "hn-transcript-message", text: messageText });
		let next = 0;
		const addChapters = (until: number): void => {
			for (; next < chapters.length && chapters[next].start <= until; next++) {
				const heading = this.listEl.createDiv({ cls: "hn-transcript-chapter", attr: { "data-chapter": next } });
				heading.createSpan({ cls: "hn-transcript-time", text: formatTimestamp(chapters[next].start) });
				heading.createSpan({ text: chapters[next].title });
			}
		};
		this.rows = lines.map((line, i) => {
			// A sentence that runs into the next chapter still belongs to the one it started in.
			addChapters(line.start + 0.5);
			const row = this.listEl.createDiv({ cls: "hn-transcript-line", attr: { "data-line": i } });
			row.createSpan({ cls: "hn-transcript-time", text: formatTimestamp(line.start) });
			row.createSpan({ cls: "hn-transcript-text", text: line.text });
			return row;
		});
		addChapters(Infinity);
		if (this.searchEl.value.trim()) this.filter();
	}

	private filter(): void {
		const query = this.searchEl.value.trim().toLowerCase();
		let found = 0;
		this.lines.forEach((line, i) => {
			const row = this.rows[i];
			const at = query ? line.text.toLowerCase().indexOf(query) : -1;
			row.toggleClass("is-hidden", !!query && at < 0);
			const textEl = row.children[1] as HTMLElement;
			textEl.setText(line.text);
			if (at < 0) return;
			found++;
			textEl.empty();
			textEl.appendText(line.text.slice(0, at));
			textEl.createEl("mark", { text: line.text.slice(at, at + query.length) });
			textEl.appendText(line.text.slice(at + query.length));
		});
		this.el.toggleClass("has-no-match", !!query && found === 0);
		this.el.toggleClass("is-searching", !!query);
		if (!query) this.setFollowing(true);
		this.reveal();
	}

	private reveal(): void {
		const row = this.rows[this.current];
		if (!row || this.searchEl.value.trim()) return;
		const top = row.offsetTop - this.listEl.clientHeight / 3;
		this.listEl.scrollTo({ top, behavior: Math.abs(top - this.listEl.scrollTop) < 400 ? "smooth" : "auto" });
	}

	private setFollowing(on: boolean): void {
		this.following = on;
		this.followBtn.toggle(!on && this.lines.length > 0 && !this.searchEl.value.trim());
	}

	private onClick(evt: MouseEvent): void {
		const target = evt.target as HTMLElement;
		const chapter = this.chapters[Number(target.closest<HTMLElement>(".hn-transcript-chapter")?.dataset.chapter)];
		const row = target.closest<HTMLElement>(".hn-transcript-line");
		const line = this.lines[Number(row?.dataset.line)];
		if (this.selected()) return;
		if (chapter) this.goTo(chapter.start);
		if (!line) return;
		if (target.closest(".hn-transcript-quote-btn")) {
			this.callbacks.quote(line.text, line.start);
			return;
		}
		this.goTo(line.start);
	}

	private goTo(seconds: number): void {
		this.callbacks.seek(seconds);
		this.setFollowing(true);
		this.callbacks.backToNote();
	}

	private selected(): { text: string; line: Cue; range: Range } | null {
		const selection = activeWindow.getSelection();
		if (!selection || selection.isCollapsed || !this.listEl.contains(selection.anchorNode)) return null;
		const range = selection.getRangeAt(0);
		const start = range.startContainer.instanceOf(Element) ? range.startContainer : range.startContainer.parentElement;
		const line = this.lines[Number(start?.closest<HTMLElement>(".hn-transcript-line")?.dataset.line)];
		const text = selection.toString().replace(/\s+/g, " ").trim();
		return line && text ? { text, line, range } : null;
	}

	private onSelect(): void {
		const selected = this.selected();
		this.selectionBtn.toggle(!!selected);
		if (!selected) return;
		const box = this.el.getBoundingClientRect();
		const at = selected.range.getBoundingClientRect();
		this.selectionBtn.setCssProps({
			"--hn-x": `${Math.max(8, Math.min(at.left - box.left, box.width - 170))}px`,
			"--hn-y": `${Math.max(44, at.top - box.top - 38)}px`,
		});
	}

	private quoteSelection(): void {
		const selected = this.selected();
		this.selectionBtn.hide();
		if (!selected) return;
		activeWindow.getSelection()?.removeAllRanges();
		this.callbacks.quote(selected.text, selected.line.start);
	}

	private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLElement {
		const btn = parent.createEl("button", { cls: "clickable-icon", attr: { type: "button", "aria-label": label } });
		setIcon(btn, icon);
		btn.addEventListener("click", onClick);
		return btn;
	}

	private floatingButton(icon: string, text: string, onClick: () => void): HTMLElement {
		const btn = this.el.createEl("button", { cls: "hn-transcript-float", attr: { type: "button" } });
		setIcon(btn.createSpan(), icon);
		btn.createSpan({ text });
		btn.addEventListener("mousedown", (evt) => evt.preventDefault());
		btn.addEventListener("click", onClick);
		btn.hide();
		return btn;
	}
}
