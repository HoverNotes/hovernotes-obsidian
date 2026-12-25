import type {
	HoverNotesHandoffOptions,
	Moment,
	ParsedVideoUrl,
	TimestampBlock,
	TimestampMatch,
	VideoPlatform,
	WatchProgress,
} from "./types";
import { DEFAULT_SETTINGS } from "./types";
import { siteAt } from "./sites";
import { escapeMarkdown } from "./transcript";

/**
 * Matches video timestamp labels as written by HoverNotes and standard study notes:
 * `0:05`, `04:12`, `00:04:12`, `1:02:34`.
 * Rejects non-timestamps like `10:30 talk`, `1:2`, or `123:45`.
 */
const TIMESTAMP_LABEL_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/;

const LABEL_SOURCE = "\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s?[–-]\\s?\\d{1,2}:\\d{2}(?::\\d{2})?)?";

/**
 * `[04:12](link)`, `[04:12]()` for the note's own video, or `[[lecture.mp4#t=252|04:12]]`, which is
 * `\|` in a table. A clip is `04:12–05:30`. `[[lecture.mp4#t=252]]` has its time in the link only.
 * With "!" or "\" in front it's a picture or plain text.
 */
export const MOMENT_LINK_SOURCE =
	`[!\\\\]?(?:\\[(${LABEL_SOURCE})\\]\\(((?:[^()\\n]|\\([^()\\n]*\\))*)\\)|\\[\\[([^[\\]|\\n]+?)\\\\?\\|(${LABEL_SOURCE})\\]\\]|\\[\\[([^[\\]|\\n]+#t=[^[\\]|\\n]+)\\]\\])`;

const GENERIC_ALT_RE =
	/^(?:image|img|screenshot|screen\s*shot|captured\s+video\s+screenshot|capture|slide|frame|pasted\s+image.*|video[-_\s]?screenshot.*|hovernotes[-_\s]?.*|shot[-_\s]?\d+)$/i;

const FILENAME_ALT_RE = /^[^/]+\.(?:png|jpe?g|webp|gif|avif|svg)$/i;

export function isTimestampLabel(text: string | null | undefined): boolean {
	if (!text) return false;
	return parseMoment(text) !== null;
}

/** A label is a moment (`04:12`) or a clip (`04:12–05:30`), which also has an end. */
export function parseMoment(label: string | null | undefined): { seconds: number; end: number | null } | null {
	const [first, last, ...rest] = (label ?? "").trim().split(/\s?[–-]\s?/);
	const seconds = parseTimestampSeconds(first);
	if (seconds === null || rest.length > 0) return null;
	if (last === undefined) return { seconds, end: null };
	const end = parseTimestampSeconds(last);
	return end !== null && end > seconds ? { seconds, end } : null;
}

