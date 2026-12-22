import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	buildHoverNotesHandoffUrl,
	buildTimestampUrl,
	extractTimestampsFromMarkdown,
	findLatestTimestamp,
	formatMoment,
	formatTimestamp,
	isKnownVideoSource,
	isMeaningfulAltText,
	isTimestampLabel,
	parseMoment,
	parseTimestampSeconds,
	parseUrlTimeParam,
	parseVideoUrl,
	resumePoint,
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
		assert.equal(parseVideoUrl("javascript:alert.mp4"), null);
		assert.equal(parseVideoUrl("ftp://example.com/video.mp4"), null);
		assert.equal(parseVideoUrl("https://"), null);
	});

	it("reads a video file however the note names it", () => {
		const cases: [string, string, string][] = [
			// source, path to look for, link written back into the note
			["My Lecture.mp4", "My Lecture.mp4", "My%20Lecture.mp4"],
			["[[Week 1/My Lecture.mp4]]", "Week 1/My Lecture.mp4", "Week%201/My%20Lecture.mp4"],
			["![[lecture.webm|The talk]]", "lecture.webm", "lecture.webm"],
			["local://My Lecture (1).mp4", "My Lecture (1).mp4", "local://My%20Lecture%20%281%29.mp4"],
			["local://My%20Lecture.mp4#t=252", "My Lecture.mp4", "local://My%20Lecture.mp4"],
			["local://C# basics 100%.mp4", "C# basics 100%.mp4", "local://C%23%20basics%20100%25.mp4"],
			["file:///Users/me/My%20Lecture.mp4", "/Users/me/My Lecture.mp4", "file:///Users/me/My%20Lecture.mp4"],
			["file:///C:/v/a.mp4", "C:/v/a.mp4", "file:///C:/v/a.mp4"],
			["C:\\v\\a b.mp4", "C:\\v\\a b.mp4", "file:///C:/v/a%20b.mp4"],
			["Intro: part 1.mp4", "Intro: part 1.mp4", "Intro:%20part%201.mp4"],
			["강의 1.mp4", "강의 1.mp4", "%EA%B0%95%EC%9D%98%201.mp4"],
		];
		for (const [source, path, link] of cases) {
			const parsed = parseVideoUrl(source);
			assert.equal(parsed?.platform, "local", source);
			assert.equal(parsed?.localPath, path);
			assert.equal(parsed?.originalUrl, link);
		}
		assert.equal(parseVideoUrl("local://a.mp4#t=252")?.seconds, 252);
		assert.equal(parseVideoUrl("a.mp4", 7)?.seconds, 7);
	});

	it("treats every way of naming a file as the same video", () => {
		const keys = ["Lecture.mp4", "[[videos/lecture.mp4]]", "local://LECTURE.mp4", "file:///x/lecture.mp4"].map(
			(source) => parseVideoUrl(source)?.videoKey,
		);
		assert.deepEqual(new Set(keys), new Set(["local:lecture.mp4"]));
	});

	it("ignores sources and links that aren't videos", () => {
		for (const source of ["Lecture notes", "book.pdf", "[[Other note]]", "file:///Users/me/a.txt", "local://"]) {
			assert.equal(parseVideoUrl(source), null, source);
		}
	});

	it("finds timestamps for local videos, spaces and brackets included", () => {
		const found = extractTimestampsFromMarkdown(
			"[04:12](local://My Lecture (1).mp4) and [00:05](videos/a%20b.mp4#t=5), not [10:30](Agenda.md)",
		);
		assert.deepEqual(found.map((item) => item.seconds), [252, 5]);
		assert.equal(buildTimestampUrl(found[0].url, 60), "local://My%20Lecture%20%281%29.mp4#t=60");
	});
});

