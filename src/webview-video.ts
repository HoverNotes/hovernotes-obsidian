/**
 * Drives a <video> inside an Electron <webview> (desktop only). Unlike an
 * iframe, a webview lets the plugin load any site, keep the learner signed in,
 * control playback from the note, and read full-resolution frames.
 */
import type { ParsedVideoUrl } from "./types";

export interface WebviewElement extends HTMLElement {
	src: string;
	loadURL(url: string, options?: { httpReferrer?: string }): Promise<void>;
	executeJavaScript<T>(code: string, userGesture?: boolean): Promise<T>;
}

export interface VideoState {
	time: number;
	duration: number;
	paused: boolean;
	rate: number;
	/** Data has arrived but nothing decodes: usually copy protection, which Obsidian has no key for. */
	stuck: boolean;
	/** This video already fills the pane (a page can swap an ad for the lesson). */
	filled: boolean;
}

export interface VideoFrame {
	base64: string;
}

/** What the watch pane needs from a player, whether the video is on a site or on disk. */
export interface VideoPlayer {
	state(): Promise<VideoState | null>;
	seek(seconds: number): Promise<boolean>;
	skip(delta: number): Promise<void>;
	togglePlay(): Promise<void>;
	setRate(rate: number): Promise<void>;
	frame(): Promise<VideoFrame | null>;
}

/** Keeps sign-ins between sessions, separate from Obsidian's own storage. */
const PARTITION = "persist:hovernotes-video";
/** YouTube refuses to play embeds (error 153) when no referrer is sent. */
const EMBED_REFERRER = "https://hovernotes.io/";

/** Defines window.__hn once per page: the largest visible video and how to fill the pane with it. */
const PAGE_HELPERS = `
if (!window.__hn) {
	const hn = (window.__hn = {});
	const rank = (v) => (v.paused || v.ended ? 0 : 1e9) + v.clientWidth * v.clientHeight;
	hn.video = () => [...document.querySelectorAll("video")]
		.filter((v) => v.readyState > 0 || v.currentSrc)
		.sort((a, b) => rank(b) - rank(a))[0] || null;
	const style = document.createElement("style");
	style.textContent =
		".hn-fill-parent{transform:none!important;filter:none!important;contain:none!important;" +
		"perspective:none!important;will-change:auto!important;clip-path:none!important;" +
		"overflow:visible!important;z-index:2147483646!important}" +
		".hn-fill-video{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;" +
		"max-width:none!important;max-height:none!important;margin:0!important;object-fit:contain!important;" +
		"background:#000!important;z-index:2147483647!important;transform:none!important}" +
		"html.hn-filled,html.hn-filled body{overflow:hidden!important}";
	document.documentElement.appendChild(style);
	hn.fill = (on) => {
		document.querySelectorAll(".hn-fill-video").forEach((v) => {
			v.classList.remove("hn-fill-video");
			v.controls = v.dataset.hnControls === "1";
		});
		document.querySelectorAll(".hn-fill-parent").forEach((el) => el.classList.remove("hn-fill-parent"));
		document.documentElement.classList.toggle("hn-filled", on);
		const v = on ? hn.video() : null;
		if (!v) return;
		v.dataset.hnControls = v.controls ? "1" : "0";
		v.classList.add("hn-fill-video");
		v.controls = true;
		for (let el = v.parentElement; el && el !== document.body; el = el.parentElement) el.classList.add("hn-fill-parent");
	};
}`;

export class WebviewVideo implements VideoPlayer {
	readonly el: WebviewElement;
	private ready = false;

	constructor(parent: HTMLElement) {
		// Obsidian's createEl typings do not know Electron's <webview> tag.
		this.el = parent.createEl("webview" as "div", {
			cls: "hn-watch-webview",
			attr: { partition: PARTITION, src: "about:blank" },
		}) as unknown as WebviewElement;
		this.el.addEventListener("dom-ready", () => {
			this.ready = true;
		});
	}

	/** `page` is the site an embedded player came from, sent as its referrer. */
	async load(parsed: ParsedVideoUrl, page?: string): Promise<void> {
		if (!this.ready) {
			await new Promise<void>((resolve) =>
				this.el.addEventListener("dom-ready", () => resolve(), { once: true }),
			);
		}
		try {
			await this.el.loadURL(
				parsed.embedUrl ?? parsed.originalUrl,
				parsed.embedUrl ? { httpReferrer: page ?? EMBED_REFERRER } : undefined,
			);
		} catch {
			// loadURL also rejects on redirects (ERR_ABORTED) while the page still loads.
		}
	}

	private async run<T>(body: string, userGesture = false): Promise<T | null> {
		if (!this.ready || !this.el.isConnected) return null;
		try {
			return await this.el.executeJavaScript<T>(
				`(() => { ${PAGE_HELPERS}; const v = window.__hn.video(); ${body} })()`,
				userGesture,
			);
		} catch {
			return null;
		}
	}

	state(): Promise<VideoState | null> {
		return this.run<VideoState>(
			`return v ? { time: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : 0,
				paused: v.paused, rate: v.playbackRate, stuck: v.buffered.length > 0 && v.readyState < 2,
				filled: v.classList.contains("hn-fill-video") } : null;`,
		);
	}

	/** Sites such as Khan Academy show a YouTube or Vimeo player in a frame we can't reach from the page. */
	embeddedPlayer(): Promise<string | null> {
		return this.run<string | null>(
			`const f = [...document.querySelectorAll("iframe")].find((el) => el.clientWidth > 250 &&
				/^https:\\/\\/(www\\.youtube(-nocookie)?\\.com\\/embed\\/|player\\.vimeo\\.com\\/video\\/)/.test(el.src));
			return f ? f.src : null;`,
		);
	}

	async seek(seconds: number): Promise<boolean> {
		const done = await this.run<boolean>(
			`if (!v) return false; v.currentTime = ${Math.max(0, seconds)}; v.play().catch(() => {}); return true;`,
			true,
		);
		return done === true;
	}

	async skip(delta: number): Promise<void> {
		await this.run(`if (v) v.currentTime = Math.max(0, v.currentTime + ${delta});`, true);
	}

	async togglePlay(): Promise<void> {
		await this.run(`if (v) { if (v.paused) v.play().catch(() => {}); else v.pause(); }`, true);
	}

	async setRate(rate: number): Promise<void> {
		await this.run(`if (v) v.playbackRate = ${rate};`);
	}

	/** Fill the pane with just the video, or show the whole page (to sign in or pick a lesson). */
	async fill(on: boolean): Promise<void> {
		await this.run(`window.__hn.fill(${on});`);
	}

	/** The current frame at the video's own resolution, without player controls on top. */
	frame(): Promise<VideoFrame | null> {
		return this.run<VideoFrame>(
			`if (!v || !v.videoWidth) return null;
			const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
			c.getContext("2d").drawImage(v, 0, 0);
			return { base64: c.toDataURL("image/jpeg", 0.9).split(",")[1] };`,
		);
	}
}