/** The label for a link to a file that only has its time in the link: `lecture.mp4#t=252` is `04:12`. */
export function labelFromLink(link: string): string | null {
	const [start, end] = (/#t=([^&#]*)$/i.exec(link)?.[1] ?? "").split(",").map(parseUrlTimeParam);
	if (start === null) return null;
	return formatMoment(start, end && end > start ? end : null);
}

/**
 * Whether a link is a timestamp: its text is a time and it goes to a video. An empty link goes to
 * `ownVideo`, the video of the note it's in.
 */
export function readMoment(label: string | null, link: string | null, ownVideo?: string): Moment | null {
	const time = parseMoment(label);
	if (!time || link === null) return null;
	const url = link.trim() || (ownVideo ? buildTimestampUrl(ownVideo, time.seconds, time.end) : "");
	return parseVideoUrl(url) ? { ...time, label: formatMoment(time.seconds, time.end), url } : null;
}

/** The timestamps in a line of Markdown, and where in the line they are. */
export function findMoments(line: string, ownVideo?: string): (Moment & { from: number; to: number })[] {
	return [...line.matchAll(new RegExp(MOMENT_LINK_SOURCE, "g"))].flatMap((match) => {
		const [all, label, link, file, fileLabel, timedFile] = match;
		const from = match.index ?? 0;
		const moment = /^[!\\]/.test(all) ? null : readMoment(label ?? fileLabel ?? labelFromLink(timedFile), link ?? file ?? timedFile, ownVideo);
		return moment ? [{ ...moment, from, to: from + all.length }] : [];
	});
}

export function parseTimestampSeconds(label: string | null | undefined): number | null {
	if (!label) return null;
	const clean = label.trim();
	if (!TIMESTAMP_LABEL_RE.test(clean)) return null;
	const parts = clean.split(":").map((part) => Number(part));
	if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;

	if (parts.length === 2) {
		const [minutes, seconds] = parts;
		if (seconds >= 60) return null;
		return minutes * 60 + seconds;
	}
	if (parts.length === 3) {
		const [hours, minutes, seconds] = parts;
		if (minutes >= 60 || seconds >= 60) return null;
		return hours * 3600 + minutes * 60 + seconds;
	}
	return null;
}

export function formatTimestamp(totalSeconds: number): string {
	const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
	const hours = Math.floor(safe / 3600);
	const minutes = Math.floor((safe % 3600) / 60);
	const seconds = safe % 60;
	const mm = String(minutes).padStart(2, "0");
	const ss = String(seconds).padStart(2, "0");
	return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatMoment(seconds: number, end?: number | null): string {
	return end ? `${formatTimestamp(seconds)}–${formatTimestamp(end)}` : formatTimestamp(seconds);
}

/**
 * Parse time values used in URL query/hash params (`t=252`, `t=252s`, `t=4m12s`, `t=1h2m3s`, `t=04:12`),
 * in whole seconds.
 */
export function parseUrlTimeParam(raw: string | null | undefined): number | null {
	if (!raw) return null;
	// "#t=135,270" is a clip: it starts at 135.
	const clean = raw.trim().toLowerCase().split(",")[0].replace(/\.\d*(?=s?$)/, "");
	if (/^\d+$/.test(clean)) return Number(clean);
	if (/^\d+s$/.test(clean)) return Number(clean.slice(0, -1));
	if (clean.includes(":")) return parseTimestampSeconds(clean);

	const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(clean);
	if (hms && (hms[1] || hms[2] || hms[3])) {
		const h = hms[1] ? Number(hms[1]) : 0;
		const m = hms[2] ? Number(hms[2]) : 0;
		const s = hms[3] ? Number(hms[3]) : 0;
		return h * 3600 + m * 60 + s;
	}
	return null;
}

function extractYouTubeId(url: URL): string | null {
	const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
	if (host === "youtu.be") {
		const seg = url.pathname.split("/").filter(Boolean)[0];
		return seg && /^[a-zA-Z0-9_-]{6,20}$/.test(seg) ? seg : null;
	}
	if (host === "youtube.com" || host === "youtube-nocookie.com") {
		if (url.pathname === "/watch") {
			const v = url.searchParams.get("v");
			return v && /^[a-zA-Z0-9_-]{6,20}$/.test(v) ? v : null;
		}
		const match = /^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{6,20})/.exec(url.pathname);
		if (match) return match[1];
	}
	return null;
}

function extractVimeoId(url: URL): string | null {
	const host = url.hostname.toLowerCase().replace(/^www\./, "");
	if (host === "vimeo.com") {
		const match = /^\/(\d{5,15})/.exec(url.pathname);
		return match ? match[1] : null;
	}
	if (host === "player.vimeo.com") {
		const match = /^\/video\/(\d{5,15})/.exec(url.pathname);
		return match ? match[1] : null;
	}
	return null;
}

function detectPlatform(url: URL): { platform: VideoPlatform; label: string } {
	const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
	if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
		return { platform: "youtube", label: "YouTube" };
	}
	if (host === "vimeo.com" || host === "player.vimeo.com") {
		return { platform: "vimeo", label: "Vimeo" };
	}
	if (host.endsWith("udemy.com")) return { platform: "udemy", label: "Udemy" };
	if (host.endsWith("coursera.org")) return { platform: "coursera", label: "Coursera" };
	if (host.endsWith("linkedin.com")) return { platform: "linkedin", label: url.pathname.startsWith("/learning") ? "LinkedIn Learning" : "LinkedIn" };
	if (host.endsWith("skillshare.com")) return { platform: "skillshare", label: "Skillshare" };
	if (host.endsWith("edx.org")) return { platform: "edx", label: "edX" };
	if (host.includes("instructure.com") || host.includes("canvas")) {
		return { platform: "canvas", label: "Canvas" };
	}
	if (host.includes("panopto.")) return { platform: "panopto", label: "Panopto" };
	return { platform: "web", label: siteAt(host) ?? (host || "Video") };
}

