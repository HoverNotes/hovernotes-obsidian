/** Follows the video while AI Notes is on, and hands over what was said and shown in pieces of about 45 seconds. */
import type { PlayerTarget } from "./player-view";
import type { VideoPlayer, VideoState } from "./webview-video";

const PIECE_MS = 45_000;
/** Less than this isn't worth a page of notes. */
const MIN_PIECE_MS = 8_000;
/** Pausing this long means they want to read: write up what they heard. */
const PAUSE_MS = 4_000;
const FIRST_PICTURE_MS = 1_500;
const PICTURE_EVERY_MS = 6_000;
const MAX_PICTURES = 8;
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
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly onPiece: (piece: Piece) => void,
		/** After "muted" it goes on by itself once the sound is back. */
		private readonly onProblem: (problem: "no-sound" | "blocked" | "muted") => void,
	) {}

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
		if (state.muted && !state.paused && !ad && !this.toldMuted) {
			this.toldMuted = true;
			this.onProblem("muted");
		}

		const { piece } = this;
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
			if (piece.pausedMs >= PAUSE_MS && piece.heardMs >= MIN_PIECE_MS) await this.cut(video, null);
			return;
		}
		piece.pausedMs = 0;
		piece.heardMs += passed;
		if (piece.heardMs >= PIECE_MS) {
			await this.cut(video, { state, target });
			return;
		}
		if (!state.audioOnly && piece.heardMs >= piece.nextPictureMs && piece.pictures.length < MAX_PICTURES) {
			piece.nextPictureMs = piece.heardMs + PICTURE_EVERY_MS;
			await this.look(video, piece, state.time);
		}
	}

	private async cut(video: VideoPlayer, next: { state: VideoState; target: PlayerTarget } | null, passed = 0): Promise<void> {
		const { piece } = this;
		if (!piece && !next) return;
		this.piece = null;
		const recorded = await video.record(!!next);
		if (piece && recorded?.audio && recorded.ms >= MIN_PIECE_MS) {
			const { target, start, end, pictures } = piece;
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
			nextPictureMs: FIRST_PICTURE_MS,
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
		const { look } = piece;
		if (look && pixels.reduce((sum, value, i) => sum + Math.abs(value - look[i]), 0) / pixels.length < 0.6) return;
		piece.look = pixels;
		const scale = Math.min(1, 512 / image.naturalWidth, 288 / image.naturalHeight);
		const small = draw(Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale))?.canvas.toDataURL("image/jpeg", 0.8);
		if (small) piece.pictures.push({ seconds, jpeg: frame.base64, small: small.split(",")[1] });
	}
}
