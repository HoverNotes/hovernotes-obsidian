import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractWikilinkTarget, parseTranscriptSidecar, buildTranscriptSidecar, escapeMarkdown, unescapeMarkdown } from "./transcript.ts";

describe("extractWikilinkTarget", () => {
	it("parses aliased wikilinks, plain wikilinks, and direct paths", () => {
		assert.equal(
			extractWikilinkTarget(
				"[[hover-notes-transcripts/Lecture 1 (transcript)|Transcript]]",
			),
			"hover-notes-transcripts/Lecture 1 (transcript)",
		);
		assert.equal(
			extractWikilinkTarget("[[Lecture 1 (transcript)#section]]"),
			"Lecture 1 (transcript)",
		);
		assert.equal(
			extractWikilinkTarget("hover-notes-transcripts/Lecture 1 (transcript).md"),
			"hover-notes-transcripts/Lecture 1 (transcript).md",
		);
		assert.equal(extractWikilinkTarget(null), null);
		assert.equal(extractWikilinkTarget(""), null);
	});
});

describe("parseTranscriptSidecar", () => {
	it("parses HoverNotes v2 ranged segments, multi-line text, and stops at user sections", () => {
		const md = [
			"---",
			'title: "Transformers (Transcript)"',
			"hovernotes-transcript-of: doc_abc12345",
			"---",
			"",
			"# Transformers (Transcript)",
			"",
			"**0:00 → 0:42**",
			"Today we derive scaled dot-product attention",
			"from first principles.",
			"",
			"**0:42 → 1:15**",
			"_No speech detected_",
			"",
			"**1:02:05 → 1:03:00**",
			"Divide by the square root of d_k so gradients stay well-scaled.",
			"",
			"## My Personal Thoughts",
			"",
			"**9:99 → 10:00**",
			"This user section should not be parsed as transcript.",
		].join("\n");

		const segments = parseTranscriptSidecar(md);
		assert.equal(segments.length, 2);

		assert.equal(segments[0].startSeconds, 0);
		assert.equal(segments[0].endSeconds, 42);
		assert.equal(segments[0].label, "00:00");
		assert.equal(
			segments[0].text,
			"Today we derive scaled dot-product attention from first principles.",
		);

		assert.equal(segments[1].startSeconds, 3725);
		assert.equal(segments[1].endSeconds, 3780);
		assert.equal(segments[1].label, "1:02:05");
		assert.equal(
			segments[1].text,
			"Divide by the square root of d_k so gradients stay well-scaled.",
		);
	});

	it("handles legacy HoverNotes v1 segment markers and 3-digit minutes", () => {
		const md = [
			"%% hn:segment id=1 %%",
			"**120:05 -> 121:00**",
			"Wrapping up the two-hour lecture.",
			"<!-- hn:segment end -->",
			"---",
			"Footer notes after horizontal rule.",
		].join("\n");

		const segments = parseTranscriptSidecar(md);
		assert.equal(segments.length, 1);
		assert.equal(segments[0].startSeconds, 7205);
		assert.equal(segments[0].endSeconds, 7260);
		assert.equal(segments[0].label, "2:00:05");
		assert.equal(segments[0].text, "Wrapping up the two-hour lecture.");
	});
});

describe("buildTranscriptSidecar", () => {
	it("writes a transcript the plugin and HoverNotes can read back", () => {
		const lines = [
			{ start: 4.2, end: 9.9, text: "This is a three." },
			{ start: 3723, end: 3723, text: "The end." },
		];
		const back = parseTranscriptSidecar(buildTranscriptSidecar("Networks", lines));
		assert.deepEqual(back.map(({ startSeconds, text }) => [startSeconds, text]), [[4, "This is a three."], [3723, "The end."]]);
	});
});

describe("escapeMarkdown", () => {
	const odd = ["- Hello", "## Not a heading", "1. First", "a <iframe src=x> tag", "![](https://x.test/a.png)", "$5 and $10", "%%hidden%%", "#1 fan of #python", "a_b * c \\ d", "---"];

	it("keeps caption text as text, and gives it back unchanged", () => {
		for (const text of odd) assert.equal(unescapeMarkdown(escapeMarkdown(text)), text);
		assert.equal(escapeMarkdown("Plain words, 3.5 of them - fine."), "Plain words, 3.5 of them - fine.");
		assert.equal(escapeMarkdown("<iframe>"), "\\<iframe>");
	});

	it("saves and reads back lines that look like Markdown", () => {
		const lines = odd.map((text, i) => ({ start: i * 5, end: i * 5 + 4, text }));
		assert.deepEqual(parseTranscriptSidecar(buildTranscriptSidecar("Odd", lines)).map(({ text }) => text), odd);
	});
});
