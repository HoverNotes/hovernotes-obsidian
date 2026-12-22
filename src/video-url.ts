import type {
	HoverNotesHandoffOptions,
	ParsedVideoUrl,
	TimestampMatch,
	VideoPlatform,
	WatchProgress,
} from "./types";

/**
 * Matches video timestamp labels as written by HoverNotes and standard study notes:
 * `0:05`, `04:12`, `00:04:12`, `1:02:34`.
 * Rejects non-timestamps like `10:30 talk`, `1:2`, or `123:45`.
 */
const TIMESTAMP_LABEL_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/;

/** `[04:12](link)`, or `[04:12–05:30](link)` for a clip. */
export const MOMENT_LINK_SOURCE =
	"\\[(\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s?[–-]\\s?\\d{1,2}:\\d{2}(?::\\d{2})?)?)\\]\\(((?:[^()\\n]|\\([^()\\n]*\\))+)\\)";

const TIMESTAMP_MD_LINK_RE = new RegExp(MOMENT_LINK_SOURCE, "g");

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
 * Parse time values used in URL query/hash params (`t=252`, `t=252s`, `t=4m12s`, `t=1h2m3s`).
 */
export function parseUrlTimeParam(raw: string | null | undefined): number | null {
	if (!raw) return null;
	// "#t=135,270" is a clip: it starts at 135.
	const clean = raw.trim().toLowerCase().split(",")[0];
	if (/^\d+$/.test(clean)) return Number(clean);
	if (/^\d+s$/.test(clean)) return Number(clean.slice(0, -1));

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
	if (host.endsWith("linkedin.com")) return { platform: "linkedin", label: "LinkedIn Learning" };
	if (host.endsWith("skillshare.com")) return { platform: "skillshare", label: "Skillshare" };
	if (host.endsWith("edx.org")) return { platform: "edx", label: "edX" };
	if (host.includes("instructure.com") || host.includes("canvas")) {
		return { platform: "canvas", label: "Canvas" };
	}
	if (host.includes("panopto.")) return { platform: "panopto", label: "Panopto" };
	return { platform: "web", label: host || "Video" };
}

const AUDIO_FILE_RE = /\.(?:mp3|m4a|wav|ogg|oga|opus|flac|aac)$/i;
const VIDEO_FILE_RE = /\.(?:mp4|m4v|mov|webm|ogv|mkv|avi|wmv|flv|mpe?g|3gp)$/i;
const ABSOLUTE_PATH_RE = /^(?:\/|[a-z]:[\\/])/i;

/** A video or a recording the watch pane can play. */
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

	return parsed.toString();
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
export function findLatestTimestamp(markdown: string): TimestampMatch | null {
	const matches = extractTimestampsFromMarkdown(markdown);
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
	return parsed.platform !== "web" || VIDEO_HOST_RE.test(parsed.platformLabel);
}

/**
 * Turn an arbitrary video title into a cross-platform safe Markdown filename (without .md).
 */
export function sanitizeNoteFilename(rawTitle: string): string {
	const cleaned = rawTitle
		.replace(/[\\/:*?"<>|#^[\]]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 100)
		.trim();
	return cleaned || "Video Study Notes";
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
 * Extract all `[MM:SS](url)` timestamp links from a Markdown note, skipping
 * YAML frontmatter, fenced code blocks, and inline code spans.
 */
export function extractTimestampsFromMarkdown(markdown: string): TimestampMatch[] {
	const lines = markdown.split(/\r?\n/);
	const matches: TimestampMatch[] = [];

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
	let currentHeading: string | null = null;

	for (let i = startIdx; i < lines.length; i++) {
		const line = lines[i];
		const fenceMatch = /^[ \t]*(`{3,}|~{3,})/.exec(line);
		if (fenceMatch) {
			const ch = fenceMatch[1][0];
			const len = fenceMatch[1].length;
			if (!fenceChar) {
				fenceChar = ch;
				fenceLen = len;
				continue;
			}
			if (ch === fenceChar && len >= fenceLen && line.trim().length === len) {
				fenceChar = null;
				fenceLen = 0;
				continue;
			}
		}
		if (fenceChar) continue;

		const headingMatch = /^#{1,6}\s+(.+)$/.exec(line);
		if (headingMatch) {
			currentHeading = headingMatch[1]
				.replace(TIMESTAMP_MD_LINK_RE, "")
				.trim();
		}

		// Strip inline code spans before scanning for timestamp links
		const withoutCode = line.replace(/`+[^`]*`+/g, "");
		const plainContext = withoutCode
			.replace(TIMESTAMP_MD_LINK_RE, "")
			.replace(/^[ \t>#*-]+/, "")
			.trim();

		const linkRe = new RegExp(TIMESTAMP_MD_LINK_RE.source, "g");
		let match: RegExpExecArray | null;
		while ((match = linkRe.exec(withoutCode)) !== null) {
			const label = match[1];
			const url = match[2].trim();
			const moment = parseMoment(label);
			if (!moment) continue;
			if (!parseVideoUrl(url)) continue;

			matches.push({
				label: formatMoment(moment.seconds, moment.end),
				...moment,
				url,
				lineNumber: i + 1,
				context: plainContext || currentHeading || "Screenshot / Moment",
				heading: currentHeading,
			});
		}
	}

	return matches;
}
