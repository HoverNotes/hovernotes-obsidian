/**
 * Drives a <video> inside an Electron <webview> (desktop only). Unlike an
 * iframe, a webview lets the plugin load any site, keep the learner signed in,
 * control playback from the note, and read full-resolution frames.
 */
import type { CaptionTrack, Cue } from "./captions";
import { chaptersFromDescription, tidyChapters, type Chapter } from "./chapters";
import { createSoundRecorder, type RecordedSound } from "./sound-recorder";
import type { ParsedVideoUrl, PictureFormat } from "./types";

export interface WebviewElement extends HTMLElement {
	src: string;
	getWebContentsId(): number;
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
	/** There is a picture (or sound), not only a length. */
	loaded: boolean;
	/** This video already fills the pane (a page can swap an ad for the lesson). */
	filled: boolean;
	/** A recording or a podcast: there is no picture. */
	audioOnly: boolean;
	/** Width divided by height, or 0 while there is no picture. */
	shape: number;
	/** Turned all the way down: nothing can be recorded. */
	muted: boolean;
	/** The site stopped the video to show its sign-in window. */
	signIn?: boolean;
	/** The site says an ad is playing. */
	ad?: boolean;
	/** The site's page, which can move on to the next lesson by itself. */
	page?: { url: string; title: string; author?: string };
}

export interface VideoFrame {
	base64: string;
}

/** A caption file's contents, cues the player already read, or files to fetch from outside the page. */
export interface CaptionData {
	text?: string;
	cues?: Cue[];
	urls?: string[];
}

/** What the watch pane needs from a player, whether the video is on a site or on disk. */
export interface VideoPlayer {
	state(): Promise<VideoState | null>;
	seek(seconds: number): Promise<boolean>;
	skip(delta: number): Promise<void>;
	pause(): Promise<void>;
	play(): Promise<void>;
	togglePlay(): Promise<void>;
	setRate(rate: number): Promise<void>;
	/** Pause, then show the next picture (1) or the one before (-1). */
	step(by: 1 | -1): Promise<void>;
	frame(format?: PictureFormat): Promise<VideoFrame | null>;
	captionTracks(): Promise<CaptionTrack[]>;
	captions(id: string): Promise<CaptionData | null>;
	/** The parts of the video, where the site says what they are. `duration` leaves out an ad's. */
	chapters(duration: number): Promise<Chapter[]>;
	/** Record the sound: hand over the piece so far, and start the next one or stop. */
	record(next: boolean): Promise<RecordedSound | null>;
}

/**
 * Pause and move one picture. The step is just over 1/24 of a second, so it shows another picture at 24 frames a
 * second and up. Its text also runs inside a site's page, so it can't use anything from outside itself.
 */
export function stepFrame(v: HTMLMediaElement, by: 1 | -1): void {
	v.pause();
	// The last picture counts as the end, and playing on from there starts the video over.
	const last = Number.isFinite(v.duration) ? v.duration - 0.05 : v.currentTime;
	const to = v.currentTime + by * 0.042;
	v.currentTime = by > 0 ? Math.max(v.currentTime, Math.min(to, last)) : Math.max(0, to);
}

/** Keeps sign-ins between sessions, separate from Obsidian's own storage. */
const PARTITION = "persist:hovernotes-video";
/** YouTube refuses to play embeds (error 153) when no referrer is sent. */
const EMBED_REFERRER = "https://hovernotes.io/";

const LOOK_EVERY_MS = 1500;
/** Google Drive loads nothing until its own play button is pressed, and stops a video that starts any other way. */
const PRESS_PLAY = `if (location.hostname !== "drive.google.com") return false;
	const f = [...document.querySelectorAll("iframe")].find((el) => el.clientWidth > 250 && el.src.includes("/embed/"));
	if (!f) return false;
	const b = f.getBoundingClientRect();
	const button = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest("button, [role=button]");
	button?.click();
	return !!button;`;
const FRAME_ANSWERS_MS = 1500;

/** A page, or a frame in it. */
interface Runs {
	executeJavaScript<T>(code: string, userGesture?: boolean): Promise<T>;
}

interface Frame extends Runs {
	url: string;
	parent: Frame | null;
	framesInSubtree: Frame[];
}

/** The page in a webview with the frames of other sites in it, which the webview itself can't reach. */
function mainFrameOf(el: WebviewElement): Frame | null {
	try {
		const load = (window as unknown as { require?: (id: string) => { remote?: { webContents: { fromId(id: number): { mainFrame: Frame } | undefined } } } }).require;
		return load?.("electron").remote?.webContents.fromId(el.getWebContentsId())?.mainFrame ?? null;
	} catch {
		return null;
	}
}

