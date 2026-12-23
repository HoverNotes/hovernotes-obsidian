import { Notice, Platform, setIcon, type App, type MarkdownView } from "obsidian";
import type { ParsedVideoUrl, PictureFormat, PlayerTarget } from "./types";
import type { KeyboardBar } from "./keyboard-bar";
import { canPictureThePage, pictureOfThePage, pictureOfVideo, type PhonePicture } from "./phone-camera";
import { formatTimestamp, isAudioFile } from "./video-url";
import { t } from "./i18n";
import { PHONE_PLAYER_URL } from "./links";

const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
/** What YouTube calls these. */
const PLAYING = 1;
const LOADING_MORE = 3;
/** YouTube's error when it can't tell which web page its player is on. */
const NO_PAGE = 153;
/** With no word from the video by then, something is wrong. */
const PATIENCE_MS = 12000;
/** A player can say it is ready a moment before it listens, so ask it to start a few times. */
const START_TRIES = 8;
const TWO_ROWS = 100;
const SLOWEST = 0.25;
const FASTEST = 2;

export interface PhonePlayerCallbacks {
	app: App;
	bar: KeyboardBar;
	onTimestamp: () => void;
	onScreenshot: () => void;
	onOpenInBrowser: (url: string, seconds: number) => void;
	/** The player opened, closed or went to another note. */
	onChanged: () => void;
	/** Twice a second while it plays. */
	onTick: (target: PlayerTarget, note: MarkdownView, seconds: number, duration: number) => void;
	skipSeconds: () => number;
	noteVideoKey: (note: MarkdownView) => string | null;
}

/**
 * The player on phones and tablets: at the top of the note, so people can watch and write. While the
 * keyboard is up on a phone, its buttons are in Obsidian's bar above the keyboard, which leaves room for the words.
 */
export class PhonePlayer {
	private target: PlayerTarget | null = null;
	private noteView: MarkdownView | null = null;
	private notePath = "";
	private el: HTMLElement | null = null;
	private frame: HTMLIFrameElement | null = null;
	private media: HTMLMediaElement | null = null;
	private playBtn: HTMLElement | null = null;
	private cameraBtn: HTMLElement | null = null;
	private speedBtn: HTMLElement | null = null;
	private timeEl: HTMLElement | null = null;
	private toolsEl: HTMLElement | null = null;
	private blockedEl: HTMLElement | null = null;
	private listening: AbortController | null = null;
	private timer = 0;
	/** What the video last said, and when. */
	private said = { seconds: 0, at: 0, playing: false, rate: 1 };
	private duration = 0;
	/** A page of ours holds YouTube's player. YouTube refuses to play in Obsidian on an iPhone or iPad without one. */
	private onPage = Platform.isIosApp;
	private answered = false;
	private startTries = 0;
	private openedAt = 0;

	constructor(private readonly callbacks: PhonePlayerCallbacks) {}

	get note(): MarkdownView | null {
		return this.noteView;
	}

	get title(): string | undefined {
		return this.target?.title;
	}

	get videoKey(): string | null {
		return this.target?.parsed.videoKey ?? null;
	}

	playback(): { url: string; seconds: number } | null {
		return this.target ? { url: this.target.parsed.originalUrl, seconds: Math.floor(this.now()) } : null;
	}

	show(target: PlayerTarget, note: MarkdownView): void {
		const same = this.el?.isConnected && this.noteView === note && this.videoKey === target.parsed.videoKey;
		if (same && this.answered && !this.blockedEl) {
			this.target = target;
			this.seek(target.parsed.seconds);
			this.play();
			return;
		}
		this.close();
		this.target = target;
		this.noteView = note;
		this.notePath = note.file?.path ?? "";
		this.said = { seconds: target.parsed.seconds, at: Date.now(), playing: false, rate: 1 };
		this.duration = 0;
		this.answered = false;
		this.openedAt = Date.now();
		this.build(target, note);
		this.callbacks.onChanged();
	}

	close(): void {
		if (!this.target) return;
		window.clearInterval(this.timer);
		this.listening?.abort();
		this.media?.pause();
		this.el?.remove();
		this.noteView?.containerEl.removeClass("hn-has-phone-player");
		this.callbacks.bar.hide();
		this.target = this.noteView = this.el = this.toolsEl = this.cameraBtn = this.frame = this.media = this.blockedEl = null;
		this.callbacks.onChanged();
	}

