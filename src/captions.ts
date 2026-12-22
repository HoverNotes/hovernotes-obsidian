/** Reads the caption formats that video sites and subtitle files use. Pure functions, no network. */

export interface Cue {
	start: number;
	end: number;
	text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", lrm: "", rlm: "" };

function cleanText(raw: string): string {
	return raw
		.replace(/<[^>]*>/g, "")
		.replace(/\{\\[^}]*\}/g, "")
		.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
			if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
			const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
			return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
		})
		.replace(/[\u200b\ufeff]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function parseClock(raw: string): number {
	return raw
		.replace(",", ".")
		.split(":")
		.reduce((total, part) => total * 60 + Number(part), 0);
}

/** WebVTT and SRT: the same shape, apart from the comma in SRT times. */
function parseTimedBlocks(text: string): Cue[] {
	const cues: Cue[] = [];
	const lines = text.replace(/\r\n?/g, "\n").split("\n");
	const timing = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
	for (let i = 0; i < lines.length; i++) {
		const match = timing.exec(lines[i]);
		if (!match) continue;
		const body: string[] = [];
		while (i + 1 < lines.length && lines[i + 1].trim() && !timing.test(lines[i + 1])) body.push(lines[++i]);
		// An SRT without blank lines between cues leaves the next cue's number at the end.
		if (timing.test(lines[i + 1] ?? "") && /^\d+$/.test(body[body.length - 1] ?? "")) body.pop();
		cues.push({ start: parseClock(match[1]), end: parseClock(match[2]), text: body.join("\n") });
	}
	return cues;
}

function parseAss(text: string): Cue[] {
	const cues: Cue[] = [];
	let fields = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
	let inEvents = false;
	for (const line of text.split(/\r?\n/)) {
		if (line.startsWith("[")) inEvents = /^\[events\]/i.test(line);
		if (!inEvents) continue;
		if (/^format:/i.test(line)) fields = line.slice(7).split(",").map((f) => f.trim().toLowerCase());
		if (!/^dialogue:/i.test(line)) continue;
		const parts = line.slice(9).split(",");
		const at = (name: string): string => parts[fields.indexOf(name)]?.trim() ?? "";
		const body = parts.slice(fields.indexOf("text")).join(",");
		cues.push({ start: parseClock(at("start")), end: parseClock(at("end")), text: body.replace(/\\[Nnh]/g, " ") });
	}
	return cues;
}

interface Json3 {
	events?: { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string }[] }[];
}

function parseJson3(text: string): Cue[] {
	const { events = [] } = JSON.parse(text) as Json3;
	return events
		.filter((event) => event.segs)
		.map((event) => {
			const start = (event.tStartMs ?? 0) / 1000;
			return {
				start,
				end: start + (event.dDurationMs ?? 0) / 1000,
				text: (event.segs ?? []).map((seg) => seg.utf8 ?? "").join(""),
			};
		});
}

