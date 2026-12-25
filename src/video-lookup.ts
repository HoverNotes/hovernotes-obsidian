import { requestUrl } from "obsidian";
import type { ParsedVideoUrl } from "./types";
import { isMediaFile } from "./video-url";

export interface VideoInfo {
	title: string;
	/** The channel. */
	author?: string;
	/** The address of the video's picture. */
	picture?: string;
}

/** "missing" when the site has no such video, null when it doesn't say, or not in time. */
export type VideoAnswer = VideoInfo | "missing" | null;

const GIVE_UP_MS = 5000;

/** YouTube and Vimeo have an address to ask about a video. */
function addressFor({ platform, videoKey, originalUrl }: ParsedVideoUrl): string | null {
	const id = /^youtube:([\w-]+)$/.exec(videoKey)?.[1];
	if (id) return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
	// An unlisted video needs its whole link.
	if (platform === "vimeo" && videoKey.startsWith("vimeo:")) return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(originalUrl)}`;
	return null;
}

/** A video on a web page. Not a file, and not a site's front page or a name they are still typing. */
export function canLookUp(parsed: ParsedVideoUrl | null): parsed is ParsedVideoUrl {
	if (!parsed || parsed.localPath) return false;
	const { hostname, pathname } = new URL(parsed.originalUrl);
	return hostname.includes(".") && pathname.length > 1 && !isMediaFile(pathname);
}

/** One line, whatever the site sends. */
function clean(value: unknown): string {
	return typeof value === "string" ? value.replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, 300) : "";
}

function pictureAt(address: unknown, page: string): string | undefined {
	if (typeof address !== "string" || !address) return undefined;
	try {
		const url = new URL(address, page);
		return url.protocol === "https:" ? url.href : undefined;
	} catch {
		return undefined;
	}
}

/** What a page says about itself for link previews, as chat apps show it. */
export function readPage(html: string, address: string): VideoAnswer {
	const page = new DOMParser().parseFromString(html, "text/html");
	const read = (name: string): string => clean(page.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content"));
	const site = read("og:site_name");
	const whole = read("og:title");
	// Bilibili's page for a video it doesn't have.
	if (whole.startsWith("视频去哪了呢")) return "missing";
	// About the site and not about the video: the way in, and what every Zoom recording says.
	if (/^(?:sign|log)[ -]?in\b|^Video Conferencing,/i.test(whole)) return null;
	const at = Math.max(...[" | ", " - ", " – ", " — "].map((mark) => whole.lastIndexOf(mark)));
	const title = site && at > 0 && whole.slice(at + 3).startsWith(site) ? whole.slice(0, at).trim() : whole.replace(/_哔哩哔哩_bilibili$/, "");
	const picture = pictureAt(read("og:image"), address);
	// A sign-in page has no picture, and a page for everything has only the site's name.
	return title && picture && title !== site ? { title, picture } : null;
}

async function askSite(address: string): Promise<VideoAnswer> {
	const response = await requestUrl({ url: address, throw: false });
	// YouTube says 400 for a video it doesn't have.
	if (response.status === 400 || response.status === 404) return "missing";
	if (response.status !== 200) return null;
	const answer = response.json as { title?: unknown; author_name?: unknown; thumbnail_url?: unknown } | null;
	const title = clean(answer?.title);
	return title ? { title, author: clean(answer?.author_name) || undefined, picture: pictureAt(answer?.thumbnail_url, address) } : null;
}

async function askPage(address: string): Promise<VideoAnswer> {
	// The link may be a large file, so ask what it is first. Some sites don't answer that.
	const { status, headers } = await requestUrl({ url: address, method: "HEAD", throw: false });
	const type = Object.entries(headers).find(([name]) => name.toLowerCase() === "content-type")?.[1] ?? "";
	if (status < 400 && !/html/i.test(type)) return null;
	const response = await requestUrl({ url: address, throw: false });
	if (response.status === 404 || response.status === 410) return "missing";
	return response.status === 200 ? readPage(response.text, address) : null;
}

/** The title, channel and picture of a video, from the site it's on. */
export async function lookUpVideo(parsed: ParsedVideoUrl): Promise<VideoAnswer> {
	const address = addressFor(parsed);
	const asked = (address ? askSite(address) : askPage(parsed.originalUrl)).catch(() => null);
	return Promise.race([asked, new Promise<null>((resolve) => window.setTimeout(() => resolve(null), GIVE_UP_MS))]);
}
