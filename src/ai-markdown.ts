/** What the AI wrote, made fit for the learner's note. A video can try to steer it, so nothing it writes is trusted. */
import { MOMENT_LINK_SOURCE } from "./video-url.ts";

/** Plugins run blocks by their language ("dataviewjs"), so only real languages keep theirs. */
const LANGUAGES = new Set(
	("apache asm assembly awk bash basic bat c c# c++ clojure cmake cmd cobol cpp cs csharp css csv cuda cypher dart diff docker " +
		"dockerfile elixir elm erlang f# fortran fsharp gdscript git glsl go golang gradle graphql groovy haskell hcl hlsl html http ini " +
		"java javascript js json json5 jsonc jsx julia kotlin kt latex less lisp lua makefile markdown math mathematica matlab md " +
		"mermaid mysql nasm nginx nix objc objective-c ocaml octave pascal perl php plaintext plpgsql postgresql powershell prolog " +
		"properties proto protobuf ps1 pseudocode py python r racket rb regex rs ruby rust sas sass scala scheme scss sh shell " +
		"solidity sparql sql svelte swift systemverilog tcl terraform tex text toml ts tsx txt typescript vb verilog vhdl vim vue " +
		"wasm x86asm xml yaml yml zig zsh").split(" "),
);

const FENCE_RE = /^((?:\s|>|[-*+]\s|\d+[.)]\s)*)(`{3,}|~{3,})(.*)$/;
/** Code between backticks (or a stray run of them), and formulas: `$x$` but not "$5 and $10". */
const CODE_OR_MATH_RE =
	/(`+)(?!`)(?:(?:[^`]|[^`](?:(?!\n[ \t]*\n)[\s\S])*?[^`])\1(?!`))?|\$\$[\s\S]*?\$\$|\$(?!\s)[^$\n]*[^\s$]\$(?!\d)/g;
const MARKER_RE = /\{\{image:(\d+)(?:\|[^{}]*)?\}\}/g;
/** Tags that load something, take clicks or change the page. */
const TAG_RE =
	/<(?=\/?(?:a|audio|base|button|embed|form|frame|iframe|image|img|input|link|meta|object|picture|script|source|style|svg|template|textarea|track|video|webview)\b)/gi;

interface Block {
	code: boolean;
	lines: string[];
}

function splitBlocks(text: string): Block[] {
	const blocks: Block[] = [];
	let fence: { mark: string; quoted: boolean; indent: number } | null = null;
	const add = (code: boolean, line: string, fresh = false): void => {
		const last = blocks[blocks.length - 1];
		if (last?.code === code && !fresh) last.lines.push(line);
		else blocks.push({ code, lines: [line] });
	};
	for (const line of text.split("\n")) {
		const found = FENCE_RE.exec(line);
		if (fence) {
			// A block inside a quote or a list ends with it, closed or not.
			const left =
				(fence.quoted && !/^\s*>/.test(line)) || (fence.indent > 0 && !!line.trim() && line.search(/\S/) < fence.indent);
			if (!left) {
				add(true, line);
				if (found && found[2].startsWith(fence.mark) && !found[3].trim()) fence = null;
				continue;
			}
			fence = null;
		}
		if (!found || (found[2][0] === "`" && found[3].includes("`"))) {
			add(false, line);
			continue;
		}
		const [, before, mark, info] = found;
		const language = info.trim().split(/[\s{,:]/)[0];
		add(true, `${before}${mark}${LANGUAGES.has(language.toLowerCase()) ? language : ""}`, true);
		fence = { mark, quoted: before.includes(">"), indent: /[-*+.)]/.test(before) ? before.length : 0 };
	}
	return blocks;
}

function cleanText(text: string): string {
	const words = (part: string): string =>
		part
			.replace(TAG_RE, "&lt;")
			.replace(/<(?=(?!https?:|mailto:)[a-z][a-z0-9+.-]+:)/gi, "&lt;")
			.replace(/<%/g, "< %")
			.replace(/!(?=\[(?:\[|[^\]]*\]\s?[([]))/g, "")
			.replace(/\]\(\s*<?(?!https?:|#)[a-z][a-z0-9+.-]*:[^)]*\)/gi, "]")
			.replace(/(^|\s)#(?=[\p{L}\p{N}_/-]*\p{L})/gu, "$1\\#")
			// The AI's own labels, "**[Why use it?]**", would look like links.
			.replace(/\*\*\[([^[\]\n]+)\]\*\*/g, "**$1**");
	let out = "";
	let at = 0;
	for (const match of text.matchAll(CODE_OR_MATH_RE)) {
		out += words(text.slice(at, match.index));
		out += match[0].replace(/^(`+\s*)\$=/, "$1$ =");
		at = match.index + match[0].length;
	}
	return out + words(text.slice(at));
}

