import type { Cue } from "./captions";
import type { TranscriptSegment } from "./types";

function formatTranscriptTime(totalSeconds: number): string {
	const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
	const hours = Math.floor(safe / 3600);
	const minutes = Math.floor((safe % 3600) / 60);
	const seconds = safe % 60;
	const mm = String(minutes).padStart(2, "0");
	const ss = String(seconds).padStart(2, "0");
	return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Matches HoverNotes v1 & v2 transcript segment headings:
 *   **0:00 → 0:42**
 *   **04:12 -> 04:55**
 *   **1:02:15 → 1:03:00**
 *   **120:05 → 121:00**
 *   **04:12**
 */
const SEGMENT_HEADER_RE =
	/^\*\*\s*(\d{1,3}:\d{2}(?::\d{2})?)(?:\s*(?:→|->)\s*(\d{1,3}:\d{2}(?::\d{2})?))?\s*\*\*\s*$/;

const LEGACY_COMMENT_RE = /^(?:%%\s*hn:.*?%%|<!--\s*hn:.*?-->)\s*$/;
const HORIZONTAL_RULE_RE = /^(?:---+|\*\*\*+|___+)\s*$/;
const SILENCE_PLACEHOLDER_RE = /^_[^_\n]+_$/;

function parseFlexibleSeconds(raw: string): number | null {
	const parts = raw.trim().split(":").map((part) => Number(part));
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

/**
 * Extract the vault linkpath from a frontmatter `transcript` property such as:
 *   "[[hover-notes-transcripts/My Lecture (transcript)|Transcript]]"
 *   "[[My Lecture (transcript)]]"
 *   "hover-notes-transcripts/My Lecture (transcript).md"
 */
export function extractWikilinkTarget(raw: unknown): string | null {
	if (typeof raw !== "string") return null;
	let value = raw.trim();
	if (!value) return null;

	if (value.startsWith("[[") && value.endsWith("]]")) {
		value = value.slice(2, -2).trim();
	}

	const pipeIdx = value.indexOf("|");
	if (pipeIdx !== -1) {
		value = value.slice(0, pipeIdx).trim();
	}

	const hashIdx = value.indexOf("#");
	if (hashIdx !== -1) {
		value = value.slice(0, hashIdx).trim();
	}

	return value || null;
}

/**
 * Parse a HoverNotes local transcript sidecar Markdown file into searchable,
 * timestamped spoken segments. Pure string parsing — works offline on Desktop
 * and Mobile without touching the network.
 */
export function parseTranscriptSidecar(markdown: string): TranscriptSegment[] {
	const lines = markdown.split(/\r?\n/);

	let startIdx = 0;
	if (lines[0]?.trim() === "---") {
		for (let i = 1; i < lines.length; i++) {
			if (lines[i].trim() === "---") {
				startIdx = i + 1;
				break;
			}
		}
	}

	const segments: TranscriptSegment[] = [];
	let activeStart: number | null = null;
	let activeEnd: number | null = null;
	let activeLines: string[] = [];

	const flush = (): void => {
		if (activeStart === null) return;
		const text = unescapeMarkdown(activeLines.join(" ").replace(/\s+/g, " ").trim());
		if (text) {
			segments.push({
				startSeconds: activeStart,
				endSeconds: activeEnd,
				label: formatTranscriptTime(activeStart),
				text,
			});
		}
		activeStart = null;
		activeEnd = null;
		activeLines = [];
	};

	for (let i = startIdx; i < lines.length; i++) {
		const trimmed = lines[i].trim();

		if (!trimmed) continue;
		if (LEGACY_COMMENT_RE.test(trimmed)) continue;

		// User-added sections below a subheading or horizontal rule end the transcript body.
		if (activeStart !== null && (trimmed.startsWith("## ") || HORIZONTAL_RULE_RE.test(trimmed))) {
			break;
		}
		if (activeStart === null && trimmed.startsWith("#")) {
			continue;
		}

		const headerMatch = SEGMENT_HEADER_RE.exec(trimmed);
		if (headerMatch) {
			flush();
			const startSec = parseFlexibleSeconds(headerMatch[1]);
			const endSec = headerMatch[2] ? parseFlexibleSeconds(headerMatch[2]) : null;
			if (startSec !== null) {
				activeStart = startSec;
				activeEnd = endSec;
			}
			continue;
		}

		if (activeStart === null) continue;
		if (SILENCE_PLACEHOLDER_RE.test(trimmed)) continue;

		activeLines.push(trimmed);
	}

	flush();
	return segments;
}

/** Captions are someone else's text: keep it as words, whatever symbols are in it. */
export function escapeMarkdown(text: string): string {
	return text
		.replace(/[\\`*_[\]<$]|~~|==|%%|#(?=[^\s#])/g, "\\$&")
		.replace(/^(\s*)([-+>#])/, "$1\\$2")
		.replace(/^(\s*\d+)([.)]\s)/, "$1\\$2");
}

export function unescapeMarkdown(text: string): string {
	return text.replace(/\\([\\`*_[\]<$~=%#\-+>.)])/g, "$1");
}

/** The same format HoverNotes writes, so either can read the other's. */
export function buildTranscriptSidecar(title: string, lines: Cue[]): string {
	const body = lines.map((line) => {
		const end = Math.max(line.end, line.start + 1);
		return `**${formatTranscriptTime(line.start)} → ${formatTranscriptTime(end)}**\n${escapeMarkdown(line.text)}\n`;
	});
	return `# ${title} (transcript)\n\n${body.join("\n")}`;
}