export function parseCaptions(text: string): Cue[] {
	const raw = text.replace(/^\ufeff/, "").trimStart();
	try {
		if (raw.startsWith("{")) return parseJson3(raw);
	} catch {
		return [];
	}
	return /^\[script info\]/i.test(raw) ? parseAss(raw) : parseTimedBlocks(raw);
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/;
const SENTENCE_END = /[.!?…。！？]["'”’)\]]?$/;

function join(a: string, b: string): string {
	return CJK.test(a.slice(-1)) && CJK.test(b.charAt(0)) ? a + b : `${a} ${b}`;
}

/** Some captions roll: each cue repeats the end of the one before it, then adds new words. */
function withoutRepeat(previous: string, text: string): string {
	if (!previous) return text;
	const before = previous.split(" ");
	const words = text.split(" ");
	for (let n = Math.min(before.length, words.length); n >= 3; n--) {
		if (before.slice(-n).join(" ") === words.slice(0, n).join(" ")) return words.slice(n).join(" ");
	}
	return previous === text ? "" : text;
}

/** A cue often ends one sentence and starts the next. Its time is shared out by length. */
function splitSentences(cue: Cue): Cue[] {
	// A short last word is probably an abbreviation, such as "Dr." or "vs.".
	// (No lookbehind here: older iPhones can't load a plugin that contains one.)
	const parts = cue.text
		.replace(/([\p{L}\p{N}]{4}[.!?…]["'”’)]?)\s+/gu, "$1\n")
		.replace(/([。！？][」』”’）]*)(?=[^」』”’）])/gu, "$1\n")
		.split("\n");
	const each = (cue.end - cue.start) / cue.text.length;
	let at = cue.start;
	return parts.map((text, i) => {
		const start = at;
		at = i === parts.length - 1 ? cue.end : at + (text.length + 1) * each;
		return { start, end: at, text };
	});
}

/** Caption cues are cut to fit a screen. Join them into lines of about a sentence, for reading. */
export function readableLines(cues: Cue[]): Cue[] {
	const sorted = cues
		.map((cue) => ({ ...cue, text: cleanText(cue.text) }))
		.filter((cue) => cue.text && Number.isFinite(cue.start))
		.sort((a, b) => a.start - b.start);
	const lines: Cue[] = [];
	let line: Cue | null = null;
	let previous: Cue | null = null;
	const pieces: Cue[] = [];
	for (const cue of sorted) {
		const follows: boolean = !!previous && cue.start - previous.end < 0.5;
		const text = follows && previous ? withoutRepeat(previous.text, cue.text) : cue.text;
		previous = cue;
		if (text) pieces.push(...splitSentences({ ...cue, text }));
	}
	for (const cue of pieces) {
		const { text } = cue;
		const full = line && line.text.length >= (CJK.test(line.text) ? 60 : 190);
		const pause = line && cue.start - line.end > 2.5;
		const done = line && SENTENCE_END.test(line.text) && (line.text.length >= 40 || CJK.test(line.text));
		if (line && !full && !pause && !done && cue.start - line.start < 14) {
			line.text = join(line.text, text);
			line.end = Math.max(line.end, cue.end);
		} else {
			line = { start: cue.start, end: cue.end, text };
			lines.push(line);
		}
	}
	// Auto-generated cues overlap the next one.
	lines.forEach((item, i) => (item.end = Math.min(item.end, lines[i + 1]?.start ?? item.end)));
	return lines;
}

/** The line being said at `seconds`, or the last one before a pause. */
export function lineAt(lines: Cue[], seconds: number): number {
	let low = 0;
	let high = lines.length - 1;
	let found = -1;
	while (low <= high) {
		const mid = (low + high) >> 1;
		if (lines[mid].start <= seconds + 0.1) {
			found = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}
	return found;
}

export interface CaptionTrack {
	id: string;
	label: string;
	lang: string;
	/** Made by speech recognition, not by a person. */
	auto?: boolean;
	/** In the language of the sound that is playing. */
	spoken?: boolean;
}

/** What the learner last chose, then the language being spoken, then their own language. */
export function preferredTrack(tracks: CaptionTrack[], chosen: string | null, own: string): CaptionTrack | null {
	// A dubbed video has many automatic tracks, in alphabetical order: only one on its own tells what is spoken.
	const automatic = tracks.filter((track) => track.auto);
	const spoken = (tracks.find((track) => track.spoken) ?? (automatic.length === 1 ? automatic[0] : null))?.lang;
	for (const lang of [chosen, spoken, own, "en"]) {
		if (!lang) continue;
		const base = lang.split("-")[0].toLowerCase();
		const matches = tracks.filter((track) => track.lang.split("-")[0].toLowerCase() === base);
		const best =
			matches.find((track) => !track.auto && track.lang.toLowerCase() === lang.toLowerCase()) ??
			matches.find((track) => !track.auto) ??
			matches[0];
		if (best) return best;
	}
	// "lecture.srt" beside "lecture.ko.srt" is the original.
	return tracks.find((track) => !track.lang) ?? tracks[0] ?? null;
}
