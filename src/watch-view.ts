import { ItemView, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { LocalVideo, pickVideoFile } from "./local-video";
import type { PlayerTarget } from "./player-view";
import type { ParsedVideoUrl, PlaybackRequest, TimestampMatch } from "./types";
import { buildTimestampUrl, formatTimestamp, parseVideoUrl } from "./video-url";
import { WebviewVideo, type VideoPlayer, type VideoState } from "./webview-video";

export const VIEW_TYPE_HOVERNOTES_WATCH = "hovernotes-watch";

const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
const TICK_MS = 400;
/** About five seconds of downloaded but undecodable video. */
const STUCK_TICKS = 12;

export interface WatchCallbacks {
	onTimestamp: () => void;
	onScreenshot: () => void;
	/** Reopen the video that was playing when Obsidian last closed. */
	onResume: (req: PlaybackRequest) => void;
	onOpenInBrowser: (url: string, seconds: number) => void;
	/** The learner showed us where a local video is. */
	onFilePicked: (parsed: ParsedVideoUrl, path: string) => void;
	onOpenInOtherApp: (vaultPath: string) => void;
	/** Runs whenever playback moves, so the note can highlight the current moment. */
	onTick: (videoKey: string, seconds: number) => void;
	getMoments: (videoKey: string) => Promise<TimestampMatch[]>;
	onClosed: () => void;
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
	private started = false;
	private stuckTicks = 0;
	private busy = false;

	private playBtn!: HTMLElement;
	private timeEl!: HTMLElement;
	private speedBtn!: HTMLElement;
	private barEl!: HTMLElement;
	private progressEl!: HTMLElement;
	private momentsEl!: HTMLElement;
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
		return this.target?.title?.trim() || "Video";
	}

	getIcon(): string {
		return "play-circle";
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass("hn-watch");
		this.registerInterval(window.setInterval(() => void this.tick(), TICK_MS));
		if (!this.target) this.renderEmpty();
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
		};
		return { ...state, video };
	}

	/** Never load a video on startup: offer it, and wait for the click. */
	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const video = (state as { video?: PlaybackRequest } | null)?.video;
		if (!this.target && typeof video?.url === "string") {
			this.saved = video;
			this.renderEmpty();
		}
		await super.setState(state, result);
	}

	get videoKey(): string | null {
		return this.target?.parsed.videoKey ?? null;
	}

	private stop(): void {
		// A <video> keeps playing its sound after it leaves the page.
		if (this.video instanceof LocalVideo) this.video.close();
		this.video = null;
	}

	/** Same video: jump without reloading. Different video: load it. */
	async show(target: PlayerTarget): Promise<void> {
		const { parsed } = target;
		// Two folders can each have a "lecture.mp4", so compare the file as well.
		const sameFile = this.target?.file?.src === target.file?.src;
		if (this.video && this.videoKey === parsed.videoKey && sameFile) {
			if (!(await this.video.seek(parsed.seconds))) this.pendingSeek = parsed.seconds;
			return;
		}

		this.target = target;
		this.state = null;
		this.embedded = null;
		this.pageMode = false;
		this.started = false;
		this.stuckTicks = 0;
		// Embeds start at the right second by themselves; other pages need a seek once the video exists.
		this.pendingSeek = !parsed.embedUrl && parsed.seconds > 0 ? parsed.seconds : null;
		this.stop();
		this.render();
		(this.leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();
		void this.refreshMoments();
		if (this.video instanceof WebviewVideo) await this.video.load(parsed);
	}

	playback(): { seconds: number; label: string; url: string } | null {
		if (!this.target || !this.state) return null;
		const seconds = Math.floor(this.state.time);
		return {
			seconds,
			label: formatTimestamp(seconds),
			url: buildTimestampUrl(this.target.parsed.originalUrl, seconds),
		};
	}

	async frame(): Promise<ArrayBuffer | null> {
		const frame = await this.video?.frame();
		if (!frame) return null;
		return Uint8Array.from(atob(frame.base64), (ch) => ch.charCodeAt(0)).buffer;
	}

	togglePlay(): void {
		void this.video?.togglePlay().then(() => this.tick());
	}

	skip(delta: number): void {
		void this.video?.skip(delta).then(() => this.tick());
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
				cls: "hn-watch-moment",
				attr: { "aria-label": `${moment.label} · ${moment.context.slice(0, 80)}` },
			});
			dot.setCssProps({ "--hn-at": `${(moment.seconds / duration) * 100}%` });
			dot.addEventListener("click", (evt) => {
				evt.stopPropagation();
				void this.video?.seek(moment.seconds);
			});
		}
	}

	private async tick(): Promise<void> {
		if (this.busy || !this.video || !this.target) return;
		this.busy = true;
		try {
			const video = this.video;
			const next = await video.state();
			if (video !== this.video) return;
			const lastDuration = this.state?.duration ?? 0;
			this.state = next;

			this.contentEl.toggleClass("is-waiting", !next);
			if (!next) {
				if (video instanceof WebviewVideo) await this.useEmbeddedPlayer(video);
				return;
			}
			this.stuckTicks = next.stuck ? this.stuckTicks + 1 : 0;
			const blocked = this.stuckTicks > STUCK_TICKS;
			if (blocked) this.hintEl.setText("This video can't play here. Open it in your browser.");
			this.contentEl.toggleClass("is-blocked", blocked);

			// The learner already clicked Watch, so don't make them press play again.
			if (!this.started && !next.stuck && next.duration > 0) {
				this.started = true;
				if (next.paused) this.pendingSeek ??= next.time;
			}

			// An ad is shorter than the moment we want: wait for the real video.
			if (this.pendingSeek !== null && next.duration > this.pendingSeek) {
				const seconds = this.pendingSeek;
				this.pendingSeek = null;
				await video.seek(seconds);
			}
			const isPage = video instanceof WebviewVideo && !this.target.parsed.embedUrl && !this.embedded;
			if (isPage && !next.filled && !this.pageMode && next.duration > 0) {
				await video.fill(true);
			}

			setIcon(this.playBtn, next.paused ? "play" : "pause");
			this.playBtn.setAttribute("aria-label", next.paused ? "Play" : "Pause");
			this.timeEl.setText(
				next.duration > 0
					? `${formatTimestamp(next.time)} / ${formatTimestamp(next.duration)}`
					: formatTimestamp(next.time),
			);
			this.speedBtn.setText(`${next.rate}×`);
			this.progressEl.setCssProps({
				"--hn-at": next.duration > 0 ? `${(next.time / next.duration) * 100}%` : "0%",
			});
			if (next.duration > 0 && next.duration !== lastDuration) await this.refreshMoments();
			this.callbacks.onTick(this.target.parsed.videoKey, next.time);
		} finally {
			this.busy = false;
		}
	}

	private async useEmbeddedPlayer(video: WebviewVideo): Promise<void> {
		if (this.target?.parsed.embedUrl || this.embedded || this.pageMode) return;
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
			this.pendingSeek = Math.floor(this.state?.time ?? 0) || null;
			await video.load(target.parsed);
		} else {
			await video.fill(!this.pageMode);
		}
	}

	private renderEmpty(): void {
		this.contentEl.empty();
		const empty = this.contentEl.createDiv({ cls: "hn-player-empty" });
		setIcon(empty.createDiv({ cls: "hn-player-empty-icon" }), "play-circle");
		const { saved } = this;
		if (saved) {
			empty.createEl("p", { cls: "hn-player-empty-title", text: saved.title || "Your last video" });
			const btn = empty.createEl("button", {
				cls: "mod-cta",
				text: saved.seconds ? `Resume ${formatTimestamp(saved.seconds)}` : "Watch",
			});
			btn.addEventListener("click", () => this.callbacks.onResume(saved));
			return;
		}
		empty.createEl("p", { cls: "hn-player-empty-title", text: "No video open" });
		empty.createEl("p", {
			cls: "hn-player-empty-desc",
			text: "Click a timestamp in a video note to watch it here.",
		});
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
			text: parsed.localPath?.split(/[\\/]/).pop() ?? "Video",
		});
		const vaultPath = file?.vaultPath;
		let desc = "Choose this video on your computer to watch it here. You only need to do this once.";
		if (vaultPath) desc = "Obsidian can't play this video file. MP4 and WebM files work.";
		else if (file?.src) desc = "This video has moved, or Obsidian can't play it. MP4 and WebM files work.";
		empty.createEl("p", { cls: "hn-player-empty-desc", text: desc });
		const btn = empty.createEl("button", {
			cls: "mod-cta",
			text: vaultPath ? "Open in another app" : "Choose video",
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

	private button(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLElement {
		const btn = parent.createEl("button", {
			cls: "clickable-icon hn-watch-btn",
			attr: { type: "button", "aria-label": label },
		});
		setIcon(btn, icon);
		// Keep the text cursor in the note, so the learner can go on typing.
		btn.addEventListener("mousedown", (evt) => evt.preventDefault());
		btn.addEventListener("click", onClick);
		return btn;
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();
		root.removeClass("is-blocked");
		root.addClass("is-waiting");
		const { target } = this;
		if (!target) return;
		const { parsed, file } = target;
		if (file && !file.src) {
			this.renderFileProblem(target);
			return;
		}

		const stage = root.createDiv({ cls: "hn-watch-stage" });
		if (file?.src) {
			const video = new LocalVideo(stage, () => {
				if (this.video === video) this.renderFileProblem(target);
			});
			this.video = video;
			video.open(file.src);
		} else {
			this.video = new WebviewVideo(stage);
		}

		this.barEl = root.createDiv({ cls: "hn-watch-bar" });
		this.progressEl = this.barEl.createDiv({ cls: "hn-watch-progress" });
		this.momentsEl = this.barEl.createDiv({ cls: "hn-watch-moments" });
		this.barEl.addEventListener("mousedown", (evt) => evt.preventDefault());
		this.barEl.addEventListener("click", (evt) => {
			const box = this.barEl.getBoundingClientRect();
			const duration = this.state?.duration ?? 0;
			if (duration > 0) void this.video?.seek(((evt.clientX - box.left) / box.width) * duration);
		});

		const tools = root.createDiv({ cls: "hn-watch-tools" });
		this.button(tools, "rotate-ccw", "Back 10 seconds", () => this.skip(-10));
		this.playBtn = this.button(tools, "play", "Play", () => this.togglePlay());
		this.button(tools, "rotate-cw", "Forward 10 seconds", () => this.skip(10));
		this.timeEl = tools.createSpan({ cls: "hn-watch-time" });
		this.speedBtn = this.button(tools, "gauge", "Playback speed", () => {
			const idx = SPEEDS.indexOf(this.state?.rate ?? 1);
			void this.video?.setRate(SPEEDS[(idx + 1) % SPEEDS.length]).then(() => this.tick());
		});
		this.speedBtn.addClass("hn-watch-speed");
		this.speedBtn.setText("1×");

		this.hintEl = tools.createSpan({
			cls: "hn-watch-hint",
			text: parsed.embedUrl || file ? "Loading…" : "Sign in or press play on the page to start.",
		});

		const right = tools.createDiv({ cls: "hn-watch-tools-right" });
		if (!parsed.embedUrl && !file) {
			this.pageBtn = this.button(right, "panel-top", "Show the whole page", () => void this.togglePage());
		}
		if (file && !file.vaultPath) {
			this.button(right, "folder-open", "Choose a different file", () => this.pickFile(parsed));
		}
		if (!file) {
			this.button(right, "external-link", "Open in browser", () =>
				this.callbacks.onOpenInBrowser(parsed.originalUrl, Math.floor(this.state?.time ?? parsed.seconds)),
			);
		}
		for (const [icon, text, label, run] of [
			["clock", "Timestamp", "Add a timestamp to your note", this.callbacks.onTimestamp],
			["camera", "Screenshot", "Add a screenshot to your note", this.callbacks.onScreenshot],
		] as const) {
			const btn = this.button(right, icon, label, run);
			btn.addClass("hn-watch-action");
			btn.createSpan({ text });
		}
	}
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