/** Defines window.__hn once per page: the largest visible video and how to fill the pane with it. */
const PAGE_HELPERS = `
if (!window.__hn) {
	const hn = (window.__hn = {});
	const rank = (v) => (v.paused || v.ended ? 0 : 1e9) + v.clientWidth * v.clientHeight;
	const best = (all) => all.filter((v) => v.readyState > 0 || v.currentSrc).sort((a, b) => rank(b) - rank(a))[0] || null;
	// Some players keep their video inside a web component, where the page's own search doesn't reach.
	let inside = null;
	const lookInside = (root, tag) => [...root.querySelectorAll("*")].flatMap((el) =>
		el.shadowRoot ? [...el.shadowRoot.querySelectorAll(tag), ...lookInside(el.shadowRoot, tag)] : []);
	hn.video = () => {
		const found = best([...document.querySelectorAll("video")]);
		if (found) return found;
		if (!inside?.isConnected) inside = best(lookInside(document, "video"));
		return inside || best([...document.querySelectorAll("audio")]);
	};
	hn.sound = (${createSoundRecorder.toString()})();
	// A site can change lesson without loading a new page: leave out the files of the one before.
	let path = location.pathname, since = 0, old = new Set();
	hn.read = new Set();
	hn.page = () => {
		if (location.pathname !== path) { path = location.pathname; since = performance.now() - 1000; old = new Set(hn.read); }
		// YouTube's own player knows the channel too.
		const own = document.querySelector("#movie_player")?.getVideoData?.();
		return { url: location.href, title: own?.title || document.title, author: own?.author };
	};
	// A window over most of the page with a password in it. Its size can change when the video stops filling the page, so it counts until it's gone.
	let password = null;
	const isShown = (el) => el.isConnected && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
	hn.signIn = () => {
		if (password && isShown(password)) return true;
		password = [...document.querySelectorAll('input[type="password"]')].filter(isShown).find((el) => {
			for (let box = el.parentElement; box; box = box.parentElement) {
				if (getComputedStyle(box).position === "fixed") return box.clientWidth * box.clientHeight > (innerWidth * innerHeight) / 3;
			}
			return false;
		}) || null;
		return !!password;
	};
	hn.files = (pattern) => performance.getEntriesByType("resource").filter((e) => e.startTime >= since && !old.has(e.name))
		.map((e) => e.name).filter((name) => pattern.test(name) && !/thumb|sprite|storyboard/i.test(name));
	performance.setResourceTimingBufferSize(5000);
	hn.wait = async (check, ms) => {
		for (const end = Date.now() + ms; Date.now() < end; ) {
			const value = await check();
			if (value) return value;
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
		return null;
	};
	const style = document.createElement("style");
	style.textContent =
		// The ids that match nothing outrank a site's own #player rules, such as TED's during an ad.
		".hn-fill-parent:not(#hn#hn){transform:none!important;filter:none!important;contain:none!important;" +
		"perspective:none!important;will-change:auto!important;clip-path:none!important;" +
		"container-type:normal!important;translate:none!important;scale:none!important;rotate:none!important;backdrop-filter:none!important;" +
		"overflow:visible!important;z-index:2147483646!important}" +
		".hn-fill-video:not(#hn#hn){position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;" +
		"max-width:none!important;max-height:none!important;margin:0!important;border:0!important;padding:0!important;object-fit:contain!important;" +
		"background:#000!important;z-index:2147483647!important;transform:none!important;" +
		"visibility:visible!important;opacity:1!important}" +
		"html.hn-filled,html.hn-filled body{overflow:hidden!important}";
	document.documentElement.appendChild(style);
	const parentOf = (el) => el.assignedSlot || el.parentElement || el.getRootNode().host;
	let filled = null, around = [];
	const clear = () => {
		if (filled) {
			filled.classList.remove("hn-fill-video");
			if (filled.tagName !== "IFRAME") filled.controls = filled.dataset.hnControls === "1";
		}
		around.forEach((el) => el.classList.remove("hn-fill-parent"));
		filled = null;
		around = [];
		document.documentElement.classList.remove("hn-filled");
	};
	const show = (v) => {
		clear();
		document.documentElement.classList.add("hn-filled");
		v.classList.add("hn-fill-video");
		if (v.tagName !== "IFRAME") {
			v.dataset.hnControls = v.controls ? "1" : "0";
			v.controls = true;
		}
		filled = v;
		for (let el = parentOf(v); el && el !== document.body; el = parentOf(el)) {
			el.classList.add("hn-fill-parent");
			around.push(el);
		}
		// The page's styles don't reach into a web component.
		for (const root of new Set([v, ...around].map((el) => el.getRootNode()))) {
			if (root !== document && !root.querySelector("style[data-hn]")) {
				const copy = style.cloneNode(true);
				copy.dataset.hn = "";
				root.appendChild(copy);
			}
		}
	};
	hn.fill = (on) => {
		const v = on ? hn.video() : null;
		if (v) show(v);
		else clear();
	};
	// The frame with the video says which one it is, because its address can change.
	hn.fillFrame = (word) => {
		const hear = (e) => {
			if (e.data !== word) return;
			removeEventListener("message", hear);
			const frame = [...document.querySelectorAll("iframe"), ...lookInside(document, "iframe")].find((el) => el.contentWindow === e.source);
			if (frame) show(frame);
		};
		addEventListener("message", hear);
	};
}`;