export function cleanNotes(notes: string): string {
	return splitBlocks(notes.replace(/\r\n?/g, "\n").replace(/^(?:\s*---+[ \t]*\n)+/, ""))
		.map((block) => (block.code ? block.lines.join("\n") : cleanText(block.lines.join("\n"))))
		.join("\n")
		.replace(/^(?:[ \t]*\n)+/, "")
		.trimEnd();
}

/** Which of the pictures we sent (0 to `count` - 1) the AI put in the notes. */
export function pictureNumbers(notes: string, count: number): number[] {
	return [...new Set([...notes.matchAll(MARKER_RE)].map((match) => Number(match[1])))].filter((n) => n < count);
}

/** Put each picture where the AI marked it, on lines of its own, and drop the marks without a picture. */
export function placePictures(notes: string, pictures: Record<number, string>): string {
	const left = { ...pictures };
	const out: string[] = [];
	const gap = (): void => {
		if (out.length && out[out.length - 1].trim()) out.push("");
	};
	let skipBlank = false;
	for (const line of notes.split("\n")) {
		const numbers = [...line.matchAll(MARKER_RE)].map((match) => Number(match[1]));
		if (!numbers.length) {
			if (!skipBlank || line.trim()) out.push(line);
			skipBlank = false;
			continue;
		}
		const rest = line.replace(MARKER_RE, "");
		if (rest.trim()) out.push(rest);
		const indent = /^\s*/.exec(line)?.[0] ?? "";
		let placed = !rest.trim();
		for (const n of numbers) {
			if (!left[n]) continue;
			gap();
			out.push(...left[n].split("\n").map((row) => indent + row));
			delete left[n];
			placed = true;
		}
		if (placed) {
			gap();
			skipBlank = true;
		}
	}
	return out.join("\n").trim();
}

/** The first plain sentence gets the moment these notes start at. */
export function addTimestamp(notes: string, link: string): string {
	const blocks = splitBlocks(notes);
	let math = false;
	for (const { code, lines } of blocks) {
		if (code) continue;
		for (const [i, line] of lines.entries()) {
			const formula = line.split("$$").length % 2 === 0;
			const inside = math || line.trim().startsWith("$$");
			if (formula) math = !math;
			if (inside || !line.trim() || /^\s*(?:#{1,6}\s|\||>|<|---|\*\*\*|\{\{image:)/.test(line)) continue;
			lines[i] = `${line.trimEnd()} ${link}`;
			return blocks.flatMap((block) => block.lines).join("\n");
		}
	}
	const lines = notes.split("\n");
	const after = /^#{1,6}\s/.test(lines[0]) ? 1 : 0;
	const rest = lines.slice(after).join("\n").trimStart();
	return [...lines.slice(0, after), link, rest].filter(Boolean).join("\n\n");
}

/** What the AI gets to see of the note, so it carries on from there instead of repeating it. */
export function noteForAi(note: string): string {
	return note
		.replace(/^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/, "")
		.replace(/!\[\[[^\]|]*(?:\|([^\]]*))?\]\]/g, (_, caption?: string) => (caption ? `![${caption}]` : ""))
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, caption: string) => (caption ? `![${caption}]` : ""))
		.replace(new RegExp(` ?${MOMENT_LINK_SOURCE}`, "g"), "")
		.replace(/^[ \t]+$/gm, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** The kind of id the server uses: the time, then chance, in 26 letters and digits. */
export function makeId(): string {
	const digits = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
	let time = Date.now();
	let id = "";
	for (let i = 0; i < 10; i++) {
		id = digits[time % 32] + id;
		time = Math.floor(time / 32);
	}
	return id + Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => digits[byte % 32]).join("");
}