	/** Not of a recording, and of a site's video only when the phone's app can take a picture of the page. */
	get canPicture(): boolean {
		if (!this.el || !this.answered || this.blockedEl || this.el.hasClass("is-audio")) return false;
		return !!this.media || canPictureThePage();
	}

	async picture(format: PictureFormat): Promise<PhonePicture | null> {
		const stage = this.el?.querySelector<HTMLElement>(".hn-phone-stage");
		if (!stage || !this.canPicture) return null;
		return this.media instanceof HTMLVideoElement ? pictureOfVideo(this.media, format) : pictureOfThePage(this.callbacks.app, stage);
	}

	/** They went to another note or tab: no sound from a video that isn't on the screen. */
	follow(): void {
		const note = this.noteView;
		if (!note || !this.target) return;
		if (!this.el?.isConnected) {
			this.close();
			return;
		}
		const path = note.file?.path ?? "";
		if (path !== this.notePath) {
			if (this.callbacks.noteVideoKey(note) !== this.videoKey) {
				this.close();
				return;
			}
			this.notePath = path;
		}
		if (!note.containerEl.isShown()) this.pause();
	}

	/** The note has a new name, not another video. */
	renamed(from: string, to: string): void {
		if (this.notePath === from) this.notePath = to;
	}

	togglePlay(): void {
		if (this.said.playing) this.pause();
		else this.play();
	}

	skip(direction: 1 | -1): void {
		this.seek(this.now() + direction * this.callbacks.skipSeconds());
	}

	play(): void {
		if (this.media) void this.media.play().catch(() => undefined);
		else this.tell("playVideo", "play");
	}

	pause(): void {
		this.startTries = 0;
		if (this.media) this.media.pause();
		else this.tell("pauseVideo", "pause");
	}

	private seek(to: number): void {
		const seconds = Math.max(0, to);
		if (this.media) this.media.currentTime = seconds;
		else this.tell("seekTo", "setCurrentTime", seconds);
		this.hear({ seconds });
	}

	changeSpeed(direction: 1 | -1): void {
		this.setSpeed(Math.min(FASTEST, Math.max(SLOWEST, this.said.rate + direction / 4)));
	}

	setSpeed(rate: number): void {
		if (this.media) this.media.playbackRate = rate;
		else this.tell("setPlaybackRate", "setPlaybackRate", rate);
		this.hear({ rate });
	}

	/** The video speaks about once a second, so count on from there. */
	private now(): number {
		if (this.media) return this.media.currentTime;
		const { seconds, at, playing, rate } = this.said;
		return playing ? seconds + ((Date.now() - at) / 1000) * rate : seconds;
	}

	private hear(news: Partial<{ seconds: number; playing: boolean; rate: number }>): void {
		if (news.playing) this.startTries = 0;
		this.said = { ...this.said, seconds: news.seconds ?? this.now(), playing: news.playing ?? this.said.playing, rate: news.rate ?? this.said.rate, at: Date.now() };
		this.refresh();
	}

	private tell(youtube: string, vimeo: string, value?: number): void {
		const isYouTube = this.target?.parsed.platform === "youtube";
		this.post(
			isYouTube
				? { event: "command", func: youtube, args: value === undefined ? [] : youtube === "seekTo" ? [value, true] : [value] }
				: { method: vimeo, value },
		);
	}

	private post(message: object): void {
		if (this.frame) this.frame.contentWindow?.postMessage(JSON.stringify(message), new URL(this.frame.src).origin);
	}

