import { ItemView, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type { CaptionTrack, Cue } from "./captions";
import type { Chapter } from "./chapters";
import { CropOverlay } from "./crop-overlay";
import type { Listener, Trouble } from "./listener";
import { LocalVideo, pickSubtitleFile, pickVideoFile, type SubtitleFile } from "./local-video";
import type { PlayerTarget } from "./types";
import { TranscriptPanel } from "./transcript-panel";
import type { ButtonLabel, ParsedVideoUrl, PictureFormat, PlaybackRequest, TimestampMatch, WatchProgress } from "./types";
import { describe, scrollingText, showLabel, videoButton } from "./video-button";
import { buildTimestampUrl, formatMoment, formatTimestamp, parseVideoUrl, resumePoint } from "./video-url";
import { WebviewVideo, type VideoPlayer, type VideoState } from "./webview-video";
import { t } from "./i18n";

export const VIEW_TYPE_HOVERNOTES_WATCH = "hovernotes-watch";

const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
const [SLOWEST, FASTEST] = [0.25, 3];
const TICK_MS = 400;
/** About five seconds of downloaded but undecodable video. */
const STUCK_TICKS = 12;
const OWN_VIDEO_MS = 4000;
/** A site can stop the video again while it is still setting up its player. */
const START_MS = 15000;
/** Room under the video before the transcript opens by itself, in pixels. */
const ROOM_FOR_TRANSCRIPT = 150;

export interface TranscriptSource {
	/** Captions from the player, then a transcript saved with the note. */
	tracks: (fromPlayer: CaptionTrack[]) => Promise<CaptionTrack[]>;
	/** `load` asks the player; the plugin turns whatever comes back into lines. */
	lines: (track: CaptionTrack, video: VideoPlayer) => Promise<Cue[]>;
	save: (lines: Cue[]) => Promise<boolean>;
	chosenLanguage: () => string | null;
	onLanguage: (lang: string) => void;
	/** Whether the learner opened or closed the transcript themselves. */
	isOpen: () => boolean | null;
	setOpen: (open: boolean) => void;
}

export interface WatchCallbacks {
	onTimestamp: () => void;
	onScreenshot: () => void;
	/** True when the video should wait while they write about it. */
	onCroppedScreenshot: (picture: ArrayBuffer, seconds: number, format: PictureFormat) => boolean;
	onCrop: () => void;
	onClip: (seconds: number, end: number) => void;
	onQuote: (text: string, seconds: number) => void;
	backToNote: () => void;
	skipSeconds: () => number;
	transcript: TranscriptSource;
	findSubtitles: (target: PlayerTarget) => Promise<SubtitleFile[]>;
	onSubtitlePicked: (target: PlayerTarget, path: string) => void;
	/** Obsidian saves the pane only when the layout changes, so this knows better how far they got. */
	getProgress: (videoKey: string) => WatchProgress | null;
	/** Reopen the video that was playing when Obsidian last closed. */
	onResume: (req: PlaybackRequest) => void;
	onOpenInBrowser: (url: string, seconds: number) => void;
	/** The learner showed us where a local video is. */
	onFilePicked: (parsed: ParsedVideoUrl, path: string) => void;
	onOpenInOtherApp: (vaultPath: string) => void;
	/** Runs whenever playback moves, so the note can highlight the current moment. */
	onTick: (target: PlayerTarget, seconds: number, duration: number) => void;
	/** The site moved on to another video by itself. */
	onNewLesson: () => void;
	/** Another tab covered the video, its sidebar closed, or it came back. */
	onShownOrHidden: () => void;
	getMoments: (videoKey: string) => Promise<TimestampMatch[]>;
	onClosed: () => void;
	aiNotes: { toggle: () => void; label: () => ButtonLabel };
	/** Open the video's note beside it, or make one. */
	onTakeNotes: () => void;
	onNewNote: () => void;
}

/** Video on the left, note on the right: the main-area player used on desktop. */
export class HoverNotesWatchView extends ItemView {
	navigation = false;
	private target: PlayerTarget | null = null;
	private video: VideoPlayer | null = null;
	private state: VideoState | null = null;
	/** The player found inside the page, when we load that instead of the page itself. */
	private embedded: ParsedVideoUrl | null = null;
	private saved: PlaybackRequest | null = null;
	private pageMode = false;
	private pendingSeek: number | null = null;
	private cropping = false;
	private started = false;
	/** It has shown a picture, so it keeps to where we send it. */
	private loaded = false;
	/** Sites without a player of their own to load: which lesson the page shows, and how long it is. */
	private page: { key: string; duration: number } | null = null;
	private stuckTicks = 0;
	private busy = false;
	/** The clip being played. `state` keeps it from pausing again when they watch on. */
	private clip: { start: number; end: number; state: "waiting" | "playing" | "done"; repeat?: boolean } | null = null;
	/** Where the clip being made starts. */
	private clipStart: number | null = null;
	private transcript: TranscriptPanel | null = null;
	private chapters: Chapter[] = [];
	private crop: CropOverlay | null = null;
	/** AI Notes is following this video. */
	private listener: Listener | null = null;
	private showing = 0;
	/** When this video came on. */
	openedAt = 0;
	/** Until then we press play again, unless it already played or they paused it. */
	private startUntil = 0;
	private playedTicks = 0;
	/** The opening we pressed play for. */
	private asked = 0;

	private stageEl!: HTMLElement;
	private aiBtn!: HTMLElement;
	private clipBtn!: HTMLElement;
	private replayBtn!: HTMLElement;
	private repeatBtn!: HTMLElement;
	private backBtn: HTMLElement | null = null;
	private forwardBtn: HTMLElement | null = null;
	private rangeEl!: HTMLElement;
	private transcriptBtn!: HTMLElement;
	private playBtn!: HTMLElement;
	private toolsEl: HTMLElement | null = null;
	private takeBtn: HTMLElement | null = null;
	private takeNotes: ButtonLabel | null = null;
	private fitFor = "";
	private timeEl!: HTMLElement;
	private speedBtn!: HTMLElement;
	private barEl!: HTMLElement;
	private progressEl!: HTMLElement;
	private momentsEl!: HTMLElement;
	private chaptersEl!: HTMLElement;
	private hintEl!: HTMLElement;
	private pageBtn: HTMLElement | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly callbacks: WatchCallbacks,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_HOVERNOTES_WATCH;
	}

	getDisplayText(): string {
		return this.target?.title?.trim() || t("Video");
	}

	getIcon(): string {
		return "play-circle";
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass("hn-watch");
		this.registerInterval(window.setInterval(() => void this.tick(), TICK_MS));
		if (!this.target) this.renderEmpty();
		let shown = this.containerEl.isShown();
		const statusBar = this.contentEl.ownerDocument.querySelector(".status-bar");
		const watcher = new ResizeObserver(() => {
			this.clearStatusBar(statusBar);
			if (this.containerEl.isShown() === shown) return;
			shown = !shown;
			this.callbacks.onShownOrHidden();
		});
		watcher.observe(this.containerEl);
		if (statusBar) watcher.observe(statusBar);
		this.register(() => watcher.disconnect());
		await Promise.resolve();
	}

	async onClose(): Promise<void> {
		this.stop();
		this.contentEl.empty();
		this.callbacks.onClosed();
		await Promise.resolve();
	}

	getState(): Record<string, unknown> {
		const state = super.getState();
		const { target } = this;
		if (!target) return this.saved ? { ...state, video: this.saved } : state;
		const video: PlaybackRequest = {
			url: target.parsed.originalUrl,
			seconds: Math.floor(this.state?.time ?? target.parsed.seconds),
			title: target.title,
			author: target.author,
			progressKey: target.progressKey,
		};
		return { ...state, video };
	}

	/** Never load a video on startup: offer it, and wait for the click. */
	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const video = (state as { video?: PlaybackRequest } | null)?.video;
		if (!this.target && typeof video?.url === "string") {
			const key = video.progressKey ?? parseVideoUrl(video.url)?.videoKey;
			const seconds = resumePoint(key ? this.callbacks.getProgress(key) : null, video.seconds ?? null);
			this.saved = { ...video, seconds: seconds ?? undefined };
			this.renderEmpty();
		}
		await super.setState(state, result);
	}

	get title(): string {
		return this.target?.title ?? "";
	}

	/** What the site calls the video, not what a note does. */
	get ownTitle(): { title: string; author?: string } | null {
		return this.state?.page ?? null;
	}

	get videoKey(): string | null {
		return this.target?.parsed.videoKey ?? null;
	}

	/** Which video it is, also when two files have the same name. */
	get progressKey(): string | null {
		return this.target?.progressKey ?? this.videoKey;
	}

	/** How it's playing, or null while there is nothing to control. */
	get playing(): VideoState | null {
		return this.contentEl.hasClass("is-blocked") ? null : this.state;
	}

	/** Whether the buttons that add to a note are here, and what to say while no note is on screen. */
	arrange(addsHere: boolean, takeNotes: ButtonLabel | null): void {
		this.takeNotes = takeNotes;
		this.contentEl.toggleClass("is-in-note", !addsHere);
		this.showTakeNotes();
		this.fitTools();
	}

	private showTakeNotes(): void {
		const { takeBtn, takeNotes } = this;
		if (!takeBtn) return;
		takeBtn.toggle(takeNotes !== null);
		if (takeNotes) showLabel(this.app, takeBtn, takeNotes);
	}

	get clipLabel(): ButtonLabel {
		const { clipStart } = this;
		return clipStart === null
			? { text: t("Clip"), hint: t("Start a clip here"), on: false }
			: { text: t("End clip from {time}", { time: formatTimestamp(clipStart) }), hint: t("End the clip here and add it to your note"), on: true };
	}

	get hasVideo(): boolean {
		return !!this.video && !!this.target;
	}

	/** Why nothing plays, when they didn't pause it themselves. */
	get trouble(): Trouble | null {
		const { state } = this;
		if (this.contentEl.hasClass("is-blocked")) return "blocked";
		if (!state) return "waiting";
		if (state.signIn) return "sign-in";
		return state.loaded || state.ad || (state.paused && state.duration > 0) ? null : "waiting";
	}

	get isListening(): boolean {
		return !!this.listener;
	}

	listen(listener: Listener): boolean {
		if (!this.video || !this.target || this.listener) return false;
		this.listener = listener;
		// Over and over, the same part would be written up each time.
		if (this.clip) this.clip.repeat = false;
		this.showAiNotes();
		// They want notes on what plays, so it plays.
		// Not togglePlay: what we last saw can be half a second old, and that would pause a video that just started.
		void this.video.play().then(() => this.tick());
		return true;
	}

	/** What was heard so far is still written up. */
	async endListening(): Promise<void> {
		const { listener } = this;
		this.listener = null;
		this.showAiNotes();
		await listener?.stop(this.video);
	}

	showAiNotes(): void {
		if (!this.aiBtn) return;
		showLabel(this.app, this.aiBtn, this.callbacks.aiNotes.label());
	}

	private stop(): void {
		void this.endListening();
		this.crop?.close(null);
		this.transcript?.close();
		this.transcript = null;
		this.clipStart = null;
		// A <video> keeps playing its sound after it leaves the page.
		if (this.video instanceof LocalVideo || this.video instanceof WebviewVideo) this.video.close();
		this.video = null;
	}

	/** Same video: jump without reloading. Different video: load it. */
	async show(target: PlayerTarget): Promise<void> {
		const { parsed } = target;
		this.clip = target.end ? { start: parsed.seconds, end: target.end, state: "waiting" } : null;
		// Two folders can each have a "lecture.mp4", so compare the file as well.
		const sameFile = this.target?.file?.src === target.file?.src;
		// Until it has a picture, YouTube goes back to the start time in its link, so load it again with the new one.
		const stillLoading = !this.loaded && !!parsed.embedUrl;
		if (this.video && this.videoKey === parsed.videoKey && sameFile && !stillLoading) {
			// While a page loads, or during an ad, the player would forget where it was told to go.
			const ready = this.started && (this.state?.duration ?? 0) > parsed.seconds;
			this.pendingSeek = ready && (await this.video.seek(parsed.seconds)) ? null : parsed.seconds;
			return;
		}

		const turn = ++this.showing;
		if (this.listener) {
			// The page takes the sound with it when it goes.
			await this.endListening();
			if (turn !== this.showing) return;
		}

		this.target = target;
		this.openedAt = Date.now();
		this.startUntil = this.openedAt + START_MS;
		this.playedTicks = 0;
		this.state = null;
		this.before = null;
		this.embedded = null;
		this.pageMode = false;
		this.started = false;
		this.loaded = false;
		this.stuckTicks = 0;
		this.page = null;
		this.chapters = [];
		// Embeds start at the right second by themselves; other pages need a seek once the video exists.
		this.pendingSeek = !parsed.embedUrl && parsed.seconds > 0 ? parsed.seconds : null;
		this.stop();
		this.render();
		(this.leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();
		void this.refreshMoments();
		this.callbacks.onNewLesson();
		if (this.video instanceof WebviewVideo) await this.video.load(parsed);
	}

	playback(): { seconds: number; url: string } | null {
		if (!this.target || !this.state) return null;
		const seconds = Math.floor(this.state.time);
		return {
			seconds,
			url: buildTimestampUrl(this.target.parsed.originalUrl, seconds),
		};
	}

	/** A link to a moment or a clip in this video. */
	linkTo(seconds: number, end?: number): string | null {
		return this.target ? buildTimestampUrl(this.target.parsed.originalUrl, seconds, end) : null;
	}

	async frame(format: PictureFormat): Promise<ArrayBuffer | null> {
		const frame = await this.video?.frame(format);
		if (!frame) return null;
		return toBytes(frame.base64);
	}

	/** Pause on this frame and let the learner drag over the part they want. */
	async cropScreenshot(format: PictureFormat): Promise<boolean> {
		if (this.crop || this.cropping || !this.video || !this.state) return true;
		const video = this.video;
		const wasPaused = this.state.paused;
		const seconds = Math.floor(this.state.time);
		this.cropping = true;
		this.startUntil = 0;
		await video.pause();
		const frame = await video.frame(format);
		this.cropping = false;
		if (video !== this.video) return true;
		if (!frame) {
			if (!wasPaused) void video.togglePlay();
			return false;
		}
		this.crop = new CropOverlay(this.stageEl, frame.base64, format, (picture) => {
			this.crop = null;
			const waits = picture !== null && this.callbacks.onCroppedScreenshot(toBytes(picture), seconds, format);
			if (picture === null) this.callbacks.backToNote();
			if (!wasPaused && !waits && video === this.video) void video.togglePlay();
		});
		return true;
	}

	/** The first press marks where the clip starts, the second adds it to the note. */
	toggleClip(): void {
		if (!this.state) return;
		const now = Math.floor(this.state.time);
		if (this.clipStart === null) {
			this.clipStart = now;
		} else {
			const [start, end] = [Math.min(this.clipStart, now), Math.max(this.clipStart, now)];
			this.clipStart = null;
			// Pressed twice in the same second: they changed their mind.
			if (end > start) this.callbacks.onClip(start, end);
		}
		this.showClip();
	}

	private showClip(): void {
		const { clip, clipStart } = this;
		const time = this.state?.time ?? 0;
		const duration = this.state?.duration ?? 0;
		showLabel(this.app, this.clipBtn, this.clipLabel);
		this.replayBtn.toggle(!!clip);
		if (clip) this.replayBtn.querySelector("span")?.setText(formatMoment(clip.start, clip.end));
		this.repeatBtn.toggle(this.canRepeat);
		this.repeatBtn.toggleClass("is-active", !!clip?.repeat);
		this.repeatBtn.setAttribute("aria-pressed", String(!!clip?.repeat));
		const range = clipStart !== null ? [Math.min(clipStart, time), Math.max(clipStart, time)] : clip ? [clip.start, clip.end] : null;
		this.rangeEl.toggle(!!range && duration > 0);
		this.fitTools();
		if (!range || duration <= 0) return;
		this.rangeEl.setCssProps({
			"--hn-at": `${(range[0] / duration) * 100}%`,
			"--hn-size": `${((range[1] - range[0]) / duration) * 100}%`,
		});
	}

	private async replayClip(): Promise<void> {
		if (!this.clip) return;
		this.clip.state = "waiting";
		await this.video?.seek(this.clip.start);
	}

	get canRepeat(): boolean {
		return !!this.clip && !this.listener;
	}

	toggleRepeat(): void {
		const { clip } = this;
		if (!clip || !this.canRepeat) return;
		clip.repeat = !clip.repeat;
		if (clip.repeat && clip.state === "done" && (this.state?.time ?? 0) >= clip.end) void this.replayClip();
		this.showClip();
	}

	/** At the end of the clip, stop once or start over. */
	private async followClip(video: VideoPlayer, next: VideoState): Promise<void> {
		const { clip } = this;
		if (!clip || this.pendingSeek !== null) return;
		const ended = next.duration > 0 && next.time >= next.duration;
		const inside = next.time >= clip.start - 1 && next.time < clip.end && !ended;
		if (inside && (clip.repeat || clip.state === "waiting")) clip.state = "playing";
		if (inside || clip.state === "waiting") return;
		if (clip.state === "playing" && next.time < clip.end + 3) {
			if (clip.repeat) {
				// Paused there, they are looking at something.
				if (!next.paused || ended) await this.replayClip();
				return;
			}
			clip.state = "done";
			this.startUntil = 0;
			await video.pause();
		} else if (next.time < clip.start - 1 || next.time > clip.end + 3) {
			this.clip = null;
		}
	}

	private jump(seconds: number): void {
		this.clip = null;
		void this.video?.seek(seconds).then(() => this.tick());
	}

	get hasTranscript(): boolean {
		return !!this.transcript?.lines.length;
	}

	quoteNow(): boolean {
		return this.transcript?.quoteNow(this.state?.time ?? 0) ?? false;
	}

	toggleTranscript(open = !this.contentEl.hasClass("has-transcript")): void {
		this.callbacks.transcript.setOpen(open);
		this.showTranscript(open);
	}

	searchTranscript(): void {
		if (!this.contentEl.hasClass("has-transcript")) this.toggleTranscript(true);
		this.transcript?.focusSearch();
	}

	reloadTranscript(id?: string): void {
		this.transcript?.reload(id);
	}

	private showTranscript(open: boolean): void {
		this.contentEl.toggleClass("has-transcript", open);
		this.transcriptBtn.toggleClass("is-active", open);
		this.transcriptBtn.setAttribute("aria-pressed", String(open));
	}

	/** The transcript is ready before anyone opens it, so "add what was just said" always works. */
	private addTranscript(target: PlayerTarget, video: VideoPlayer): void {
		const { transcript } = this.callbacks;
		const chosen = transcript.isOpen();
		const { clientWidth, clientHeight } = this.contentEl;
		const room = clientHeight - (clientWidth * 9) / 16 - 60 > ROOM_FOR_TRANSCRIPT;
		this.transcript = new TranscriptPanel(this.contentEl, {
			tracks: async () => transcript.tracks(await video.captionTracks()),
			lines: (track) => transcript.lines(track, video),
			seek: (seconds) => this.jump(seconds),
			quote: (text, seconds) => this.callbacks.onQuote(text, seconds),
			save: (lines) => transcript.save(lines),
			backToNote: () => this.callbacks.backToNote(),
			chosenLanguage: () => transcript.chosenLanguage(),
			onLanguage: (lang) => transcript.onLanguage(lang),
			pickFile: target.file
				? () => pickSubtitleFile((path) => this.callbacks.onSubtitlePicked(target, path))
				: undefined,
			onFound: (found) => {
				if (transcript.isOpen() === null) this.showTranscript(found && room);
			},
		});
		this.transcript.setChapters(this.chapters);
		this.showTranscript(chosen ?? false);
	}

	togglePlay(): void {
		this.startUntil = 0;
		void this.video?.togglePlay().then(() => this.tick());
	}

	pause(): void {
		this.startUntil = 0;
		void this.video?.pause().then(() => this.tick());
	}

	/** Back (-1) or forward (1), as far as they chose. */
	skip(direction: 1 | -1): void {
		const delta = direction * this.callbacks.skipSeconds();
		// Past the end of the clip, they're done with it.
		if (this.clip && (this.state?.time ?? 0) + delta >= this.clip.end) this.clip = null;
		void this.video?.skip(delta).then(() => this.tick());
	}

	nextSpeed(): void {
		this.setSpeed(SPEEDS[(SPEEDS.indexOf(this.state?.rate ?? 1) + 1) % SPEEDS.length]);
	}

	/** To the next step of 0.25 up or down. */
	changeSpeed(direction: 1 | -1): void {
		const steps = (this.state?.rate ?? 1) * 4;
		const next = (direction > 0 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1) / 4;
		this.setSpeed(Math.min(FASTEST, Math.max(SLOWEST, next)));
	}

	setSpeed(rate: number): void {
		// Known at once, so that pressing again quickly goes on from here.
		if (this.state) this.state.rate = rate;
		void this.video?.setRate(rate).then(() => this.tick());
	}

	stepFrame(by: 1 | -1): void {
		this.startUntil = 0;
		void this.video?.step(by).then(() => this.tick());
	}

	showSkip(): void {
		const seconds = String(this.callbacks.skipSeconds());
		if (this.backBtn) this.describe(this.backBtn, t("Back {seconds} seconds", { seconds }));
		if (this.forwardBtn) this.describe(this.forwardBtn, t("Forward {seconds} seconds", { seconds }));
	}

	async refreshMoments(): Promise<void> {
		const key = this.videoKey;
		const duration = this.state?.duration ?? 0;
		if (!key || !this.momentsEl) return;
		const moments = await this.callbacks.getMoments(key);
		this.momentsEl.empty();
		if (duration <= 0) return;
		for (const moment of moments) {
			if (moment.seconds > duration) continue;
			const dot = this.momentsEl.createDiv({
				cls: moment.end ? "hn-watch-moment is-clip" : "hn-watch-moment",
				attr: { "aria-label": [moment.label, moment.context.slice(0, 80)].filter(Boolean).join(" · ") },
			});
			dot.setCssProps({
				"--hn-at": `${(moment.seconds / duration) * 100}%`,
				"--hn-size": `${((Math.min(moment.end ?? 0, duration) - moment.seconds) / duration) * 100}%`,
			});
			dot.addEventListener("click", (evt) => {
				evt.stopPropagation();
				this.jump(moment.seconds);
				if (moment.end) this.clip = { start: moment.seconds, end: moment.end, state: "waiting" };
			});
		}
	}

	/** A gap where each chapter starts, and its name when hovering. */
	private async refreshChapters(video: VideoPlayer, duration: number): Promise<void> {
		const found = await video.chapters(duration);
		if (video !== this.video || duration !== this.state?.duration) return;
		this.chapters = found;
		this.transcript?.setChapters(found);
		this.chaptersEl.empty();
		found.forEach(({ start, title }, i) => {
			const end = found[i + 1]?.start ?? duration;
			this.chaptersEl
				.createDiv({ cls: "hn-watch-chapter", attr: { "aria-label": `${formatTimestamp(start)} · ${title}` } })
				.setCssProps({ "--hn-at": `${(start / duration) * 100}%`, "--hn-size": `${((end - start) / duration) * 100}%` });
		});
	}

	/** Obsidian's status bar lies over the bottom right corner of the window, and so over the buttons. */
	private clearStatusBar(statusBar: Element | null): void {
		const { contentEl } = this;
		const pane = contentEl.getBoundingClientRect();
		const bar = statusBar?.getBoundingClientRect();
		const over = bar?.height && pane.right > bar.left && pane.bottom > bar.top ? pane.bottom - bar.top : 0;
		contentEl.setCssProps({ "--hn-status-bar": `${over}px` });
	}

	onResize(): void {
		this.fitTools();
	}

	/** Keep the row of buttons on one line: the less room there is, the fewer words (see .hn-watch-tools in styles.css). */
	private fitTools(): void {
		const row = this.toolsEl;
		if (!row?.clientWidth) return;
		const now = [row.clientWidth, this.contentEl.className, !!this.clip, row.textContent?.replace(/\d/g, "0")].join("|");
		if (now === this.fitFor) return;
		this.fitFor = now;
		for (let fit = 0; fit <= 5; fit++) {
			row.dataset.fit = String(fit);
			if (row.scrollWidth <= row.clientWidth) return;
		}
	}

	/** How it was playing before the pane was moved. */
	private before: VideoState | null = null;

	private async tick(): Promise<void> {
		if (this.busy || !this.video || !this.target) return;
		this.busy = true;
		try {
			const video = this.video;
			const next = await video.state();
			if (video !== this.video) return;
			const lastDuration = this.state?.duration ?? 0;
			const lastTime = this.state?.time ?? 0;
			this.state = next;

			this.contentEl.toggleClass("is-waiting", !next);
			if (!next) {
				this.fitStage(null);
				if (video instanceof WebviewVideo) await this.useEmbeddedPlayer(video);
				return;
			}
			this.loaded ||= next.loaded;
			this.stuckTicks = next.stuck ? this.stuckTicks + 1 : 0;
			const blocked = this.stuckTicks > STUCK_TICKS;
			if (blocked) this.hintEl.setText(t("This video can't play here. Open it in your browser."));
			this.contentEl.toggleClass("is-blocked", blocked);

			const isPage = video instanceof WebviewVideo && !this.target.parsed.embedUrl && !this.embedded;
			// Until they sign in or close that window, the site stops the video every time it plays.
			if (next.signIn && Date.now() < this.startUntil) this.startUntil = Date.now() + START_MS;

			// The learner already clicked Watch, so don't make them press play again.
			// Some players load nothing until someone presses play.
			if (isPage && !this.started && !next.duration && next.paused && this.asked !== this.openedAt && Date.now() - this.openedAt > OWN_VIDEO_MS / 2) {
				this.asked = this.openedAt;
				await video.seek(this.pendingSeek ?? 0);
			}
			if (!this.started && !next.stuck && next.duration > 0) {
				this.started = true;
				if (next.paused) this.pendingSeek ??= next.time;
			}

			if (!next.paused && next.time > lastTime && ++this.playedTicks > 1) this.startUntil = 0;
			if (isPage && this.started && next.paused && !next.stuck && !next.signIn && this.pendingSeek === null && Date.now() < this.startUntil) this.pendingSeek = next.time;

			// An ad is shorter than the moment we want: wait for the real video.
			if (this.pendingSeek !== null && next.duration > this.pendingSeek && (next.loaded || next.paused)) {
				const seconds = this.pendingSeek;
				this.pendingSeek = null;
				await video.seek(seconds);
				const { before } = this;
				this.before = null;
				if (before && before.rate !== 1) await video.setRate(before.rate);
				if (before?.paused) {
					this.startUntil = 0;
					await video.pause();
				}
			}
			if (isPage) this.followPage(video, next);
			this.contentEl.toggleClass("is-audio", next.audioOnly && next.duration > 0);
			if (isPage && !next.audioOnly && !this.pageMode && next.duration > 0 && next.filled === !!next.signIn) {
				await video.fill(!next.signIn);
			}
			this.fitStage(next);

			setIcon(this.playBtn, next.paused ? "play" : "pause");
			this.describe(this.playBtn, next.paused ? t("Play") : t("Pause"));
			this.timeEl.setText(
				next.duration > 0
					? `${formatTimestamp(next.time)} / ${formatTimestamp(next.duration)}`
					: formatTimestamp(next.time),
			);
			this.speedBtn.setText(`${next.rate}×`);
			this.progressEl.setCssProps({
				"--hn-at": next.duration > 0 ? `${(next.time / next.duration) * 100}%` : "0%",
			});
			if (next.duration > 0 && next.duration !== lastDuration) {
				void this.refreshChapters(video, next.duration);
				await this.refreshMoments();
			}
			await this.followClip(video, next);
			this.showClip();
			this.showAiNotes();
			await this.listener?.tick(video, next, this.target);
			this.transcript?.tick(next.time);
			this.callbacks.onTick(this.target, next.time, next.duration);
		} finally {
			this.busy = false;
			this.fitTools();
		}
	}

	/** The site went on to another lesson: from here on, timestamps, progress and the transcript are about that one. */
	private followPage(video: VideoPlayer, next: VideoState): void {
		const parsed = next.duration > 0 ? parseVideoUrl(next.page?.url, 0) : null;
		if (!parsed) return;
		this.page ??= { key: parsed.videoKey, duration: next.duration };
		if (parsed.videoKey === this.page.key) {
			// An ad is shorter than its lesson.
			this.page.duration = Math.max(this.page.duration, next.duration);
			return;
		}
		// The address can change before the video does, or without a new video at all.
		if (Math.abs(next.duration - this.page.duration) < 1) return;
		this.page = { key: parsed.videoKey, duration: next.duration };
		this.target = { parsed: { ...parsed, embedUrl: null }, title: next.page?.title };
		this.openedAt = Date.now();
		this.pendingSeek = null;
		this.clip = null;
		this.clipStart = null;
		this.chapters = [];
		this.chaptersEl.empty();
		this.transcript?.close();
		this.addTranscript(this.target, video);
		(this.leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();
		void this.refreshMoments();
		this.callbacks.onNewLesson();
	}

	/** The pane was moved and lost its page: go on where they were. */
	private async reopen(): Promise<void> {
		const { video, target } = this;
		if (!(video instanceof WebviewVideo) || !target) return;
		const from = this.embedded ?? target.parsed;
		this.before = this.state ?? this.before;
		const seconds = Math.floor(this.pendingSeek ?? this.before?.time ?? from.seconds);
		const parsed = parseVideoUrl(buildTimestampUrl(from.originalUrl, seconds)) ?? from;
		this.started = this.loaded = false;
		this.stuckTicks = 0;
		this.page = null;
		this.pendingSeek = seconds;
		await video.load(parsed, this.embedded ? target.parsed.originalUrl : undefined);
	}

	private async useEmbeddedPlayer(video: WebviewVideo): Promise<void> {
		if (this.target?.parsed.embedUrl || this.embedded) return;
		// The page's own video can take a moment, and an advert in a frame is faster.
		if (Date.now() - this.openedAt > OWN_VIDEO_MS) await video.lookInFrames();
		if (this.pageMode) return;
		const src = await video.embeddedPlayer();
		const parsed = src ? parseVideoUrl(src, this.pendingSeek) : null;
		if (!parsed?.embedUrl || !this.target || video !== this.video) return;
		this.embedded = parsed;
		this.pendingSeek = null;
		await video.load(parsed, this.target.parsed.originalUrl);
	}

	/** Switch between just the video and the site's own page (to sign in or change lesson). */
	private async togglePage(): Promise<void> {
		const { video, target } = this;
		if (!(video instanceof WebviewVideo) || !target) return;
		this.pageMode = !this.pageMode;
		this.pageBtn?.toggleClass("is-active", this.pageMode);
		if (this.embedded) {
			this.embedded = null;
			this.started = false;
			this.loaded = false;
			this.pendingSeek = Math.floor(this.state?.time ?? 0) || null;
			await video.load(target.parsed);
		} else {
			await video.fill(!this.pageMode);
		}
		this.fitStage(this.state);
	}

	/** A video gets its own shape, so the site's buttons stay on the picture. A site's page gets all the room. */
	private fitStage(state: VideoState | null): void {
		const isPlayer = this.video instanceof LocalVideo || !!this.target?.parsed.embedUrl || !!this.embedded;
		this.contentEl.toggleClass("is-page", this.pageMode || (!isPlayer && !state?.filled && (!state?.duration || !!state.signIn)));
		// An ad can have another shape than its video.
		if (state?.shape && !state.ad) this.stageEl.setCssProps({ "--hn-shape": state.shape.toFixed(2) });
	}

	private renderEmpty(): void {
		this.contentEl.empty();
		const empty = this.contentEl.createDiv({ cls: "hn-player-empty" });
		setIcon(empty.createDiv({ cls: "hn-player-empty-icon" }), "play-circle");
		const { saved } = this;
		if (saved) {
			empty.createEl("p", { cls: "hn-player-empty-title", text: saved.title || t("Your last video") });
			const btn = empty.createEl("button", {
				cls: "mod-cta",
				text: saved.seconds ? t("Resume {time}", { time: formatTimestamp(saved.seconds) }) : t("Watch"),
			});
			btn.addEventListener("click", () => this.callbacks.onResume(saved));
			return;
		}
		empty.createEl("p", { cls: "hn-player-empty-title", text: t("No video open") });
		empty.createEl("p", {
			cls: "hn-player-empty-desc",
			text: t("Click a timestamp in a video note to watch it here."),
		});
		empty.createEl("button", { cls: "mod-cta", text: t("New video note") }).addEventListener("click", () => this.callbacks.onNewNote());
	}

	/** We don't know where the file is, or Obsidian can't play it. */
	private renderFileProblem(target: PlayerTarget): void {
		this.stop();
		this.state = null;
		const root = this.contentEl;
		root.empty();
		const { parsed, file } = target;
		const empty = root.createDiv({ cls: "hn-player-empty" });
		setIcon(empty.createDiv({ cls: "hn-player-empty-icon" }), "file-video");
		empty.createEl("p", {
			cls: "hn-player-empty-title",
			text: parsed.localPath?.split(/[\\/]/).pop() ?? t("Video"),
		});
		const vaultPath = file?.vaultPath;
		let desc = t("Choose this video on your computer to watch it here. You only need to do this once.");
		if (vaultPath) desc = t("Obsidian can't play this video file. MP4 and WebM files work.");
		else if (file?.src) desc = t("This video has moved, or Obsidian can't play it. MP4 and WebM files work.");
		empty.createEl("p", { cls: "hn-player-empty-desc", text: desc });
		const btn = empty.createEl("button", {
			cls: "mod-cta",
			text: vaultPath ? t("Open in another app") : t("Choose video"),
		});
		btn.addEventListener("click", () => {
			if (vaultPath) this.callbacks.onOpenInOtherApp(vaultPath);
			else this.pickFile(parsed);
		});
	}

	private pickFile(parsed: ParsedVideoUrl): void {
		pickVideoFile((path) =>
			this.callbacks.onFilePicked({ ...parsed, seconds: Math.floor(this.state?.time ?? parsed.seconds) }, path),
		);
	}

	private button(parent: HTMLElement, icon: string, label: string, onClick: () => void, command?: string): HTMLElement {
		return videoButton(this.app, parent, icon, label, onClick, command);
	}

	private describe(btn: HTMLElement, label: string): void {
		describe(this.app, btn, label);
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();
		root.removeClasses(["is-blocked", "is-audio", "has-transcript"]);
		root.addClass("is-waiting");
		this.toolsEl = this.takeBtn = null;
		const { target } = this;
		if (!target) return;
		const { parsed, file } = target;
		if (file && !file.src) {
			this.renderFileProblem(target);
			return;
		}

		const stage = root.createDiv({ cls: "hn-watch-stage" });
		this.stageEl = stage;
		if (file?.src) {
			const video = new LocalVideo(
				stage,
				() => {
					if (this.video === video) this.renderFileProblem(target);
				},
				() => this.callbacks.findSubtitles(target),
			);
			this.video = video;
			video.open(file.src);
		} else {
			this.video = new WebviewVideo(stage, () => void this.reopen());
		}
		this.fitStage(null);

		this.barEl = root.createDiv({ cls: "hn-watch-bar" });
		this.progressEl = this.barEl.createDiv({ cls: "hn-watch-progress" });
		this.rangeEl = this.barEl.createDiv({ cls: "hn-watch-range" });
		this.chaptersEl = this.barEl.createDiv({ cls: "hn-watch-chapters" });
		this.momentsEl = this.barEl.createDiv({ cls: "hn-watch-moments" });
		this.barEl.addEventListener("mousedown", (evt) => evt.preventDefault());
		this.barEl.addEventListener("click", (evt) => {
			const box = this.barEl.getBoundingClientRect();
			const duration = this.state?.duration ?? 0;
			if (duration > 0) this.jump(((evt.clientX - box.left) / box.width) * duration);
		});

		const tools = root.createDiv({ cls: "hn-watch-tools" });
		this.toolsEl = tools;
		this.fitFor = "";
		this.backBtn = this.button(tools, "rotate-ccw", "", () => this.skip(-1), "back-10");
		this.playBtn = this.button(tools, "play", t("Play"), () => this.togglePlay(), "play-pause");
		this.forwardBtn = this.button(tools, "rotate-cw", "", () => this.skip(1), "forward-10");
		this.showSkip();
		this.timeEl = tools.createSpan({ cls: "hn-watch-time" });
		this.speedBtn = this.button(tools, "gauge", t("Playback speed"), () => this.nextSpeed());
		this.speedBtn.addClass("hn-watch-speed");
		this.speedBtn.setText("1×");
		this.replayBtn = this.button(tools, "skip-back", t("Play the clip again"), () => void this.replayClip());
		this.replayBtn.addClass("hn-watch-replay");
		this.replayBtn.createSpan();
		this.repeatBtn = this.button(tools, "repeat", t("Repeat the clip"), () => this.toggleRepeat(), "repeat-clip");
		this.repeatBtn.addClass("hn-watch-repeat");

		this.hintEl = tools.createSpan({
			cls: "hn-watch-hint",
			text: parsed.embedUrl || file ? t("Loading…") : t("Sign in or press play on the page to start."),
		});

		const right = tools.createDiv({ cls: "hn-watch-tools-right" });
		this.takeBtn = this.button(right, "file-text", t("Open this video's note, or start one"), () => this.callbacks.onTakeNotes(), "take-notes");
		this.takeBtn.addClass("hn-watch-take");
		scrollingText(this.takeBtn);
		this.showTakeNotes();
		if (!parsed.embedUrl && !file) {
			this.pageBtn = this.button(right, "panel-top", t("Show the whole page"), () => void this.togglePage());
		}
		if (file && !file.vaultPath) {
			this.button(right, "folder-open", t("Choose a different file"), () => this.pickFile(parsed));
		}
		if (!file) {
			this.button(right, "external-link", t("Open in browser"), () =>
				this.callbacks.onOpenInBrowser((this.target?.parsed ?? parsed).originalUrl, Math.floor(this.state?.time ?? parsed.seconds)),
			);
		}
		const action = (icon: string, text: string, label: string, run: () => void, command: string): HTMLElement => {
			const btn = this.button(right, icon, label, run, command);
			btn.addClass("hn-watch-action");
			btn.createSpan({ text });
			return btn;
		};
		this.aiBtn = action("notebook-pen", t("AI Notes"), t("Have study notes written as you watch"), () => this.callbacks.aiNotes.toggle(), "ai-notes");
		this.aiBtn.addClasses(["hn-watch-ai", "hn-watch-adds"]);
		this.transcriptBtn = action("captions", t("Transcript"), t("Show or hide the transcript"), () => this.toggleTranscript(), "toggle-transcript");
		this.transcriptBtn.addClass("hn-watch-minor");
		this.clipBtn = action("scissors", t("Clip"), t("Start a clip here"), () => this.toggleClip(), "clip");
		this.clipBtn.addClasses(["hn-watch-minor", "hn-watch-adds"]);
		action("clock", t("Timestamp"), t("Add a timestamp to your note"), this.callbacks.onTimestamp, "insert-timestamp").addClass("hn-watch-adds");
		action("camera", t("Screenshot"), t("Add a screenshot to your note"), this.callbacks.onScreenshot, "insert-screenshot").addClasses(["hn-watch-picture", "hn-watch-adds"]);
		this.button(right, "crop", t("Add part of the picture to your note"), () => this.callbacks.onCrop(), "crop-screenshot").addClasses([
			"hn-watch-action",
			"hn-watch-picture",
			"hn-watch-adds",
		]);
		this.showClip();
		this.showAiNotes();
		if (this.video) this.addTranscript(target, this.video);
	}
}

function toBytes(base64: string): ArrayBuffer {
	return Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0)).buffer;
}

/** Mark the last moment the video has passed, so the note shows where you are. */
export function highlightCurrentMoment(noteEl: HTMLElement, videoKey: string, seconds: number): void {
	let current: HTMLElement | null = null;
	let best = -1;
	const chips = Array.from(noteEl.querySelectorAll<HTMLElement>("a.hn-timestamp, a.hn-shot-play"));
	for (const chip of chips) {
		const at = Number(chip.dataset.hnSeconds);
		if (!Number.isFinite(at) || at > seconds + 0.5 || at < best) continue;
		if (parseVideoUrl(chip.getAttribute("href"))?.videoKey !== videoKey) continue;
		best = at;
		current = chip;
	}
	for (const chip of chips) chip.toggleClass("is-current", chip === current);
}
