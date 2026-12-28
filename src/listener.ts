/** Follows the video while AI Notes is on, and hands over what was said and shown in pieces. */
import type { ListenSettings } from "./account";
import type { PlayerTarget } from "./types";
import type { VideoPlayer, VideoState } from "./webview-video";

const NO_SOUND_MS = 10_000;
/** Going back a little or skipping a sentence stays in the same piece. */
const SKIP_SECONDS = 30;

export interface Picture {
	seconds: number;
	/** Full size, for the note. */
	jpeg: string;
	/** Small, for the AI. */
	small: string;
}

export interface Piece {
	target: PlayerTarget;
	start: number;
	end: number;
	ms: number;
	audio: string;
	pictures: Picture[];
}

/** Why the video isn't playing though nobody paused it: it's still loading, its site asks them to sign in, or it can't play here. */
export type Trouble = "waiting" | "sign-in" | "blocked";

/** What AI Notes is doing with the video right now. */
export interface Watching {
	now: "playing" | "paused" | "muted" | "ad" | Trouble;
	/** Until this piece is written up. Null before the first one starts. */
	secondsLeft: number | null;
	/** The pictures it picked from this piece. */
	pictures: string[];
}

interface Listening extends Omit<Piece, "audio" | "ms"> {
	key: string;
	duration: number;
	heardMs: number;
	pausedMs: number;
	nextPictureMs: number;
	look: Uint8ClampedArray | null;
}

