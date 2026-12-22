import assert from "node:assert/strict";
import { test } from "node:test";
import { lineAt, parseCaptions, preferredTrack, readableLines } from "./captions.ts";

const read = (text: string) => readableLines(parseCaptions(text));

test("WebVTT: tags, entities, settings and cue names don't show", () => {
	const lines = read(`WEBVTT

NOTE a comment

intro
00:01.000 --> 00:03.500 align:start position:0%
<v Ada><c.yellow>Tom &amp; Ann</c>&#39;s idea

1:02:03.250 --> 1:02:05.000
{\\an8}Later.
`);
	assert.deepEqual(lines, [
		{ start: 1, end: 3.5, text: "Tom & Ann's idea" },
		{ start: 3723.25, end: 3725, text: "Later." },
	]);
});

test("SRT: commas, Windows line endings, a BOM and missing blank lines", () => {
	const lines = read("\ufeff1\r\n00:00:01,000 --> 00:00:02,000\r\nIt was 42\r\nin total here, all of it, counted twice.\r\n2\r\n00:00:02,000 --> 00:00:04,000\r\nNext one.\r\n");
	assert.deepEqual(lines.map((l) => l.text), ["It was 42 in total here, all of it, counted twice.", "Next one."]);
});

test("ASS: styles and line breaks are removed, commas in the text stay", () => {
	const lines = read("[Script Info]\nTitle: x\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\i1}Well, yes{\\i0}\\Nand no");
	assert.deepEqual(lines, [{ start: 1.5, end: 3, text: "Well, yes and no" }]);
});

test("YouTube's auto-generated captions become readable lines, without overlap", () => {
	const words = "this is a three it is sloppily written and rendered at an extremely low resolution of 28 by 28 pixels but your brain has no trouble recognizing it as a three".split(" ");
	const events: object[] = [{ tStartMs: 0, dDurationMs: 9000 }];
	for (let i = 0; i < words.length; i += 5) {
		events.push({ tStartMs: i * 400, dDurationMs: 4000, segs: words.slice(i, i + 5).map((w) => ({ utf8: `${w} ` })) });
		events.push({ tStartMs: i * 400 + 1990, dDurationMs: 2000, aAppend: 1, segs: [{ utf8: "\n" }] });
	}
	const lines = read(JSON.stringify({ events }));
	assert.equal(lines.map((l) => l.text).join(" "), words.join(" "));
	assert.ok(lines.length <= 3 && lines[0].text.length > 60, JSON.stringify(lines));
	for (let i = 1; i < lines.length; i++) assert.ok(lines[i - 1].end <= lines[i].start);
});

test("rolling captions don't repeat", () => {
	const lines = read("WEBVTT\n\n00:00.000 --> 00:02.000\nso today we are\n\n00:02.000 --> 00:04.000\nso today we are going to look\n\n00:04.000 --> 00:06.000\nwe are going to look at cells");
	assert.equal(lines.map((l) => l.text).join(" "), "so today we are going to look at cells");
});

test("Chinese and Japanese join without spaces, Korean with them", () => {
	const two = (a: string, b: string) => read(`WEBVTT\n\n00:00.000 --> 00:01.000\n${a}\n\n00:01.000 --> 00:02.000\n${b}`)[0].text;
	assert.equal(two("神经网络", "是什么"), "神经网络是什么");
	assert.equal(two("これは", "三です"), "これは三です");
	assert.equal(two("이것은", "숫자"), "이것은 숫자");
});

test("a line ends with its sentence, even in the middle of a cue", () => {
	const lines = read("WEBVTT\n\n00:00.000 --> 00:04.000\nactivations from one layer bring about activations in the next\n\n00:04.000 --> 00:08.000\nlayer. It's meant to be like Dr. Hebb's idea of neurons.");
	assert.deepEqual(lines.map((l) => l.text), [
		"activations from one layer bring about activations in the next layer.",
		"It's meant to be like Dr. Hebb's idea of neurons.",
	]);
	assert.ok(lines[1].start > 4 && lines[1].start < 5.5, String(lines[1].start));
});

test("a pause starts a new line, and nonsense gives nothing", () => {
	assert.equal(read("WEBVTT\n\n00:00.000 --> 00:01.000\none\n\n00:09.000 --> 00:10.000\ntwo").length, 2);
	for (const bad of ["", "{", "<html>404</html>", "WEBVTT"]) assert.deepEqual(read(bad), []);
});

test("finds the line being said", () => {
	const lines = [{ start: 5, end: 7, text: "a" }, { start: 10, end: 12, text: "b" }];
	assert.deepEqual([0, 5, 8, 10, 99].map((t) => lineAt(lines, t)), [-1, 0, 0, 1, 1]);
});

test("picks the spoken language, a person's captions first, unless another was chosen", () => {
	const tracks = [
		{ id: "0", label: "Arabic", lang: "ar" },
		{ id: "1", label: "English", lang: "en" },
		{ id: "2", label: "English (auto-generated)", lang: "en", auto: true },
		{ id: "3", label: "Korean", lang: "ko" },
	];
	assert.equal(preferredTrack(tracks, null, "ko")?.id, "1");
	assert.equal(preferredTrack(tracks, "ko", "en")?.id, "3");
	assert.equal(preferredTrack(tracks, "fr", "ko")?.id, "1");
	assert.equal(preferredTrack([tracks[0]], null, "en")?.id, "0");
	assert.equal(preferredTrack([tracks[3], { id: "4", label: "Subtitles", lang: "" }], null, "en")?.id, "4");
	assert.equal(preferredTrack([], null, "en"), null);
});
