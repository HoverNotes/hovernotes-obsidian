import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractWikilinkTarget, parseTranscriptSidecar } from "./transcript.ts";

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