	private onMessage(evt: MessageEvent): void {
		const frame = this.frame;
		if (!frame || evt.source !== frame.contentWindow || evt.origin !== new URL(frame.src).origin) return;
		let said: unknown = evt.data;
		try {
			if (typeof said === "string") said = JSON.parse(said);
		} catch {
			return;
		}
		if (!said || typeof said !== "object") return;
		const { event, method, value: answer, info, data } = said as { event?: string; method?: string; value?: unknown; info?: unknown; data?: { seconds?: number; duration?: number } };
		if (this.target?.parsed.platform === "youtube") {
			if (event === "onError") {
				if (info === NO_PAGE && !this.onPage && this.target) {
					this.onPage = true;
					this.openedAt = Date.now();
					frame.src = this.address(this.target.parsed);
				} else this.showBlocked();
				return;
			}
			this.ready();
			if (!info || typeof info !== "object") return;
			const { currentTime, playerState, playbackRate, duration } = info as Partial<Record<"currentTime" | "playerState" | "playbackRate" | "duration", number>>;
			if (duration) this.duration = duration;
			this.hear({
				seconds: typeof currentTime === "number" ? currentTime : undefined,
				playing: typeof playerState === "number" ? playerState === PLAYING || playerState === LOADING_MORE : undefined,
				rate: typeof playbackRate === "number" ? playbackRate : undefined,
			});
			return;
		}
		if (event === "ready") {
			for (const value of ["timeupdate", "play", "pause", "ended"]) this.post({ method: "addEventListener", value });
			this.ready();
		} else if (event === "timeupdate" && typeof data?.seconds === "number") {
			if (data.duration) this.duration = data.duration;
			this.hear({ seconds: data.seconds });
			// It may have started before it was listening to us.
			if (!this.said.playing) this.post({ method: "getPaused" });
		} else if (method === "getPaused") this.hear({ playing: answer === false });
		else if (event === "play") this.hear({ playing: true });
		else if (event === "pause" || event === "ended") this.hear({ playing: false });
	}

	private ready(): void {
		if (this.answered) return;
		this.answered = true;
		this.el?.removeClass("is-loading");
		this.offerButtons();
		// A phone may refuse this until they press play on the video itself.
		this.startTries = START_TRIES;
		this.play();
	}

	/** The camera only appears once there is something it can take. */
	private offerButtons(): void {
		const camera = this.canPicture;
		this.cameraBtn?.toggle(camera);
		const inBar =
			Platform.isPhone && this.callbacks.bar.show(["insert-timestamp", ...(camera ? ["insert-screenshot"] : []), "back-10", "play-pause", "forward-10"]);
		this.el?.toggleClass("has-bar", inBar);
		this.callbacks.bar.setPlaying(this.said.playing);
		this.fit();
	}

	private tick(): void {
		if (this.frame && !this.answered && !this.blockedEl) {
			if (this.target?.parsed.platform === "youtube") this.post({ event: "listening", id: 1, channel: "widget" });
			if (Date.now() - this.openedAt > PATIENCE_MS) this.showBlocked();
		}
		if (this.startTries > 0) {
			this.startTries--;
			this.play();
		}
		const end = this.target?.end;
		if (end && this.said.playing && this.now() >= end) {
			this.pause();
			if (this.target) this.target.end = null;
		}
		if (this.said.playing && this.target && this.noteView) this.callbacks.onTick(this.target, this.noteView, this.now(), this.duration);
		this.refresh();
	}

	private refresh(): void {
		const time = formatTimestamp(Math.floor(this.now()));
		const longer = time.length !== this.timeEl?.getText().length;
		this.timeEl?.setText(time);
		if (longer) this.fit();
		this.speedBtn?.setText(`${this.said.rate}×`);
		const state = this.said.playing ? "pause" : "play";
		if (this.playBtn && this.playBtn.dataset.state !== state) {
			this.playBtn.dataset.state = state;
			setIcon(this.playBtn, state);
			this.callbacks.bar.setPlaying(this.said.playing);
			this.playBtn.setAttribute("aria-label", this.said.playing ? t("Pause") : t("Play"));
		}
	}

	/** On a small phone, or in a language with long words, the Timestamp button is only its picture. */
	private fit(): void {
		const tools = this.toolsEl;
		const word = tools?.querySelector(".hn-phone-stamp span");
		if (!tools || !word) return;
		tools.removeClass("is-tight");
		tools.toggleClass("is-tight", word.scrollWidth > word.clientWidth || tools.offsetHeight > TWO_ROWS);
	}

	private showBlocked(): void {
		if (this.blockedEl || !this.el || !this.target) return;
		const { originalUrl } = this.target.parsed;
		this.el.removeClass("is-loading");
		this.cameraBtn?.hide();
		this.blockedEl = this.el.querySelector<HTMLElement>(".hn-phone-stage")?.createDiv({ cls: "hn-phone-blocked" }) ?? null;
		this.blockedEl?.createEl("p", { text: t("This video can't play here. Open it in your browser.") });
		this.blockedEl
			?.createEl("button", { cls: "mod-cta", text: t("Open in browser") })
			.addEventListener("click", () => this.callbacks.onOpenInBrowser(originalUrl, Math.floor(this.now())));
	}

