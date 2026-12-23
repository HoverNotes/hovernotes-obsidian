/** The parts a video is divided into. */
export interface Chapter {
	start: number;
	title: string;
}

const CLOCK = "(?:\\d{1,2}:)?\\d{1,2}:\\d{2}";
const TIME_FIRST_RE = new RegExp(`^[^\\p{L}\\p{N}]*(${CLOCK})(?![\\d:])(?:\\s*[-–—]\\s*${CLOCK})?(.*)$`, "u");
const TIME_LAST_RE = new RegExp(`^(.*?[^\\d:])(${CLOCK})[^\\p{L}\\p{N}]*$`, "u");
/** What people put between a time and a name. */
const EDGES_RE = /^[\s\-–—:|,)\]>•·~]+|[\s\-–—:|,([<•·~]+$/gu;

/**
 * YouTube makes chapters from a list of times in the description that starts at 0:00, goes up and has
 * at least three.
 */
export function chaptersFromDescription(description: string, duration: number): Chapter[] {
	const chapters: Chapter[] = [];
	for (const raw of description.split(/\r?\n/)) {
		const line = raw.trim();
		const first = TIME_FIRST_RE.exec(line);
		const last = first ? null : TIME_LAST_RE.exec(line);
		const time = first?.[1] ?? last?.[2];
		if (!time) continue;
		const start = time.split(":").reduce((total, part) => total * 60 + Number(part), 0);
		const title = (first?.[2] ?? last?.[1] ?? "").replace(EDGES_RE, "");
		if (chapters.length === 0 && start !== 0) continue;
		// Another list, or the end of this one.
		if (chapters.length > 0 && start <= chapters[chapters.length - 1].start) break;
		if (title && start < duration) chapters.push({ start, title });
	}
	return chapters.length >= 3 ? chapters : [];
}

/** From any source: in order, with a name each, and inside the video. */
export function tidyChapters(chapters: Chapter[], duration: number): Chapter[] {
	return chapters
		.map(({ start, title }) => ({ start, title: title.replace(/\s+/g, " ").trim().slice(0, 200) }))
		.filter(({ start, title }) => title && start >= 0 && start < duration)
		.sort((a, b) => a.start - b.start);
}
