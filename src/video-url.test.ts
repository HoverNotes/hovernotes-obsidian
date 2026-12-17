import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	buildTimestampUrl,
	extractTimestampsFromMarkdown,
	formatTimestamp,
	isMeaningfulAltText,
	isTimestampLabel,
	parseTimestampSeconds,
	parseUrlTimeParam,
	parseVideoUrl,
	sanitizeNoteFilename,
} from "./video-url.ts";

describe("timestamp parsing & formatting", () => {
	it("recognizes valid MM:SS and HH:MM:SS timestamp labels only", () => {
		assert.equal(isTimestampLabel("0:05"), true);
		assert.equal(isTimestampLabel("04:12"), true);
		assert.equal(isTimestampLabel("00:04:12"), true);
		assert.equal(isTimestampLabel("1:02:34"), true);

		assert.equal(isTimestampLabel("10:30 talk"), false);
		assert.equal(isTimestampLabel("1:2"), false);
		assert.equal(isTimestampLabel("docs"), false);
		assert.equal(isTimestampLabel(""), false);
	});

	it("parses and formats timestamps accurately", () => {
		assert.equal(parseTimestampSeconds("00:05"), 5);
		assert.equal(parseTimestampSeconds("04:12"), 252);
		assert.equal(parseTimestampSeconds("01:02:05"), 3725);
		assert.equal(parseTimestampSeconds("04:75"), null);

		assert.equal(formatTimestamp(5), "00:05");
		assert.equal(formatTimestamp(252), "04:12");
		assert.equal(formatTimestamp(3725), "1:02:05");
	});

	it("parses URL time query formats", () => {
		assert.equal(parseUrlTimeParam("252"), 252);
		assert.equal(parseUrlTimeParam("252s"), 252);
		assert.equal(parseUrlTimeParam("4m12s"), 252);
		assert.equal(parseUrlTimeParam("1h2m5s"), 3725);
		assert.equal(parseUrlTimeParam("invalid"), null);
	});
});

describe("parseVideoUrl", () => {
	it("parses YouTube watch, youtu.be, shorts, and live URLs into privacy-enhanced embeds", () => {
		const yt1 = parseVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=252s");
		assert.equal(yt1?.platform, "youtube");
		assert.equal(yt1?.seconds, 252);
		assert.equal(
			yt1?.embedUrl,
			"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&enablejsapi=1&start=252",
		);

		const yt2 = parseVideoUrl("https://youtu.be/dQw4w9WgXcQ?t=4m12s");
		assert.equal(yt2?.seconds, 252);
		assert.equal(yt2?.videoKey, "youtube:dQw4w9WgXcQ");

		const ytFallback = parseVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ", 90);
		assert.equal(ytFallback?.seconds, 90);
		assert.ok(ytFallback?.embedUrl?.includes("start=90"));
	});

	it("parses Vimeo URLs into embeddable player URLs", () => {
		const vimeo = parseVideoUrl("https://vimeo.com/123456789#t=1m30s");
		assert.equal(vimeo?.platform, "vimeo");
		assert.equal(vimeo?.seconds, 90);
		assert.equal(vimeo?.embedUrl, "https://player.vimeo.com/video/123456789?autoplay=1&api=1#t=90s");
	});

	it("detects course platforms without forcing broken embeds", () => {
		const udemy = parseVideoUrl("https://www.udemy.com/course/react/learn/lecture/123", 120);
		assert.equal(udemy?.platform, "udemy");
		assert.equal(udemy?.platformLabel, "Udemy");
		assert.equal(udemy?.embedUrl, null);
		assert.equal(udemy?.seconds, 120);

		const coursera = parseVideoUrl("https://www.coursera.org/learn/ml/lecture/abc", 45);
		assert.equal(coursera?.platform, "coursera");
		assert.equal(coursera?.embedUrl, null);
	});

	it("rejects non-http protocols", () => {
		assert.equal(parseVideoUrl("javascript:alert(1)"), null);
		assert.equal(parseVideoUrl("file:///Users/test/video.mp4"), null);
	});
});

describe("isMeaningfulAltText", () => {
	it("filters generic screenshot placeholders and filenames", () => {
		assert.equal(isMeaningfulAltText(""), false);
		assert.equal(isMeaningfulAltText("Screenshot"), false);
		assert.equal(isMeaningfulAltText("Pasted image 20261215.png"), false);
		assert.equal(isMeaningfulAltText("shot-01.png"), false);
		assert.equal(isMeaningfulAltText("Backpropagation computational graph"), true);
	});
});

describe("extractTimestampsFromMarkdown", () => {
	it("extracts timestamps while skipping frontmatter, code blocks, and inline code", () => {
		const md = [
			"---",
			"title: Attention [00:10](https://youtu.be/abc12345678?t=10s)",
			"source: https://youtu.be/abc12345678",
			"---",
			"# Scaled Dot-Product Attention",
			"",
			"Key formula [04:12](https://youtu.be/abc12345678?t=252s) explained.",
			"",
			"![Diagram](shots/attn.png)",
			"[00:05:30](https://youtu.be/abc12345678?t=330s)",
			"",
			"```js",
			'const ignored = "[00:09:00](https://youtu.be/abc12345678?t=540s)";',
			"```",
			"",
			"Inline `[00:10:00](https://youtu.be/abc12345678?t=600s)` ignored.",
		].join("\n");

		const results = extractTimestampsFromMarkdown(md);
		assert.equal(results.length, 2);
		assert.equal(results[0].label, "04:12");
		assert.equal(results[0].seconds, 252);
		assert.equal(results[0].heading, "Scaled Dot-Product Attention");
		assert.equal(results[1].label, "05:30");
		assert.equal(results[1].seconds, 330);
	});
});

describe("buildTimestampUrl & sanitizeNoteFilename", () => {
	it("builds clean timestamped URLs for YouTube and Vimeo", () => {
		assert.equal(
			buildTimestampUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s", 252),
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=252s",
		);
		assert.equal(
			buildTimestampUrl("https://youtu.be/dQw4w9WgXcQ", 75),
			"https://youtu.be/dQw4w9WgXcQ?t=75s",
		);
		assert.equal(
			buildTimestampUrl("https://vimeo.com/123456789", 90),
			"https://vimeo.com/123456789#t=90s",
		);
	});

	it("sanitizes unsafe note filenames cleanly", () => {
		assert.equal(
			sanitizeNoteFilename("Lecture 1: Intro / Overview? [CS224N]"),
			"Lecture 1 Intro Overview CS224N",
		);
		assert.equal(sanitizeNoteFilename("   "), "Video Study Notes");
	});
});