	private build(target: PlayerTarget, note: MarkdownView): void {
		const { parsed, file } = target;
		const audio = isAudioFile(parsed.localPath ?? "");
		const el = createDiv({ cls: "hn-phone is-loading" });
		this.el = el;
		this.listening = new AbortController();
		const { signal } = this.listening;
		const stage = el.createDiv({ cls: "hn-phone-stage" });

		if (file?.src) {
			const media = stage.createEl(audio ? "audio" : "video", { attr: { src: file.src, controls: "", playsinline: "", preload: "auto" } });
			this.media = media;
			el.toggleClass("is-audio", audio);
			media.addEventListener("loadedmetadata", () => {
				media.currentTime = parsed.seconds;
				this.duration = media.duration;
				this.ready();
			});
			media.addEventListener("error", () => {
				new Notice(t("Obsidian can't play this video file. MP4 and WebM files work."));
				this.close();
			});
			for (const name of ["play", "pause", "ratechange", "seeked"]) {
				media.addEventListener(name, () => this.hear({ seconds: media.currentTime, playing: !media.paused, rate: media.playbackRate }));
			}
		} else {
			this.frame = stage.createEl("iframe", {
				attr: {
					src: this.address(parsed),
					title: target.title || t("Video"),
					allow: "autoplay; encrypted-media; picture-in-picture; fullscreen",
					allowfullscreen: "true",
				},
			});
			window.addEventListener("message", (evt) => this.onMessage(evt), { signal });
		}

		const tools = el.createDiv({ cls: "hn-phone-tools" });
		this.toolsEl = tools;
		const button = (icon: string, label: string, run: () => void): HTMLElement => {
			const btn = tools.createEl("button", { cls: "clickable-icon hn-phone-btn", attr: { type: "button", "aria-label": label } });
			setIcon(btn, icon);
			// Keep the cursor in the note and the keyboard as it is.
			btn.addEventListener("mousedown", (evt) => evt.preventDefault());
			btn.addEventListener("click", run);
			return btn;
		};
		const skip = String(this.callbacks.skipSeconds());
		button("rotate-ccw", t("Back {seconds} seconds", { seconds: skip }), () => this.skip(-1));
		this.playBtn = button("play", t("Play"), () => this.togglePlay());
		button("rotate-cw", t("Forward {seconds} seconds", { seconds: skip }), () => this.skip(1));
		this.timeEl = tools.createSpan({ cls: "hn-phone-time" });
		this.speedBtn = button("gauge", t("Playback speed"), () => this.setSpeed(SPEEDS[(SPEEDS.indexOf(this.said.rate) + 1) % SPEEDS.length]));
		this.speedBtn.addClass("hn-phone-speed");
		this.cameraBtn = button("camera", t("Add a screenshot to your note"), this.callbacks.onScreenshot);
		this.cameraBtn.addClass("hn-phone-camera");
		const stamp = button("clock", t("Add a timestamp to your note"), this.callbacks.onTimestamp);
		stamp.addClass("hn-phone-stamp");
		stamp.createSpan({ text: t("Timestamp") });
		button("x", t("Close the video"), () => this.close()).addClass("hn-phone-close");

		// Only a class: a frame that is moved loads again.
		const typing = () => el.toggleClass("is-typing", !!activeDocument.activeElement?.closest(".cm-content"));
		for (const name of ["focusin", "focusout"] as const) note.containerEl.addEventListener(name, typing, { signal });
		typing();

		note.contentEl.before(el);
		const watcher = new ResizeObserver(() => this.fit());
		watcher.observe(tools);
		signal.addEventListener("abort", () => watcher.disconnect());
		note.containerEl.addClass("hn-has-phone-player");
		this.timer = window.setInterval(() => this.tick(), 500);
		this.offerButtons();
		this.refresh();
	}

	private address(parsed: ParsedVideoUrl): string {
		const embed = parsed.embedUrl ?? "";
		if (parsed.platform !== "youtube") return embed;
		if (this.onPage) {
			const asked = new URLSearchParams({ v: parsed.videoKey.replace("youtube:", ""), t: String(Math.floor(parsed.seconds)) });
			return `${PHONE_PLAYER_URL}#${asked.toString()}`;
		}
		return `${embed}&playsinline=1`;
	}
}
