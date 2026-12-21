/** Plays a video file in Obsidian's own <video>, with the same controls as a web video. */
import type { VideoFrame, VideoPlayer, VideoState } from "./webview-video";

export class LocalVideo implements VideoPlayer {
	private readonly el: HTMLVideoElement;
	private measuring = false;

	constructor(parent: HTMLElement, onError: () => void) {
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

	private play(): void {
		void this.el.play().catch(() => undefined);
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
			filled: true,
		});
	}

	seek(seconds: number): Promise<boolean> {
		if (this.el.readyState < 1 || this.measuring) return Promise.resolve(false);
		this.el.currentTime = Math.max(0, seconds);
		this.play();
		return Promise.resolve(true);
	}

	skip(delta: number): Promise<void> {
		this.el.currentTime = Math.max(0, this.el.currentTime + delta);
		return Promise.resolve();
	}

	togglePlay(): Promise<void> {
		if (this.el.paused) this.play();
		else this.el.pause();
		return Promise.resolve();
	}

	setRate(rate: number): Promise<void> {
		this.el.playbackRate = rate;
		return Promise.resolve();
	}

	frame(): Promise<VideoFrame | null> {
		const { el } = this;
		if (!el.videoWidth) return Promise.resolve(null);
		const canvas = createEl("canvas");
		canvas.width = el.videoWidth;
		canvas.height = el.videoHeight;
		canvas.getContext("2d")?.drawImage(el, 0, 0);
		return Promise.resolve({ base64: canvas.toDataURL("image/jpeg", 0.9).split(",")[1] });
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

export function pickVideoFile(onPick: (path: string) => void): void {
	const input = createEl("input", { attr: { type: "file", accept: "video/*,.mkv" } });
	input.addEventListener("change", () => {
		const file = input.files?.[0];
		const path = file ? pathOfPickedFile(file) : null;
		if (path) onPick(path);
	});
	input.click();
}