export class WebviewVideo implements VideoPlayer {
	readonly el: WebviewElement;
	private ready = false;
	/** Questions to the page that have no answer yet. */
	private readonly asked = new Set<() => void>();
	/** The frame in the page that has the video, when the page itself doesn't. */
	private inFrame: Frame | null = null;
	private lookAgainAt = 0;
	private pressed = false;

	/** `onLost`: Obsidian moved the pane to another place in the window, which empties a webview. */
	constructor(parent: HTMLElement, onLost: () => void) {
		// Obsidian's createEl typings do not know Electron's <webview> tag.
		this.el = parent.createEl("webview" as "div", {
			cls: "hn-watch-webview",
			attr: { partition: PARTITION, src: "about:blank" },
		}) as unknown as WebviewElement;
		this.el.addEventListener("dom-ready", () => {
			this.ready = true;
		});
		let attached = false;
		this.el.addEventListener("did-attach", () => {
			if (attached) {
				this.close();
				onLost();
			}
			attached = true;
		});
	}

	/** The page is gone, and Electron never answers what it was still asked. Whoever waits for that goes on without it. */
	close(): void {
		this.ready = false;
		this.inFrame = null;
		for (const giveUp of this.asked) giveUp();
		this.asked.clear();
	}

	/** `page` is the site an embedded player came from, sent as its referrer. */
	async load(parsed: ParsedVideoUrl, page?: string): Promise<void> {
		if (!this.ready) {
			await new Promise<void>((resolve) =>
				this.el.addEventListener("dom-ready", () => resolve(), { once: true }),
			);
		}
		this.inFrame = null;
		this.pressed = false;
		try {
			await this.el.loadURL(
				parsed.embedUrl ?? parsed.originalUrl,
				parsed.embedUrl ? { httpReferrer: page ?? EMBED_REFERRER } : undefined,
			);
		} catch {
			// loadURL also rejects on redirects (ERR_ABORTED) while the page still loads.
		}
	}

	private async run<T>(body: string, userGesture = false, where: Runs = this.inFrame ?? this.el, patience = 0): Promise<T | null> {
		if (!this.ready || !this.el.isConnected) return null;
		let giveUp = () => {};
		const gone = new Promise<null>((resolve) => (giveUp = () => resolve(null)));
		this.asked.add(giveUp);
		const timer = patience ? window.setTimeout(giveUp, patience) : 0;
		try {
			const answer = where.executeJavaScript<T>(
				`(() => { ${PAGE_HELPERS}; const v = window.__hn.video(); ${body} })()`,
				userGesture,
			);
			return await Promise.race([answer, gone]);
		} catch {
			return null;
		} finally {
			window.clearTimeout(timer);
			this.asked.delete(giveUp);
		}
	}

	async state(): Promise<VideoState | null> {
		const { inFrame: frame } = this;
		const state = await this.run<VideoState>(
			`return v ? { time: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : 0,
				paused: v.paused, rate: v.playbackRate, stuck: v.buffered.length > 0 && v.readyState < 2, loaded: v.readyState >= 2,
				filled: v.classList.contains("hn-fill-video"), audioOnly: v.tagName === "AUDIO", shape: v.videoWidth / v.videoHeight || 0, muted: v.muted || !v.volume, ad: !!document.querySelector(".html5-video-player.ad-showing"),
				signIn: v.paused && window.__hn.signIn(), page: window.__hn.page() } : null;`,
			false,
			frame ?? this.el,
			frame ? FRAME_ANSWERS_MS : 0,
		);
		if (!frame) return state;
		if (state) return { ...state, page: (await this.run<VideoState["page"]>("return window.__hn.page();", false, this.el)) ?? undefined };
		// The frame is gone, or has another page now.
		if (this.inFrame === frame) this.inFrame = null;
		return null;
	}