describe("isMeaningfulAltText", () => {
	it("filters generic screenshot placeholders and filenames", () => {
		assert.equal(isMeaningfulAltText(""), false);
		assert.equal(isMeaningfulAltText("Screenshot"), false);
		assert.equal(isMeaningfulAltText("Pasted image 20261215.png"), false);
		assert.equal(isMeaningfulAltText("shot-01.png"), false);
		assert.equal(isMeaningfulAltText("My Lecture 03-05.jpg"), false);
		assert.equal(isMeaningfulAltText("00:00:05"), false);
		assert.equal(isMeaningfulAltText("Captured video screenshot"), false);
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

describe("buildHoverNotesHandoffUrl & findLatestTimestamp", () => {
	it("builds self-cleaning HoverNotes handoff URLs while preserving platform timestamps", () => {
		assert.equal(
			buildHoverNotesHandoffUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ", {
				seconds: 252,
				docId: "doc_abc12345",
				resume: true,
			}),
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=252s#hn_resume=1&hn_t=252&hn_doc=doc_abc12345",
		);

		// Preserves Vimeo's #t= fragment alongside HoverNotes handoff params
		assert.equal(
			buildHoverNotesHandoffUrl("https://vimeo.com/123456789", {
				seconds: 90,
				docId: "doc_vimeo999",
				resume: true,
			}),
			"https://vimeo.com/123456789#t=90s&hn_resume=1&hn_t=90&hn_doc=doc_vimeo999",
		);

		// Works on non-embeddable platforms like Udemy/Coursera/Canvas without mangling paths
		assert.equal(
			buildHoverNotesHandoffUrl("https://www.udemy.com/course/react/learn/lecture/123", {
				seconds: 760,
				docId: "doc_udemy4200",
				resume: true,
			}),
			"https://www.udemy.com/course/react/learn/lecture/123#hn_resume=1&hn_t=760&hn_doc=doc_udemy4200",
		);
	});

	it("strips duplicate hn_* params and rejects malformed docIds", () => {
		assert.equal(
			buildHoverNotesHandoffUrl(
				"https://www.coursera.org/learn/ml/lecture/abc#section=2&hn_resume=1&hn_t=10&hn_doc=doc_old123",
				{
					seconds: 400,
					docId: "not-a-doc-id",
				},
			),
			"https://www.coursera.org/learn/ml/lecture/abc#section=2&hn_t=400",
		);
	});

	it("returns the furthest timestamp in a note for the resume pill", () => {
		const md = [
			"---",
			"source: https://youtu.be/abc12345678",
			"---",
			"Intro [01:20](https://youtu.be/abc12345678?t=80s)",
			"Deep dive [34:10](https://youtu.be/abc12345678?t=2050s)",
			"Callback [05:00](https://youtu.be/abc12345678?t=300s)",
		].join("\n");

		const latest = findLatestTimestamp(md);
		assert.equal(latest?.label, "34:10");
		assert.equal(latest?.seconds, 2050);
		assert.equal(findLatestTimestamp("# No timestamps here"), null);
	});
});

describe("clips", () => {
	const url = "https://www.youtube.com/watch?v=aircAruvnKk&t=135s";

	it("reads a range with an en dash or a hyphen, and rejects nonsense", () => {
		assert.deepEqual(parseMoment("02:15–04:30"), { seconds: 135, end: 270 });
		assert.deepEqual(parseMoment("1:02:15 - 1:04:30"), { seconds: 3735, end: 3870 });
		assert.deepEqual(parseMoment("02:15"), { seconds: 135, end: null });
		for (const bad of ["04:30–02:15", "02:15–02:15", "1:2–3:4", "02:15–", "10:30-11:00-12:00", ""]) {
			assert.equal(parseMoment(bad), null, bad);
		}
		assert.equal(formatMoment(135, 270), "02:15–04:30");
	});

	it("finds clips in a note, but not a time range that isn't a video link", () => {
		const found = extractTimestampsFromMarkdown(
			`Lunch 10:30-11:00\n\n[10:30-11:00](notes.md)\n\nWatch [02:15–04:30](${url}) again\n`,
		);
		assert.deepEqual(found.map(({ seconds, end, label }) => ({ seconds, end, label })), [
			{ seconds: 135, end: 270, label: "02:15–04:30" },
		]);
	});

	it("writes links that open at the start without this plugin", () => {
		assert.equal(buildTimestampUrl(url, 135, 270), url);
		assert.equal(buildTimestampUrl("[[My Talk.mp4]]", 0, 20), "My%20Talk.mp4#t=0,20");
		assert.equal(parseVideoUrl("My%20Talk.mp4#t=15,20")?.seconds, 15);
	});
});

describe("picking a video up again", () => {
	it("continues where they stopped, unless they had finished", () => {
		assert.equal(resumePoint({ seconds: 700, duration: 1200, at: 0 }, 250), 700);
		assert.equal(resumePoint({ seconds: 1195, duration: 1200, at: 0 }, 250), 250);
		assert.equal(resumePoint({ seconds: 58, duration: 60, at: 0 }, null), null);
		assert.equal(resumePoint({ seconds: 2, duration: 1200, at: 0 }, 250), 250);
		assert.equal(resumePoint(null, null), null);
	});

	it("doesn't take a clipped article for a video", () => {
		const known = (url: string) => isKnownVideoSource(parseVideoUrl(url)!);
		assert.equal(known("https://en.wikipedia.org/wiki/Neuron"), false);
		assert.equal(known("https://notted.com/article"), false);
		for (const url of ["https://youtu.be/aircAruvnKk", "https://www.ted.com/talks/x", "https://www.khanacademy.org/v/x", "https://www.coursera.org/learn/x"]) {
			assert.equal(known(url), true, url);
		}
	});
});

describe("telling lessons on one site apart", () => {
	const key = (url: string) => parseVideoUrl(url)?.videoKey;

	it("uses the part of the address that names the video", () => {
		assert.notEqual(key("https://uni.hosted.panopto.com/Panopto/Pages/Viewer.aspx?id=aaa"), key("https://uni.hosted.panopto.com/Panopto/Pages/Viewer.aspx?id=bbb"));
		assert.notEqual(key("https://www.bilibili.com/video/BV1x?p=1"), key("https://www.bilibili.com/video/BV1x?p=2"));
	});

	it("ignores the time and tracking", () => {
		const plain = key("https://www.ted.com/talks/x");
		for (const extra of ["?t=30", "?utm_source=a&utm_medium=b", "?fbclid=1", "?language=en", "?referrer=playlist", "?start=4#t=9"]) {
			assert.equal(key(`https://www.ted.com/talks/x${extra}`), plain, extra);
		}
	});
});