const AUDIO_FILE_RE = /\.(?:mp3|m4a|wav|ogg|oga|opus|flac|aac)$/i;
const VIDEO_FILE_RE = /\.(?:mp4|m4v|mov|webm|ogv|mkv|avi|wmv|flv|mpe?g|3gp)$/i;
const ABSOLUTE_PATH_RE = /^(?:\/|[a-z]:[\\/])/i;

/** A video or a recording the watch pane can play. */
export function isAudioFile(name: string): boolean {
	return AUDIO_FILE_RE.test(name);
}

export function isMediaFile(name: string): boolean {
	return VIDEO_FILE_RE.test(name) || AUDIO_FILE_RE.test(name);
}

function safeDecode(text: string): string {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
}

/** Escape a path so it stays one Markdown link target, brackets and spaces included. */
export function encodePath(path: string): string {
	return encodeURI(path).replace(/[()#?]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * A video file instead of a web page: `[[lecture.mp4]]`, `videos/lecture.mp4`, a full path,
 * `file:///...`, or `local://lecture.mp4`, which HoverNotes writes for a video opened from disk.
 */
function parseLocalVideo(raw: string, fallbackSeconds?: number | null): ParsedVideoUrl | null {
	const link = /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(raw);
	const time = /#t=([^&#]*)$/i;
	const target = (link?.[1] ?? raw).replace(/^<(.*)>$/, "$1");
	const seconds = parseUrlTimeParam(time.exec(target)?.[1]) ?? fallbackSeconds ?? 0;
	const bare = target.replace(time, "").trim();
	const scheme = /^(local|file):\/\//i.exec(bare)?.[1].toLowerCase();
	// Any other scheme isn't a file. "C:\" is a drive, and "Intro: part 1.mp4" is a name.
	if (!scheme && /^[a-z][a-z0-9+.-]+:(?!\s)/i.test(bare)) return null;

	let localPath = safeDecode(scheme ? bare.slice(scheme.length + 3) : bare);
	// file:///C:/videos/a.mp4
	if (/^\/[a-z]:/i.test(localPath)) localPath = localPath.slice(1);
	const name = localPath.split(/[\\/]/).pop() ?? "";
	if (!name || (scheme !== "local" && !isMediaFile(name))) return null;

	const absolute = ABSOLUTE_PATH_RE.test(localPath);
	const slashed = localPath.replace(/\\/g, "/");
	return {
		platform: "local",
		platformLabel: AUDIO_FILE_RE.test(name) ? "Local audio" : "Local video",
		originalUrl: absolute
			? `file://${slashed.startsWith("/") ? "" : "/"}${encodePath(slashed)}`
			: `${scheme === "local" ? "local://" : ""}${encodePath(localPath)}`,
		seconds: Math.max(0, seconds),
		embedUrl: null,
		videoKey: `local:${name.toLowerCase()}`,
		localPath,
	};
}

const VIDEO_PARAM_RE = /^(?:v|p|ep?|.*(?:id|video|lecture|lesson|episode|clip|part|chapter))$/i;
const TRACKING_PARAM_RE = /clid$|session|track|ref|user/i;

/** Some sites tell their lessons apart after the "?", as in Viewer.aspx?id=... or ?p=2. */
function videoParams(url: URL): string {
	const kept = [...url.searchParams].filter(([name]) => VIDEO_PARAM_RE.test(name) && !TRACKING_PARAM_RE.test(name));
	return kept.length ? `?${kept.map((pair) => pair.join("=")).sort().join("&")}` : "";
}

export function parseVideoUrl(
	rawUrl: string | null | undefined,
	fallbackSeconds?: number | null,
): ParsedVideoUrl | null {
	const raw = rawUrl?.trim();
	if (!raw) return null;
	if (!/^https?:/i.test(raw)) return parseLocalVideo(raw, fallbackSeconds);
	let parsed: URL;
	try {
		parsed = new URL(raw);
	} catch {
		return null;
	}

	const { platform, label } = detectPlatform(parsed);

	const hashTime = parsed.hash ? parseUrlTimeParam(parsed.hash.replace(/^#(?:t=)?/i, "")) : null;
	const queryTime =
		parseUrlTimeParam(parsed.searchParams.get("t")) ??
		parseUrlTimeParam(parsed.searchParams.get("start")) ??
		parseUrlTimeParam(parsed.searchParams.get("time_continue"));

	const seconds = Math.max(0, queryTime ?? hashTime ?? fallbackSeconds ?? 0);

	if (platform === "youtube") {
		const videoId = extractYouTubeId(parsed);
		if (videoId) {
			const params = new URLSearchParams({
				autoplay: "1",
				rel: "0",
				enablejsapi: "1",
			});
			if (seconds > 0) params.set("start", String(Math.floor(seconds)));
			return {
				platform,
				platformLabel: label,
				originalUrl: parsed.toString(),
				seconds,
				embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`,
				videoKey: `youtube:${videoId}`,
			};
		}
	}

	if (platform === "vimeo") {
		const videoId = extractVimeoId(parsed);
		if (videoId) {
			const suffix = seconds > 0 ? `#t=${Math.floor(seconds)}s` : "";
			return {
				platform,
				platformLabel: label,
				originalUrl: parsed.toString(),
				seconds,
				embedUrl: `https://player.vimeo.com/video/${videoId}?autoplay=1&api=1${suffix}`,
				videoKey: `vimeo:${videoId}`,
			};
		}
	}

	return {
		platform,
		platformLabel: label,
		originalUrl: parsed.toString(),
		seconds,
		embedUrl: null,
		videoKey: `${parsed.origin}${parsed.pathname}${videoParams(parsed)}`,
	};
}

/**
 * Build a shareable video URL pointing to a specific timestamp in seconds.
 */
export function buildTimestampUrl(rawUrl: string, seconds: number, end?: number | null): string {
	const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
	const local = parseVideoUrl(rawUrl);
	if (local?.localPath) {
		if (end) return `${local.originalUrl}#t=${safeSeconds},${Math.floor(end)}`;
		return safeSeconds > 0 ? `${local.originalUrl}#t=${safeSeconds}` : local.originalUrl;
	}
	let parsed: URL;
	try {
		parsed = new URL(rawUrl.trim());
	} catch {
		return rawUrl;
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return rawUrl;

	const { platform } = detectPlatform(parsed);
	if (platform === "youtube") {
		parsed.searchParams.delete("start");
		parsed.searchParams.delete("time_continue");
		if (safeSeconds > 0) {
			parsed.searchParams.set("t", `${safeSeconds}s`);
		} else {
			parsed.searchParams.delete("t");
		}
		return parsed.toString();
	}

	if (platform === "vimeo") {
		parsed.hash = safeSeconds > 0 ? `t=${safeSeconds}s` : "";
		return parsed.toString();
	}

	if (/(?:^|\.)loom\.com$/i.test(parsed.hostname)) {
		if (safeSeconds > 0) parsed.searchParams.set("t", String(safeSeconds));
		else parsed.searchParams.delete("t");
	}
	return parsed.toString();
}

/** The Markdown for a moment, the way they chose to write it. */
export function writeTimestamp(pattern: string, time: string, link: string, title = ""): string {
	const values: Record<string, string> = {
		time,
		link,
		title: escapeMarkdown(title.replace(/\s+/g, " ").trim()).replace(/\|/g, "\\|"),
	};
	const chosen = isTimestampPattern(pattern) ? pattern : DEFAULT_SETTINGS.timestampPattern;
	return chosen.replace(/\{(time|link|title)\}/g, (_, name: string) => values[name]);
}

/** Whether what it writes is still a timestamp that can be clicked. */
export function isTimestampPattern(pattern: string): boolean {
	if (/[\r\n]/.test(pattern)) return false;
	const written = pattern
		.replace(/\{time\}/g, "04:12")
		.replace(/\{link\}/g, "https://example.com/video")
		.replace(/\{title\}/g, "Title");
	return extractTimestampsFromMarkdown(written).length > 0;
}

const HOVERNOTES_DOC_ID_RE = /^doc_[a-zA-Z0-9_-]{8,80}$/;
const HOVERNOTES_HASH_KEYS = new Set(["hn_resume", "hn_t", "hn_doc"]);

/**
 * Build a video URL carrying an optional, self-cleaning HoverNotes hash handoff
 * (`#hn_resume=1&hn_t=<sec>&hn_doc=<id>`). Preserves native platform timestamp
 * params (YouTube `?t=`, Vimeo `#t=`) so the URL works identically even when
 * the HoverNotes browser extension is not installed.
 */
export function buildHoverNotesHandoffUrl(
	rawUrl: string,
	opts: HoverNotesHandoffOptions = {},
): string {
	const safeSeconds =
		typeof opts.seconds === "number" && Number.isFinite(opts.seconds) && opts.seconds > 0
			? Math.floor(opts.seconds)
			: 0;

	const base = safeSeconds > 0 ? buildTimestampUrl(rawUrl, safeSeconds) : rawUrl.trim();

	let parsed: URL;
	try {
		parsed = new URL(base);
	} catch {
		return rawUrl;
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return rawUrl;

	// Strip any pre-existing hn_* params while keeping unrelated hash segments (e.g. Vimeo #t=90s)
	const existingRaw = parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash;
	const keptParts = existingRaw
		? existingRaw.split("&").filter((part) => {
				if (!part) return false;
				const eqIdx = part.indexOf("=");
				const key = eqIdx === -1 ? part : part.slice(0, eqIdx);
				return !HOVERNOTES_HASH_KEYS.has(key);
			})
		: [];

	const handoffParts: string[] = [];
	if (opts.resume) {
		handoffParts.push("hn_resume=1");
	}
	if (safeSeconds > 0) {
		handoffParts.push(`hn_t=${safeSeconds}`);
	}
	const cleanDocId = typeof opts.docId === "string" ? opts.docId.trim() : "";
	if (cleanDocId && HOVERNOTES_DOC_ID_RE.test(cleanDocId)) {
		handoffParts.push(`hn_doc=${encodeURIComponent(cleanDocId)}`);
	}

	const combined = [...keptParts, ...handoffParts];
	parsed.hash = combined.length > 0 ? combined.join("&") : "";
	return parsed.toString();
}

/**
 * Return the timestamp furthest into the video from a Markdown note, or null
 * when the note contains no timestamps. Breaks ties by the last occurrence.
 */
export function findLatestTimestamp(markdown: string, ownVideo?: string): TimestampMatch | null {
	const matches = extractTimestampsFromMarkdown(markdown, ownVideo);
	if (matches.length === 0) return null;

	let latest = matches[0];
	for (let i = 1; i < matches.length; i++) {
		if (matches[i].seconds >= latest.seconds) {
			latest = matches[i];
		}
	}
	return latest;
}

/** Where to pick a video up again: where they stopped, unless they had reached the end. */
export function resumePoint(progress: WatchProgress | null | undefined, latestMoment: number | null): number | null {
	if (progress && progress.seconds > 5) {
		const finished = progress.duration > 0 && progress.seconds > progress.duration - Math.min(15, progress.duration * 0.05);
		if (!finished) return Math.floor(progress.seconds);
	}
	return latestMoment;
}

const VIDEO_HOST_RE =
	/(?:^|\.)(?:ted\.com|khanacademy\.org|dailymotion\.com|bilibili\.com|twitch\.tv|loom\.com|wistia\.(?:com|net)|vidyard\.com|rumble\.com|odysee\.com|nebula\.tv|masterclass\.com|pluralsight\.com|egghead\.io|frontendmasters\.com|zoom\.us|echo360\.\w+|kaltura\.com|mediasite\.com|archive\.org)$/i;

/** Web clippers put `source` on every article they save, so a link alone doesn't make a video note. */
export function isKnownVideoSource(parsed: ParsedVideoUrl): boolean {
	return parsed.platform !== "web" || VIDEO_HOST_RE.test(new URL(parsed.originalUrl).hostname);
}

/** Other video plugins keep a note's video in one of these. */
const VIDEO_PROPERTIES = ["media", "video", "audio", "media_link"];

/**
 * The video in a note's properties. `source` comes first, but it can also be an article, so another
 * property goes before a `source` that may not be a video. `sure` is false for only such a `source`.
 */
export function findNoteVideo(properties: Record<string, unknown> | undefined): { url: string; sure: boolean } | null {
	const videos = (name: string): string[] =>
		// [[lecture.mp4]] without quotes is a list in a list.
		[properties?.[name]].flat(Infinity).filter((value): value is string => typeof value === "string" && parseVideoUrl(value) !== null);
	const sources = videos("source");
	const known = sources.find((url) => {
		const parsed = parseVideoUrl(url);
		return !!properties?.["hovernotes-id"] || (!!parsed && isKnownVideoSource(parsed));
	});
	const sure = known ?? VIDEO_PROPERTIES.flatMap(videos)[0];
	const url = sure ?? sources[0];
	return url ? { url: url.trim(), sure: sure !== undefined } : null;
}

/**
 * Turn an arbitrary video title into a cross-platform safe Markdown filename (without .md).
 */
export function sanitizeNoteFilename(rawTitle: string): string {
	const cleaned = rawTitle
		.replace(/[\\/:*?"<>|#^[\]]+/g, " ")
		.replace(/\s+/g, " ")
		// A name that starts with a dot is a hidden file.
		.replace(/^[. ]+/, "");
	// Whole characters, and room for what gets added to the name: a file name can have 255 bytes.
	const letters = Array.from(cleaned).slice(0, 100);
	while (new TextEncoder().encode(letters.join("")).length > 200) letters.pop();
	return letters.join("").trim() || "Video Study Notes";
}

export function isMeaningfulAltText(alt: string | null | undefined): boolean {
	if (!alt) return false;
	const clean = alt.trim();
	if (clean.length < 3) return false;
	if (isTimestampLabel(clean)) return false;
	if (GENERIC_ALT_RE.test(clean)) return false;
	if (FILENAME_ALT_RE.test(clean)) return false;
	return true;
}

/**
 * Extract all timestamp links from a Markdown note, skipping YAML frontmatter,
 * code blocks other than the timestamp ones, and inline code spans.
 */
export function extractTimestampsFromMarkdown(markdown: string, ownVideo?: string): TimestampMatch[] {
	return readNote(markdown, ownVideo).matches;
}

export function findTimestampBlocks(markdown: string, ownVideo?: string): TimestampBlock[] {
	return markdown.includes("timestamp") ? readNote(markdown, ownVideo).blocks : [];
}

function readNote(markdown: string, ownVideo?: string): { matches: TimestampMatch[]; blocks: TimestampBlock[] } {
	const lines = markdown.split(/\r?\n/);
	const matches: TimestampMatch[] = [];
	const blocks: TimestampBlock[] = [];
	/** The times under a link belong to that video. */
	let blockVideo = ownVideo;
	const readBlock = (kind: string, from: number, to: number): void => {
		const body = lines.slice(from + 1, to).map((text) => text.replace(/^[ \t>]+/, "").trim()).find(Boolean) ?? "";
		const place = { line: from + 1, lastLine: to + 1 };
		if (kind === "timestamp-url") {
			const video = parseVideoUrl(body);
			if (video) blockVideo = body;
			blocks.push({ ...place, moment: null, video });
			return;
		}
		const moment = readMoment(/^\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/.exec(body)?.[0] ?? null, "", blockVideo);
		blocks.push({ ...place, moment, video: null });
		if (moment) matches.push({ ...moment, lineNumber: from + 1, from: 0, to: 0, context: currentHeading ?? "", heading: currentHeading, inBlock: true });
	};

	let startIdx = 0;
	if (lines[0]?.trim() === "---") {
		for (let i = 1; i < lines.length; i++) {
			if (lines[i].trim() === "---") {
				startIdx = i + 1;
				break;
			}
		}
	}

	let fenceChar: string | null = null;
	let fenceLen = 0;
	let fenceStart = 0;
	let fenceKind = "";
	let currentHeading: string | null = null;
	// Text four spaces in is code after an empty line, unless it belongs to a list.
	let inList = false;
	let mayIndentCode = true;
	const withoutMoments = (text: string): string => text.replace(new RegExp(MOMENT_LINK_SOURCE, "g"), "");

	for (let i = startIdx; i < lines.length; i++) {
		const line = lines[i];
		const fenceMatch = /^[ \t>]*(`{3,}|~{3,})(.*)$/.exec(line);
		if (fenceMatch && !(fenceMatch[1][0] === "`" && fenceMatch[2].includes("`"))) {
			const ch = fenceMatch[1][0];
			const len = fenceMatch[1].length;
			if (!fenceChar) {
				fenceChar = ch;
				fenceLen = len;
				fenceStart = i;
				fenceKind = fenceMatch[2].trim();
				continue;
			}
			if (ch === fenceChar && len >= fenceLen && !fenceMatch[2].trim()) {
				fenceChar = null;
				fenceLen = 0;
				if (/^timestamp(?:-url)?$/.test(fenceKind)) readBlock(fenceKind, fenceStart, i);
				continue;
			}
		}
		if (fenceChar) continue;

		const headingMatch = /^#{1,6}\s+(.+)$/.exec(line);
		if (headingMatch) {
			currentHeading = withoutMoments(headingMatch[1]).trim();
		}

		const empty = !line.trim();
		const indented = /^(?: {4}| {0,3}\t)/.test(line);
		if (!empty && !indented) inList = /^ {0,3}(?:[-+*]|\d{1,9}[.)])\s/.test(line);
		const indentedCode: boolean = indented && mayIndentCode && !inList;
		mayIndentCode = empty || indentedCode;
		if (empty || indentedCode) continue;

		// Blank out inline code before scanning, so everything else stays where it is in the line.
		const withoutCode = line.replace(/`+[^`]*`+/g, (code) => " ".repeat(code.length));
		const moments = findMoments(withoutCode, ownVideo);
		if (moments.length === 0) continue;
		const context = withoutMoments(withoutCode).replace(/\s+/g, " ").replace(/^[ >#*-]+/, "").trim();
		for (const moment of moments) {
			matches.push({ ...moment, lineNumber: i + 1, context: context || currentHeading || "", heading: currentHeading });
		}
	}

	return { matches, blocks };
}