	/** Sites such as Khan Academy show a YouTube or Vimeo player in a frame. It opens on its own, with the site as its referrer. */
	embeddedPlayer(): Promise<string | null> {
		return this.run<string | null>(
			`const f = [...document.querySelectorAll("iframe")].find((el) => el.clientWidth > 250 &&
				/^https:\\/\\/(www\\.youtube(-nocookie)?\\.com\\/embed\\/|player\\.vimeo\\.com\\/video\\/)/.test(el.src));
			return f ? f.src : null;`,
		);
	}

	/** Other sites, such as Google Drive, show their video in a frame of another site. Use the largest one from then on. */
	async lookInFrames(): Promise<void> {
		if (this.inFrame || !this.ready || Date.now() < this.lookAgainAt) return;
		this.lookAgainAt = Date.now() + LOOK_EVERY_MS;
		const main = mainFrameOf(this.el);
		if (!main) return;
		const frames = main.framesInSubtree.filter((frame) => /^https?:/.test(frame.url)).slice(1);
		const sizes = await Promise.all(
			frames.map((frame) =>
				this.run<number>("return v && v.readyState > 0 && v.clientWidth > 250 ? v.clientWidth * v.clientHeight : 0;", false, frame, FRAME_ANSWERS_MS),
			),
		);
		const largest = Math.max(0, ...sizes.map((size) => size ?? 0));
		if (largest > 0 && !this.inFrame) this.inFrame = frames[sizes.indexOf(largest)];
		else if (!this.pressed) this.pressed = (await this.run<boolean>(PRESS_PLAY, true, this.el)) === true;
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

	async pause(): Promise<void> {
		await this.run("if (v) v.pause();");
	}

	async play(): Promise<void> {
		await this.run("if (v?.paused) v.play().catch(() => {});", true);
	}

	async togglePlay(): Promise<void> {
		await this.run(`if (v) { if (v.paused) v.play().catch(() => {}); else v.pause(); }`, true);
	}

	async setRate(rate: number): Promise<void> {
		await this.run(`if (v) v.playbackRate = ${rate};`);
	}

	async step(by: 1 | -1): Promise<void> {
		await this.run(`if (v) (${stepFrame.toString()})(v, ${by});`);
	}

	/** Fill the pane with just the video, or show the whole page (to sign in or pick a lesson). */
	async fill(on: boolean): Promise<void> {
		await this.run(`window.__hn.fill(${on});`);
		for (let frame = this.inFrame; frame?.parent; frame = frame.parent) {
			const { parent } = frame;
			if (!on) {
				await this.run("window.__hn.fill(false);", false, parent);
				continue;
			}
			const word = `hn-fill-${Math.random()}`;
			await this.run(`window.__hn.fillFrame("${word}");`, false, parent);
			await this.run(`parent.postMessage("${word}", "*");`, false, frame);
		}
	}

	/** The captions this page offers: from YouTube's or Vimeo's player, or any video with subtitle tracks. */
	async captionTracks(): Promise<CaptionTrack[]> {
		const tracks = await this.run<CaptionTrack[]>(
			`const player = document.getElementById("movie_player");
			const captions = player?.getPlayerResponse?.()?.captions?.playerCaptionsTracklistRenderer;
			const list = captions?.captionTracks;
			// A dubbed video has an automatic track for every language it was dubbed in. This is the one playing: "en-US.4".
			const heard = (player?.getAudioTrack?.()?.id || captions?.audioTracks?.[captions.defaultAudioTrackIndex ?? 0]?.audioTrackId || "").split(/[-.]/)[0];
			if (list) return list.map((t, i) => ({ id: "youtube:" + i, lang: t.languageCode, auto: t.kind === "asr",
				spoken: !!heard && t.languageCode.split("-")[0] === heard,
				label: t.name?.simpleText || t.name?.runs?.map((r) => r.text).join("") || t.languageCode }));
			const vimeo = window.playerConfig?.request?.text_tracks;
			if (vimeo?.length) return vimeo.map((t, i) => ({ id: "vimeo:" + i, lang: t.lang, label: t.label,
				auto: /auto/i.test(t.provenance || "") }));
			const tracks = v ? [...v.textTracks].map((t, i) => ({ t, i })).filter(({ t }) => /subtitles|captions/.test(t.kind))
				.map(({ t, i }) => ({ id: "track:" + i, lang: t.language, label: t.label || t.language || "Captions" })) : [];
			if (tracks.length) return tracks;
			return window.__hn.files(/\\.vtt([?#]|$)/i).length ? [{ id: "file:0", lang: "", label: "Captions" }] : [];`,
		);
		return tracks ?? [];
	}

	captions(id: string): Promise<CaptionData | null> {
		const [kind, index] = id.split(":");
		return this.run<CaptionData | null>(
			`const hn = window.__hn, i = ${Number(index)};
			const get = async (url) => { const r = await fetch(url); return r.ok ? r.text() : ""; };
			const vttFiles = async (skip) => {
				const urls = [...new Set(hn.files(/\\.vtt([?#]|$)/i))].filter((u) => !skip.includes(u));
				if (!urls.length) return null;
				urls.forEach((u) => hn.read.add(u));
				// A site can keep its preview pictures in the same kind of file.
				try {
					const texts = (await Promise.all(urls.map(get))).filter((text) => !/#xywh=/.test(text));
					return texts.length ? { text: texts.join("\\n\\n") } : null;
				} catch { return { urls }; }
			};
			return ({
				youtube: async () => {
					const player = document.getElementById("movie_player");
					const track = player.getPlayerResponse().captions.playerCaptionsTracklistRenderer.captionTracks[i];
					const url = new URL(track.baseUrl, location.origin);
					url.host = location.host;
					url.searchParams.set("fmt", "json3");
					const text = await get(url);
					if (text) return { text };
					// Some videos only answer their own player: turn captions on for a moment and use its request.
					const isTrack = (name) => { const q = new URL(name).searchParams;
						return q.get("lang") === track.languageCode && (q.get("kind") || "") === (track.kind || "") && q.get("v") === url.searchParams.get("v"); };
					const seen = () => hn.files(/\\/api\\/timedtext/).filter(isTrack).pop();
					const before = player.getOption?.("captions", "track") || {};
					player.loadModule?.("captions");
					const own = await hn.wait(() => { if (!seen()) player.setOption?.("captions", "track",
						{ languageCode: track.languageCode, kind: track.kind }); return seen(); }, 6000);
					player.setOption?.("captions", "track", before.languageCode ? before : {});
					if (!own) return null;
					const again = new URL(own);
					again.searchParams.set("fmt", "json3");
					return { text: await get(again) };
				},
				vimeo: async () => {
					const url = new URL(window.playerConfig.request.text_tracks[i].url, location.origin).href;
					try { return { text: await get(url) }; } catch { return { urls: [url] }; }
				},
				track: async () => {
					const track = v?.textTracks[i];
					if (!track) return null;
					const had = hn.files(/\\.vtt([?#]|$)/i);
					const read = () => track.cues?.length ? [...track.cues].map((c) => ({ start: c.startTime, end: c.endTime, text: c.text || "" })) : null;
					if (track.mode === "disabled") track.mode = "hidden";
					const cues = await hn.wait(read, 3000);
					if (cues) return { cues };
					// The site's own player loads the file instead: use the one it just asked for.
					return (await vttFiles(had)) || vttFiles([]);
				},
				file: () => vttFiles([]),
			})[${JSON.stringify(kind)}]();`,
		);
	}

	async chapters(duration: number): Promise<Chapter[]> {
		const found = await this.run<{ description: string; marks: Chapter[] | null }>(
			`const details = document.getElementById("movie_player")?.getPlayerResponse?.()?.videoDetails;
			const track = v && [...v.textTracks].find((t) => t.kind === "chapters");
			if (track && track.mode === "disabled") track.mode = "hidden";
			const read = () => track.cues?.length ? [...track.cues].map((c) => ({ start: c.startTime, title: c.text || "" })) : null;
			return (async () => ({ description: String(details?.shortDescription || ""), marks: track ? await window.__hn.wait(read, 3000) : null }))();`,
		);
		return found?.marks ? tidyChapters(found.marks, duration) : chaptersFromDescription(found?.description ?? "", duration);
	}

	record(next: boolean): Promise<RecordedSound | null> {
		return this.run<RecordedSound>(`return window.__hn.sound.cut(${next ? "v" : "null"});`);
	}

	/** The current frame at the video's own resolution, without player controls on top. */
	frame(format: PictureFormat = "jpeg"): Promise<VideoFrame | null> {
		return this.run<VideoFrame>(
			`if (!v || !v.videoWidth) return null;
			const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
			c.getContext("2d").drawImage(v, 0, 0);
			return { base64: c.toDataURL("image/${format}", 0.9).split(",")[1] };`,
		);
	}
}
