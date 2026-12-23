import { requestUrl } from "obsidian";
import type { ParsedVideoUrl } from "./types";

export interface VideoTitle {
	title: string;
	/** The channel. */
	author?: string;
}

const GIVE_UP_MS = 5000;

/** Where to ask what a video is called: the site it's on, and only for a YouTube or Vimeo video. */
function addressFor({ platform, videoKey, originalUrl }: ParsedVideoUrl): string | null {
	const id = /^youtube:([\w-]{11})$/.exec(videoKey)?.[1];
	if (id) return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
	// An unlisted video needs its whole link.
	if (platform === "vimeo" && videoKey.startsWith("vimeo:")) return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(originalUrl)}`;
	return null;
}

export function canLookUpTitle(parsed: ParsedVideoUrl | null): parsed is ParsedVideoUrl {
	return !!parsed && addressFor(parsed) !== null;
}

/** One line, whatever the site sends. */
function clean(value: unknown): string {
	return typeof value === "string" ? value.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, 300) : "";
}

/** The title and channel of a video, or null when the site doesn't say, or not in time. */
export async function lookUpTitle(parsed: ParsedVideoUrl): Promise<VideoTitle | null> {
	const url = addressFor(parsed);
	if (!url) return null;
	const ask = async (): Promise<VideoTitle | null> => {
		try {
			const response = await requestUrl({ url, throw: false });
			if (response.status !== 200) return null;
			const answer = response.json as { title?: unknown; author_name?: unknown } | null;
			const title = clean(answer?.title);
			return title ? { title, author: clean(answer?.author_name) || undefined } : null;
		} catch {
			return null;
		}
	};
	return Promise.race([ask(), new Promise<null>((resolve) => window.setTimeout(() => resolve(null), GIVE_UP_MS))]);
}
