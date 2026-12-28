/** AI Notes: turns what was said and shown in the video into study notes at the end of the learner's note. */
import { Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { type App, type MarkdownPostProcessorContext, MarkdownView, Modal, Notice, Setting, type TFile, getLanguage, requestUrl } from "obsidian";
import { type Allowance, HoverNotesAccount, HoverNotesProblem, type ListenSettings, PLANS_URL } from "./account";
import { addTimestamp, cleanNotes, makeId, noteForAi, pictureNumbers, placePictures } from "./ai-markdown";
import { t } from "./i18n";
import { Listener, type Piece } from "./listener";
import { LiveNotes, type LiveState, markFresh } from "./live-notes";
import type { ButtonLabel, HoverNotesSettings } from "./types";
import { buildTimestampUrl, formatTimestamp } from "./video-url";
import type { HoverNotesWatchView } from "./watch-view";

/** Names as the AI knows them. */
export const NOTE_LANGUAGES: Record<string, { ai: string; label: string }> = {
	en: { ai: "ENGLISH", label: "English" },
	"zh-TW": { ai: "繁體中文（台灣）", label: "中文（繁體）" },
	zh: { ai: "简体中文（中国）", label: "中文（简体）" },
	ja: { ai: "日本語", label: "日本語" },
	ko: { ai: "한국어", label: "한국어" },
	es: { ai: "SPANISH", label: "Español" },
	de: { ai: "GERMAN", label: "Deutsch" },
	fr: { ai: "FRENCH", label: "Français" },
	it: { ai: "ITALIAN", label: "Italiano" },
	pt: { ai: "PORTUGUESE", label: "Português" },
	ru: { ai: "RUSSIAN", label: "Русский" },
	ar: { ai: "ARABIC", label: "العربية" },
	hi: { ai: "HINDI", label: "हिन्दी" },
	bn: { ai: "BENGALI", label: "বাংলা" },
	vi: { ai: "VIETNAMESE", label: "Tiếng Việt" },
	th: { ai: "THAI", label: "ไทย" },
	sw: { ai: "SWAHILI", label: "Kiswahili" },
	tr: { ai: "TURKISH", label: "Türkçe" },
	uk: { ai: "UKRAINIAN", label: "Українська" },
	he: { ai: "HEBREW", label: "עברית" },
	fa: { ai: "PERSIAN", label: "فارسی" },
	id: { ai: "INDONESIAN", label: "Bahasa Indonesia" },
	ms: { ai: "MALAY", label: "Bahasa Melayu" },
	pl: { ai: "POLISH", label: "Polski" },
	nl: { ai: "DUTCH", label: "Nederlands" },
};

/** Give up on the connection after this long. */
const PATIENCE_MS = 10 * 60_000;
/** One piece takes about ten seconds to write. */
const WRITING_MS = 5 * 60_000;
const LOOK_MS = 500;

export interface AiNotesHost {
	app: App;
	version: string;
	settings: () => HoverNotesSettings;
	view: () => HoverNotesWatchView | null;
	/** The note beside the video: brought on screen if it wasn't, and made if there was none. */
	showNote: () => Promise<TFile | null>;
	goTo: (file: TFile) => void;
	/** Saves a picture in the vault. Returns the Markdown that shows it with its timestamp. */
	savePicture: (file: TFile, jpeg: string, seconds: number, url: string, caption: string) => Promise<string>;
	/** Puts the video's title, link and date in a new note. */
	addDetails: (file: TFile) => Promise<void>;
	onAccountChange: () => void;
	/** They cover the video and the note. */
	closeSettings: () => void;
}

interface Job extends Piece {
	file: TFile;
	session: string;
}

type Answer =
	| { status: "working"; retryAfter: number }
	| { status: "failed"; reason: "silent" | "error" }
	| { status: "done"; notes: string; captions: Record<string, string>; allowance: Allowance };

export class AiNotes {
	readonly account: HoverNotesAccount;
	private queue: Job[] = [];
	private writing = false;
	private closed = false;
	private failedInARow = 0;
	private silentInARow = 0;
	private offline = false;
	/** The note AI Notes is on for, and what listens to the video once it has started. */
	private on: { file: TFile; listener: Listener | null } | null = null;
	private looking: number | null = null;
	private readonly live: LiveNotes;

	constructor(private readonly host: AiNotesHost) {
		this.account = new HoverNotesAccount(host.app, host.onAccountChange);
		this.live = new LiveNotes(host.app);
	}

	/** The note it's on for. */
	get note(): TFile | null {
		return this.on?.file ?? null;
	}

	/** Worth knowing only when it's running low. */
	private get minutesLeft(): number | null {
		const { allowance } = this.account;
		return allowance && !allowance.unlimited && allowance.secondsLeft < 3600 ? Math.ceil(allowance.secondsLeft / 60) : null;
	}

	/** For the button in a note. */
	labelIn(file: TFile | null): ButtonLabel {
		const { note, minutesLeft: minutes } = this;
		if (!note || !this.host.view()?.isListening) return this.label;
		if (note !== file) return this.elsewhere ?? this.label;
		return { text: t("Taking notes"), hint: [t("Stop AI Notes"), minutes !== null && t("{minutes} min left", { minutes: String(minutes) })].filter(Boolean).join(" · "), on: true };
	}

	/** For where the notes don't go. A title too long for the button scrolls by, and hovering has all of it. */
	get elsewhere(): ButtonLabel | null {
		const name = this.note?.basename;
		if (!name) return null;
		return { text: t("Taking notes in {note}", { note: name }), hint: `${t("Go to that note")} · ${name}`, on: true };
	}

	/** The button in a note was pressed. Notes for another note go on, and that one opens. */
	async toggleIn(file: TFile | null): Promise<void> {
		const { note } = this;
		if (note && note !== file && this.host.view()?.isListening) this.host.goTo(note);
		else await this.toggle();
	}

	/** For the button under the video. */
	get label(): ButtonLabel {
		if (this.host.view()?.isListening) {
			const { minutesLeft: minutes } = this;
			return {
				text: minutes === null ? t("Taking notes") : t("Taking notes · {minutes} min left", { minutes: String(minutes) }),
				hint: [t("Stop AI Notes"), this.on?.file.basename].filter(Boolean).join(" · "),
				on: true,
			};
		}
		return { text: this.queue.length ? t("Finishing your notes") : t("AI Notes"), hint: t("Have study notes written as you watch"), on: false };
	}

	/** They typed, clicked or scrolled here, so new notes don't move the page under them. */
	busy(target: EventTarget | null): void {
		this.live.busy(target);
	}

	/** Reading view is being drawn: make the notes that just came in stand out. */
	onRender(el: HTMLElement, context: MarkdownPostProcessorContext): void {
		this.live.onRender(el, context);
	}

	close(): void {
		this.closed = true;
		this.queue = [];
		this.on = null;
		if (this.looking !== null) window.clearInterval(this.looking);
		this.live.close();
	}

	private stateFor(file: TFile): LiveState | null {
		const on = this.on?.file === file ? this.on : null;
		const jobs = this.queue.filter((job) => job.file === file);
		if (!on && !jobs.length) return null;
		// A long wait can leave a few pieces, and those of another video have their own times.
		const same = jobs.filter((job) => job.session === jobs[0].session);
		const watching = on && (on.listener?.watching ?? { now: "playing", secondsLeft: null, pictures: [] });
		return {
			watching: watching && { ...watching, now: this.host.view()?.trouble ?? watching.now },
			writing: jobs.length ? { start: same[0].start, end: same[same.length - 1].end } : null,
			offline: this.offline && jobs.length > 0,
			minutesLeft: on ? this.minutesLeft : null,
		};
	}

	/** Keeps the note up to date with what is happening, for as long as something is. */
	private look(): void {
		if (this.on?.listener && !this.host.view()?.isListening) this.on = null;
		this.live.sync((file) => this.stateFor(file));
		const active = !!this.on || this.queue.length > 0;
		if (active && this.looking === null && !this.closed) this.looking = window.setInterval(() => this.look(), LOOK_MS);
		if (!active && this.looking !== null) {
			window.clearInterval(this.looking);
			this.looking = null;
		}
	}

	async toggle(): Promise<void> {
		const view = this.host.view();
		if (!view) return;
		if (view.isListening) await view.endListening();
		else if (this.account.email === null) this.offerSignIn(false);
		else await this.start(view);
	}

	/** Signing in starts AI Notes on the video that's open. Someone who pressed AI Notes expects that, in the settings we say so. */
	offerSignIn(fromSettings: boolean): void {
		new MessageModal(
			this.host.app,
			t("AI Notes"),
			[
				t("HoverNotes watches the video with you and writes study notes here as you go."),
				t("To do that, the video's sound and pictures and the text of this note are sent to HoverNotes. New accounts get 20 free minutes."),
				...(fromSettings ? [t("If a video is open, AI Notes starts as soon as you're signed in.")] : []),
			],
			t("Sign in to HoverNotes"),
			() => void this.account.startSignIn(),
		).open();
	}

	/** The link hovernotes.io opens after they agree there. */
	async onSignInLink(params: Record<string, string>): Promise<void> {
		try {
			if (!(await this.account.finishSignIn(params))) {
				new Notice(t("This sign-in didn't start here. Press “Sign in” again."));
				return;
			}
		} catch (error) {
			this.explain(error);
			return;
		}
		const view = this.host.view();
		if (!view?.hasVideo) {
			new Notice(t("You're signed in to HoverNotes. Open a video and press AI Notes to start."), 10_000);
			return;
		}
		new Notice(t("You're signed in to HoverNotes."));
		this.host.closeSettings();
		if (!view.isListening) await this.start(view);
	}

	private async start(view: HoverNotesWatchView): Promise<void> {
		if (this.on && !this.on.listener) return;
		const file = await this.host.showNote();
		if (!file) return;
		if (this.on && !this.on.listener) return;
		this.on = { file, listener: null };
		this.look();
		this.live.reveal(file);
		await this.listenTo(view, file);
		if (this.on && !this.on.listener) this.on = null;
		this.look();
	}

	private async listenTo(view: HoverNotesWatchView, file: TFile): Promise<void> {
		let settings: ListenSettings | null;
		try {
			settings = await this.account.refresh();
		} catch (error) {
			this.explain(error);
			return;
		}
		if (this.account.outOfMinutes) {
			this.explain(new HoverNotesProblem("no_minutes"));
			return;
		}
		if (!settings) {
			this.explain(new HoverNotesProblem("unavailable"));
			return;
		}
		this.failedInARow = this.silentInARow = 0;
		// The server keeps one session per video.
		const session = { key: "", id: "" };
		const listener = new Listener(
			settings,
			(piece) => {
				const key = piece.target.parsed.videoKey;
				if (key !== session.key) Object.assign(session, { key, id: makeId() });
				this.queue.push({ ...piece, file, session: session.id });
				this.look();
				void this.work();
			},
			(problem) => {
				if (problem === "muted") {
					new Notice(t("The video is muted, so AI Notes can't hear it. Turn the sound on, even very low."), 10_000);
					return;
				}
				void view.endListening();
				new Notice(
					problem === "blocked"
						? t("This site doesn't let AI Notes hear the video. Open it in your browser with the HoverNotes extension instead.")
						: t("This video has no sound, so there is nothing to take notes from."),
					10_000,
				);
			},
		);
		if (!view.listen(listener)) return;
		this.on = { file, listener };
		await this.host.addDetails(file);
	}

	/** One piece at a time, so the notes keep the video's order and the AI sees what it already wrote. */
	private async work(): Promise<void> {
		if (this.writing) return;
		this.writing = true;
		while (this.queue.length && !this.closed) {
			const job = this.queue[0];
			try {
				await this.write(job);
			} catch (error) {
				this.stop();
				this.explain(error);
			}
			this.offline = false;
			if (this.queue[0] === job) this.queue.shift();
			this.look();
		}
		this.writing = false;
	}

	private stop(): void {
		void this.host.view()?.endListening();
		this.queue = [];
	}

	private explain(error: unknown): void {
		if (this.closed) return;
		const code = error instanceof HoverNotesProblem ? error.code : null;
		if (!code) console.error("[HoverNotes]", error);
		if (code === "no_minutes") {
			new MessageModal(
				this.host.app,
				t("You've used your AI minutes"),
				[t("Everything so far is in your note. Choose a plan to go on.")],
				t("See plans"),
				() => window.open(PLANS_URL, "_external"),
			).open();
			return;
		}
		new Notice(
			code === "signed_out"
				? t("You're signed out of HoverNotes. Press AI Notes to sign in again.")
				: code === "invalid_code"
					? t("That sign-in link is out of date. Press “Sign in” again.")
					: code === "offline" || code === "unavailable" || code === "busy"
						? t("HoverNotes can't be reached right now. Try again in a few minutes.")
						: t("AI Notes stopped because something went wrong. Press AI Notes to try again."),
			10_000,
		);
	}

	private async write(job: Job): Promise<void> {
		let answer = await this.ask(job);
		// What failed once often works the second time. Failed pieces cost no minutes.
		if (answer?.status === "failed" && answer.reason === "error") answer = await this.ask(job);
		if (!answer || this.closed) return;
		if (answer.status === "failed") {
			if (answer.reason === "silent") {
				if (++this.silentInARow === 2) new Notice(t("AI Notes can't hear anyone speaking in this video."), 10_000);
				return;
			}
			if (++this.failedInARow >= 3) throw new HoverNotesProblem("rejected");
			new Notice(t("There are no notes for {from}–{to}: something went wrong.", { from: formatTimestamp(job.start), to: formatTimestamp(job.end) }));
			return;
		}
		this.failedInARow = this.silentInARow = 0;
		const added = await this.addToNote(job, answer.notes, answer.captions);
		this.account.setAllowance(answer.allowance);
		if (!added) this.stop();
		else if (this.account.outOfMinutes) throw new HoverNotesProblem("no_minutes");
	}

	/** Takes one piece to the server and waits for its notes, through dropped connections. */
	private async ask(job: Job): Promise<Exclude<Answer, { status: "working" }> | null> {
		const { account, host } = this;
		let made: { id: string; uploadUrl: string } | null = null;
		let uploaded = false;
		let startedAt = 0;
		let failingSince = 0;
		while (!this.closed && this.queue[0] === job) {
			try {
				if (!made) {
					made = await account.send<{ id: string; uploadUrl: string }>("POST", "/ai-notes");
					uploaded = false;
				}
				if (!uploaded) {
					const { status } = await requestUrl({
						url: made.uploadUrl,
						method: "PUT",
						contentType: "video/webm",
						body: Uint8Array.from(atob(job.audio), (ch) => ch.charCodeAt(0)).buffer,
						throw: false,
					}).catch(() => ({ status: 0 }));
					if (status !== 200) {
						// The address works for a while only.
						if (status >= 400) made = null;
						throw new HoverNotesProblem(status ? "unavailable" : "offline");
					}
					uploaded = true;
				}
				if (!startedAt) {
					const { parsed, title } = job.target;
					const { aiNotesLanguage, aiNotesPictures } = host.settings();
					await account.send("POST", `/ai-notes/${made.id}`, {
						session: job.session,
						version: host.version,
						language: noteLanguage(aiNotesLanguage).ai,
						pageUrl: parsed.localPath ? undefined : parsed.originalUrl.slice(0, 2000),
						pageTitle: title?.slice(0, 500),
						note: noteForAi(await this.read(job.file)),
						start: job.start,
						end: job.end,
						durationMs: job.ms,
						screenshots: aiNotesPictures,
						images: job.pictures.map(({ small, seconds }) => ({ data: small, time: seconds })),
					});
					startedAt = Date.now();
				}
				const answer: Answer = await account.send<Answer>("GET", `/ai-notes/${made.id}`);
				failingSince = 0;
				this.offline = false;
				if (answer.status !== "working") return answer;
				if (Date.now() - startedAt > WRITING_MS) return { status: "failed", reason: "error" };
				await sleep(answer.retryAfter * 1000);
			} catch (error) {
				if (!(error instanceof HoverNotesProblem)) throw error;
				if (error.code === "rejected" || error.code === "not_found") return { status: "failed", reason: "error" };
				if (!error.passes) throw error;
				if (!failingSince) {
					failingSince = Date.now();
					if (error.code === "offline") {
						this.offline = true;
						new Notice(t("No connection. Your notes will be added once you're back online."));
					}
				}
				if (Date.now() - failingSince > PATIENCE_MS) throw error;
				await sleep(error.retryAfter * 1000);
			}
		}
		return null;
	}

	private editorFor(file: TFile): MarkdownView | null {
		const views = this.host.app.workspace.getLeavesOfType("markdown").map((leaf) => leaf.view);
		return (
			views.find((view): view is MarkdownView => view instanceof MarkdownView && view.file === file && view.getMode() === "source") ?? null
		);
	}

	private async read(file: TFile): Promise<string> {
		return this.editorFor(file)?.editor.getValue() ?? (await this.host.app.vault.cachedRead(file));
	}

	/** False when the note is gone. */
	private async addToNote(job: Job, written: string, captions: Record<string, string>): Promise<boolean> {
		const { file, target } = job;
		const { vault } = this.host.app;
		if (vault.getFileByPath(file.path) !== file) {
			new Notice(t("The note was deleted, so AI Notes stopped."));
			return false;
		}
		const link = (seconds: number): string => buildTimestampUrl(target.parsed.originalUrl, Math.floor(seconds));
		const notes = cleanNotes(written);
		if (!notes) return true;
		const pictures: Record<number, string> = {};
		for (const n of pictureNumbers(notes, job.pictures.length)) {
			const { jpeg, seconds } = job.pictures[n];
			pictures[n] = await this.host.savePicture(file, jpeg, Math.floor(seconds), link(seconds), captions[n] ?? "");
		}
		const moment = `[${formatTimestamp(Math.floor(job.start))}](${link(job.start)})`;
		const text = `${placePictures(addTimestamp(notes, moment), pictures)}\n\n`;

		const view = this.editorFor(file);
		if (!view) {
			const show = this.live.followReading(file);
			await vault.process(file, (note) => {
				const before = note + gapAfter(note);
				show(before.split("\n").length - 1);
				return before + text;
			});
			return true;
		}
		// Straight into the editor, so their cursor stays put and Undo is still about their own words.
		const { cm } = view.editor as unknown as { cm: EditorView };
		const { doc, selection } = cm.state;
		const last = doc.line(doc.lines);
		const waiting = !last.length && selection.ranges.some((range) => range.head === doc.length);
		// Writing there: the notes go below. Only the cursor is there: it goes along to the new end.
		const along = waiting && !this.live.isBusy();
		const gap = waiting && !along && doc.length ? "\n\n" : gapAfter(doc.toString());
		const from = doc.length + gap.length;
		const show = this.live.follow(view);
		const changes = cm.state.changes({ from: doc.length, insert: gap + text });
		cm.dispatch({
			changes,
			selection: selection.map(changes, along ? 1 : -1),
			annotations: Transaction.addToHistory.of(false),
			effects: markFresh.of({ from, to: from + text.trimEnd().length }),
		});
		show(from);
		return true;
	}
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

/** The empty line between what is there and what comes after it. */
export const gapAfter = (note: string): string => (!note || note.endsWith("\n\n") ? "" : note.endsWith("\n") ? "\n" : "\n\n");

/** The chosen language, or Obsidian's own. */
export function noteLanguage(chosen: string): { ai: string; label: string } {
	const own = getLanguage();
	return NOTE_LANGUAGES[chosen] ?? NOTE_LANGUAGES[own] ?? NOTE_LANGUAGES[own.split("-")[0]] ?? NOTE_LANGUAGES.en;
}

class MessageModal extends Modal {
	constructor(
		app: App,
		private readonly heading: string,
		private readonly texts: string[],
		private readonly button: string,
		private readonly onPress: () => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(this.heading);
		for (const text of this.texts) this.contentEl.createEl("p", { text });
		new Setting(this.contentEl).addButton((button) =>
			button
				.setButtonText(this.button)
				.setCta()
				.onClick(() => {
					this.close();
					this.onPress();
				}),
		);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
