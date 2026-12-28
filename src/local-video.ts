/** Plays a video file in Obsidian's own <video>, with the same controls as a web video. */
import type { CaptionTrack } from "./captions";
import type { Chapter } from "./chapters";
import { createSoundRecorder, type RecordedSound } from "./sound-recorder";
import type { PictureFormat } from "./types";
import { stepFrame, type CaptionData, type VideoFrame, type VideoPlayer, type VideoState } from "./webview-video";

/** A subtitle file that belongs to the video. */
export interface SubtitleFile extends CaptionTrack {
	read: () => Promise<string>;
}

export class LocalVideo implements VideoPlayer {
	private readonly el: HTMLVideoElement;
	private measuring = false;
	private readonly sound = createSoundRecorder();

	constructor(
		parent: HTMLElement,
		onError: () => void,
		private readonly findSubtitles: () => Promise<SubtitleFile[]>,
	) {
		this.el = parent.createEl("video", {
			cls: "hn-watch-video",
			attr: { controls: "", playsinline: "", preload: "auto" },
		});
		// Without this the browser won't let us read a frame back for a screenshot.
		this.el.crossOrigin = "anonymous";
		this.el.addEventListener("error", onError);
		// Screen recordings often don't say how long they are until the player reaches the end.
		this.el.addEventListener("loadedmetadata", () => {
			if (this.el.duration !== Infinity) return;
			this.measuring = true;
			this.el.addEventListener(
				"seeked",
				() => {
					this.measuring = false;
					this.el.currentTime = 0;
				},
				{ once: true },
			);
			this.el.currentTime = Number.MAX_SAFE_INTEGER;
		});
	}

	/** `src` is Obsidian's own address for the file. */
	open(src: string): void {
		this.el.src = src;
	}

	play(): Promise<void> {
		void this.el.play().catch(() => undefined);
		return Promise.resolve();
	}

	/** Let go of the file, so it can be moved or deleted. */
	close(): void {
		this.el.pause();
		this.el.removeAttribute("src");
		this.el.load();
	}

	state(): Promise<VideoState | null> {
		const { el } = this;
		if (el.readyState < 1 || this.measuring) return Promise.resolve(null);
		return Promise.resolve({
			time: el.currentTime,
			duration: Number.isFinite(el.duration) ? el.duration : 0,
			paused: el.paused,
			rate: el.playbackRate,
			stuck: false,
			loaded: el.readyState >= 2,
			filled: true,
			audioOnly: el.videoWidth === 0,
			shape: el.videoWidth / el.videoHeight || 0,
			muted: el.muted || !el.volume,
		});
	}

	seek(seconds: number): Promise<boolean> {
		if (this.el.readyState < 1 || this.measuring) return Promise.resolve(false);
		this.el.currentTime = Math.max(0, seconds);
		void this.play();
		return Promise.resolve(true);
	}

	skip(delta: number): Promise<void> {
		this.el.currentTime = Math.max(0, this.el.currentTime + delta);
		return Promise.resolve();
	}

	pause(): Promise<void> {
		this.el.pause();
		return Promise.resolve();
	}

	togglePlay(): Promise<void> {
		if (this.el.paused) return this.play();
		this.el.pause();
		return Promise.resolve();
	}

	setRate(rate: number): Promise<void> {
		this.el.playbackRate = rate;
		return Promise.resolve();
	}

	step(by: 1 | -1): Promise<void> {
		if (this.el.readyState >= 1 && !this.measuring) stepFrame(this.el, by);
		return Promise.resolve();
	}

	captionTracks(): Promise<CaptionTrack[]> {
		return this.findSubtitles();
	}

	async captions(id: string): Promise<CaptionData | null> {
		const file = (await this.findSubtitles()).find((item) => item.id === id);
		return file ? { text: await file.read() } : null;
	}

	/** The browser doesn't tell us about chapters inside a file. */
	chapters(): Promise<Chapter[]> {
		return Promise.resolve([]);
	}

	record(next: boolean): Promise<RecordedSound | null> {
		return this.sound.cut(next ? this.el : null);
	}

	frame(format: PictureFormat = "jpeg"): Promise<VideoFrame | null> {
		const { el } = this;
		if (!el.videoWidth) return Promise.resolve(null);
		const canvas = createEl("canvas");
		canvas.width = el.videoWidth;
		canvas.height = el.videoHeight;
		canvas.getContext("2d")?.drawImage(el, 0, 0);
		return Promise.resolve({ base64: canvas.toDataURL(`image/${format}`, 0.9).split(",")[1] });
	}
}

/** The full path of a file the learner picked, which only the desktop app can tell us. */
export function pathOfPickedFile(file: File): string | null {
	const { require: load } = window as unknown as {
		require?: (name: string) => { webUtils?: { getPathForFile(file: File): string } };
	};
	const path = load?.("electron").webUtils?.getPathForFile(file) ?? (file as File & { path?: string }).path;
	return path || null;
}

function pickFile(accept: string, onPick: (path: string) => void): void {
	const input = createEl("input", { attr: { type: "file", accept } });
	input.addEventListener("change", () => {
		const file = input.files?.[0];
		const path = file ? pathOfPickedFile(file) : null;
		if (path) onPick(path);
	});
	input.click();
}

export const pickVideoFile = (onPick: (path: string) => void): void => pickFile("video/*,audio/*,.mkv", onPick);

export const SUBTITLE_EXTENSIONS = ["vtt", "srt", "ass", "ssa"];
export const pickSubtitleFile = (onPick: (path: string) => void): void =>
	pickFile(SUBTITLE_EXTENSIONS.map((ext) => `.${ext}`).join(","), onPick);
