export interface RecordedSound {
	/** A complete WebM file, as base64. */
	audio: string | null;
	/** How much was recorded, without pauses. */
	ms: number;
	/** Why the next piece couldn't start. */
	problem: "no-sound" | "blocked" | null;
}

export interface SoundRecorder {
	/** End the piece being recorded, if any. With a video, start the next one first, so no word is lost. */
	cut(video: HTMLMediaElement | null): Promise<RecordedSound>;
}

/**
 * Records what a video plays, however low its volume, without changing what the learner hears.
 * This function's text also runs inside a site's page, so it can't use anything from outside itself.
 */
export function createSoundRecorder(): SoundRecorder {
	type Capturable = HTMLMediaElement & { captureStream(): MediaStream };
	let current: { end: () => Promise<{ sound: Blob; ms: number }> } | null = null;

	/** Chrome lets go of a video's sound for everyone when one capture of it stops, so all pieces share this one. */
	let source: { video: HTMLMediaElement; tracks: MediaStreamTrack[] } | null = null;

	const letGo = (): void => {
		source?.tracks.forEach((track) => track.stop());
		source = null;
	};

	const listenTo = (video: HTMLMediaElement): MediaStreamTrack[] => {
		if (source?.video === video && source.tracks.some((track) => track.readyState === "live")) return source.tracks;
		letGo();
		const stream = (video as Capturable).captureStream();
		stream.getVideoTracks().forEach((track) => track.stop());
		const own = (source = { video, tracks: stream.getAudioTracks() });
		// The next lesson can play in the same <video>, and this capture stays silent for it.
		video.addEventListener("emptied", () => source === own && letGo(), { once: true });
		return own.tracks;
	};

	const start = (video: HTMLMediaElement): typeof current => {
		const tracks = listenTo(video);
		if (!tracks.length) return null;
		const recorder = new MediaRecorder(new MediaStream(tracks), { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 16000 });
		const parts: Blob[] = [];
		let ms = 0;
		let since = 0;
		const play = (): void => {
			// Nothing comes out of a muted video, not even here.
			if (since || recorder.state === "inactive" || video.paused || video.muted || !video.volume) return;
			since = performance.now();
			if (recorder.state === "paused") recorder.resume();
		};
		const hold = (): void => {
			if (!since) return;
			ms += performance.now() - since;
			since = 0;
			if (recorder.state === "recording") recorder.pause();
		};
		const stopped = new Promise<void>((resolve) => {
			recorder.onstop = () => resolve();
		});
		recorder.ondataavailable = (event) => parts.push(event.data);
		recorder.start();
		recorder.pause();
		play();
		const holds = ["pause", "waiting", "emptied"];
		const change = (): void => (video.muted || !video.volume ? hold() : play());
		video.addEventListener("playing", play);
		video.addEventListener("volumechange", change);
		holds.forEach((name) => video.addEventListener(name, hold));
		return {
			end: async () => {
				hold();
				video.removeEventListener("playing", play);
				video.removeEventListener("volumechange", change);
				holds.forEach((name) => video.removeEventListener(name, hold));
				if (recorder.state !== "inactive") recorder.stop();
				await Promise.race([stopped, new Promise((resolve) => window.setTimeout(resolve, 3000))]);
				return { sound: new Blob(parts, { type: "audio/webm" }), ms };
			},
		};
	};

	const toBase64 = async (sound: Blob): Promise<string> => {
		const bytes = new Uint8Array(await sound.arrayBuffer());
		let text = "";
		for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
		return btoa(text);
	};

	return {
		cut: async (video) => {
			const last = current;
			let problem: "no-sound" | "blocked" | null = null;
			current = null;
			if (video) {
				try {
					current = start(video);
					if (!current) problem = "no-sound";
				} catch {
					problem = "blocked";
				}
			}
			const done = last ? await last.end() : null;
			if (!current) letGo();
			return { audio: done && done.sound.size ? await toBase64(done.sound) : null, ms: done ? Math.round(done.ms) : 0, problem };
		},
	};
}