export class Listener {
	private piece: Listening | null = null;
	private at = 0;
	private silentMs = 0;
	private key = "";
	private longest = 0;
	private toldMuted = false;
	private stopped = false;
	private handedOver = false;
	private now: Watching["now"] = "playing";
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly settings: ListenSettings,
		private readonly onPiece: (piece: Piece) => void,
		/** After "muted" it goes on by itself once the sound is back. */
		private readonly onProblem: (problem: "no-sound" | "blocked" | "muted") => void,
	) {}

	private get pieceMs(): number {
		const { pieceMs, firstPieceMs } = this.settings;
		return this.handedOver ? pieceMs : (firstPieceMs ?? pieceMs);
	}

	get watching(): Watching {
		const { piece, now } = this;
		return {
			now,
			secondsLeft: piece && (this.pieceMs - piece.heardMs) / 1000,
			pictures: piece?.pictures.map(({ small }) => small) ?? [],
		};
	}

	/** One at a time: a stop can come while the last look at the video isn't finished. */
	private then(run: () => Promise<void>): Promise<void> {
		const next = this.queue.then(run, run);
		this.queue = next.catch(() => undefined);
		return next;
	}

	tick(video: VideoPlayer, state: VideoState, target: PlayerTarget): Promise<void> {
		return this.then(() => (this.stopped ? Promise.resolve() : this.follow(video, state, target)));
	}

	/** Hand over what was heard so far, and stop. Call it while the video is still there. */
	stop(video: VideoPlayer | null): Promise<void> {
		this.stopped = true;
		return this.then(async () => {
			if (video) await this.cut(video, null);
		});
	}

	private async follow(video: VideoPlayer, state: VideoState, target: PlayerTarget): Promise<void> {
		const now = performance.now();
		const passed = Math.min(5_000, this.at ? now - this.at : 0);
		this.at = now;
		const key = target.parsed.videoKey;
		if (key !== this.key) [this.key, this.longest] = [key, 0];
		this.longest = Math.max(this.longest, state.duration);
		// An ad plays in the lesson's place, and is much shorter.
		const ad = state.ad || state.duration * 2 < this.longest;
		const playing = !state.paused && state.loaded && !ad && !state.muted;
		this.now = ad ? "ad" : state.paused ? "paused" : state.muted ? "muted" : "playing";
		if (state.muted && !state.paused && !ad && !this.toldMuted) {
			this.toldMuted = true;
			this.onProblem("muted");
		}

		const { piece, settings } = this;
		if (!piece) {
			if (playing) await this.cut(video, { state, target }, passed);
			return;
		}
		// Between two videos there is no length yet: wait and see what comes.
		if (piece.duration && !state.duration) return;
		const changed = piece.key !== key || Math.abs(state.duration - piece.duration) > 1;
		if (changed) {
			// What we heard was the ad before the lesson.
			if (piece.key === key && state.duration > piece.duration * 2) this.piece = null;
			await this.cut(video, playing ? { state, target } : null);
			return;
		}
		if (ad || state.time < piece.start - 1 || state.time > piece.end + SKIP_SECONDS) {
			await this.cut(video, playing ? { state, target } : null);
			return;
		}
		piece.end = Math.max(piece.end, state.time);
		if (!playing) {
			piece.pausedMs += passed;
			if (piece.pausedMs >= settings.pauseMs && piece.heardMs >= settings.minPieceMs) await this.cut(video, null);
			return;
		}
		piece.pausedMs = 0;
		piece.heardMs += passed;
		if (piece.heardMs >= this.pieceMs) {
			await this.cut(video, { state, target });
			return;
		}
		if (!state.audioOnly && piece.heardMs >= piece.nextPictureMs && piece.pictures.length < settings.maxPictures) {
			piece.nextPictureMs = piece.heardMs + settings.pictureEveryMs;
			await this.look(video, piece, state.time);
		}
	}

	private async cut(video: VideoPlayer, next: { state: VideoState; target: PlayerTarget } | null, passed = 0): Promise<void> {
		const { piece } = this;
		if (!piece && !next) return;
		this.piece = null;
		const recorded = await video.record(!!next);
		if (piece && recorded?.audio && recorded.ms >= this.settings.minPieceMs) {
			const { target, start, end, pictures } = piece;
			this.handedOver = true;
			this.onPiece({ target, start, end, pictures, ms: recorded.ms, audio: recorded.audio });
		}
		if (!next || !recorded) return;
		if (recorded.problem) {
			// The sound can take a moment to load.
			this.silentMs += passed;
			if (recorded.problem === "blocked" || this.silentMs >= NO_SOUND_MS) this.onProblem(recorded.problem);
			return;
		}
		this.silentMs = 0;
		const { state, target } = next;
		this.piece = {
			target,
			key: target.parsed.videoKey,
			duration: state.duration,
			start: state.time,
			end: state.time,
			pictures: [],
			heardMs: 0,
			pausedMs: 0,
			nextPictureMs: this.settings.firstPictureMs,
			look: null,
		};
	}

	/** Keep this picture unless it looks like the last one. */
	private async look(video: VideoPlayer, piece: Listening, seconds: number): Promise<void> {
		const frame = await video.frame();
		if (!frame) return;
		const image = createEl("img");
		image.src = `data:image/jpeg;base64,${frame.base64}`;
		await image.decode();
		const draw = (width: number, height: number): CanvasRenderingContext2D | null => {
			const canvas = createEl("canvas");
			canvas.width = width;
			canvas.height = height;
			const context = canvas.getContext("2d");
			context?.drawImage(image, 0, 0, width, height);
			return context;
		};
		const pixels = draw(32, 18)?.getImageData(0, 0, 32, 18).data;
		if (!pixels) return;
		const { settings } = this;
		const { look } = piece;
		if (look && pixels.reduce((sum, value, i) => sum + Math.abs(value - look[i]), 0) / pixels.length < settings.samePicture) return;
		piece.look = pixels;
		const scale = Math.min(1, settings.pictureWidth / image.naturalWidth, settings.pictureHeight / image.naturalHeight);
		const small = draw(Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale))?.canvas.toDataURL("image/jpeg", 0.8);
		if (small) piece.pictures.push({ seconds, jpeg: frame.base64, small: small.split(",")[1] });
	}
}
