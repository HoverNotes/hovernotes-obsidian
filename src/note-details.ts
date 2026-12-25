import { findNoteVideo, parseVideoUrl } from "./video-url";

/** What a video note says about its video, in the same words as the HoverNotes browser extension. */
export interface NoteDetails {
	title?: string;
	author?: string;
	source: string;
	/** YYYY-MM-DD */
	created?: string;
	tags?: string[];
}

const PROPERTIES = /^---[ \t]*(\r?\n)(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|$)/;

/** Where they are: in Korea, it's still yesterday in UTC until nine in the morning. */
export function today(now = new Date()): string {
	return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function videoTags(source: string): string[] {
	if (!/^https?:/i.test(source)) return ["hover-notes", "local-video"];
	const parts = new URL(source).hostname.replace(/^www\./, "").split(".");
	const site = parts[Math.max(0, parts.length - 2)];
	// Obsidian doesn't take a number for a tag.
	return /^\d+$/.test(site) ? ["hover-notes"] : ["hover-notes", site];
}

function linesFor({ title, author, source, created, tags }: NoteDetails, property: string): [name: string, line: string][] {
	const lines: [string, string][] = [];
	if (title) lines.push(["title", `title: ${JSON.stringify(title)}`]);
	if (author) lines.push(["author", `author: ${JSON.stringify(author)}`]);
	lines.push([property, `${property}: ${/^https?:\/\/\S+$/i.test(source) ? source : JSON.stringify(source)}`]);
	if (created) lines.push(["created", `created: ${JSON.stringify(created)}`]);
	if (tags?.length) lines.push(["tags", ["tags:", ...tags.map((tag) => `  - ${tag}`)].join("\n")]);
	return lines;
}

/** The new start of the note and how much of the old one it replaces, or null when there is nothing to add. */
export function addDetails(note: string, details: NoteDetails, property = "source"): { text: string; length: number } | null {
	const found = PROPERTIES.exec(note);
	if (!found) return { text: `---\n${linesFor(details, property).map(([, line]) => `${line}\n`).join("")}---\n\n`, length: 0 };
	const [block, newline, own = ""] = found;
	const lines = own ? own.split(/\r?\n/) : [];
	let changed = false;
	for (const [name, line] of linesFor(details, property)) {
		const at = lines.findIndex((text) => text.toLowerCase().startsWith(`${name}:`));
		if (at < 0) lines.push(line);
		// Empty, and not the start of a list.
		else if (/:\s*$/.test(lines[at]) && !/^(?:\s|-)/.test(lines[at + 1] ?? "")) lines[at] = line;
		else continue;
		changed = true;
	}
	if (!changed) return null;
	const end = block.slice(block.lastIndexOf("---"));
	return { text: ["---", ...lines, end].join("\n").replace(/\r?\n/g, newline), length: block.length };
}

/** It has a video, or a `source` of another kind that isn't ours to change. */
export function saysItsVideo(properties: Record<string, unknown> | null | undefined): boolean {
	return findNoteVideo(properties ?? undefined) !== null || [properties?.source].flat().some((value) => value !== undefined && value !== null && value !== "");
}

/** Nothing of theirs in it yet: at most the note's own name as a heading, or a link to this video. */
export function isNewNote(note: string, name: string, videoKey: string): boolean {
	const body = note.replace(PROPERTIES, "").trim();
	const rest = body.startsWith(`# ${name}`) ? body.slice(name.length + 2).trim() : body;
	const link = /^(?:!?\[[^\]\n]*\]\((\S+)\)|<?(https?:\/\/[^\s>]+)>?|!?(\[\[[^\]\n]+\]\]))$/.exec(rest);
	return !rest || (!!link && parseVideoUrl(link[1] ?? link[2] ?? link[3])?.videoKey === videoKey);
}
