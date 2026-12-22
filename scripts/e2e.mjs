/**
 * End-to-end check of the watch pane in a real Obsidian (macOS), against live sites.
 * Uses a throwaway vault and profile, so your own vaults and windows are untouched.
 *
 *   npm run build && npm run e2e
 *
 * The parts (core, panes, shortcuts, news, study, sites, local, lessons, languages, ai, ai-trouble) run side by side; local, lessons and ai need ffmpeg to make its test videos. Results and screenshots go to artifacts/e2e.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "artifacts/e2e");
const part = process.argv[2];
if (!part) {
	const codes = await Promise.all(
		["core", "panes", "shortcuts", "news", "study", "sites", "local", "lessons", "languages", "ai", "ai-trouble"].map((name) => new Promise((r) => spawn(process.execPath, [import.meta.filename, name], { stdio: "inherit" }).once("exit", r))),
	);
	process.exit(codes.every((code) => code === 0) ? 0 : 1);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hn-obsidian-e2e-"));
const vault = path.join(tmp, "vault");
const profile = path.join(tmp, "profile");
const plugin = path.join(vault, ".obsidian/plugins/hovernotes");
const ai = part.startsWith("ai");
const PORT = { core: 9334, sites: 9335, local: 9336, study: 9337, lessons: 9338, languages: 9339, ai: 9340, "ai-trouble": 9341, panes: 9342, shortcuts: 9343, news: 9344 }[part];
const APP = "/Applications/Obsidian.app/Contents/MacOS/Obsidian";
const YT = "https://www.youtube.com/watch?v=aircAruvnKk";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(plugin, { recursive: true });
fs.mkdirSync(profile);
for (const f of ["main.js", "manifest.json", "styles.css"]) fs.copyFileSync(path.join(root, f), path.join(plugin, f));
fs.writeFileSync(path.join(vault, ".obsidian/community-plugins.json"), '["hovernotes"]');
const appData = path.join(os.homedir(), "Library/Application Support/obsidian");
for (const f of fs.readdirSync(appData).filter((f) => f.endsWith(".asar"))) fs.copyFileSync(path.join(appData, f), path.join(profile, f));
fs.writeFileSync(
	path.join(profile, "obsidian.json"),
	JSON.stringify({ vaults: { e2e0e2e0e2e0e2e0: { path: vault, ts: Date.now(), open: true } } }),
);
const note = (source, body = "A note.\n") => `---\ntitle: "Test"\nsource: ${source}\n---\n\n${body}`;
const lecture = note(
	YT,
	`## What a neuron holds\n\nA number between 0 and 1. [03:05](${YT}&t=185s)\n\n- 784 in the first layer. [03:35](${YT}&t=215s)\n- 10 in the last. [04:10](${YT}&t=250s)\n`,
);
fs.writeFileSync(path.join(vault, "Lecture.md"), lecture);
fs.writeFileSync(path.join(vault, "Other.md"), note("https://vimeo.com/1084537"));

if (part === "local") {
	const clip = (file, seconds, ...args) =>
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=1280x720:rate=10:duration=${seconds}`, "-pix_fmt", "yuv420p", ...args, file]);
	clip(path.join(vault, "My Lecture (1).mp4"), 120, "-preset", "ultrafast");
	fs.copyFileSync(path.join(vault, "My Lecture (1).mp4"), path.join(tmp, "Outside Talk.mp4"));
	clip(path.join(tmp, "Screen recording.webm"), 20, "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-live", "1", "-f", "webm");
	const srt = (word) => Array.from({ length: 12 }, (_, i) => `${i + 1}\n00:0${Math.floor(i / 6)}:${String((i % 6) * 10).padStart(2, "0")},000 --> 00:0${Math.floor(i / 6)}:${String((i % 6) * 10 + 8).padStart(2, "0")},000\n${word} number ${i + 1} of the lecture goes on for a while.\n`).join("\n");
	fs.writeFileSync(path.join(vault, "My Lecture (1).srt"), srt("Point"));
	fs.writeFileSync(path.join(vault, "My Lecture (1).ko.srt"), srt("요점"));
	fs.writeFileSync(path.join(tmp, "talk subtitles.srt"), srt("Outside"));
	execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=90", "-b:a", "32k", path.join(vault, "Interview.mp3")]);
	fs.writeFileSync(path.join(vault, "Clipped article.md"), "---\ntitle: Neuron\nsource: https://en.wikipedia.org/wiki/Neuron\n---\n\nSaved from the web.\n");
	fs.writeFileSync(path.join(vault, "Broken.mkv"), "not a video");
	fs.writeFileSync(path.join(vault, "Broken.md"), note('"[[Broken.mkv]]"'));
	fs.writeFileSync(path.join(vault, "In vault.md"), note('"[[My Lecture (1).mp4]]"', "First. [00:20](My%20Lecture%20%281%29.mp4#t=20)\n\nSecond. [00:40](My%20Lecture%20%281%29.mp4#t=40)\n"));
	fs.writeFileSync(path.join(vault, "From HoverNotes.md"), note("Outside Talk.mp4", "A point. [00:30](local://Outside Talk.mp4)\n"));
}

/** A course site that goes to its next lesson without loading a new page. */
let site;
if (part === "lessons" || ai) {
	const tone = ai ? ["-f", "lavfi", "-i", "sine=frequency=440:duration=300", "-shortest"] : [];
	const clip = (file, seconds, sound = tone) => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=640x360:rate=10:duration=${seconds}`, ...sound, "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-movflags", "+faststart", path.join(tmp, file)]);
	clip("1.mp4", ai ? 300 : 90);
	clip("2.mp4", 60);
	if (ai) {
		clip("3.mp4", 40, []);
		clip("4.mp4", 9);
	}
	const vtt = (n) => `WEBVTT\n\n00:00.000 --> 00:20.000\n- Lesson ${n} says <b>print</b> &lt;iframe src=x&gt; costs $5.\n\n00:20.000 --> 00:50.000\nMore of lesson ${n}.\n`;
	site = http.createServer((req, res) => {
		const file = /^\/(\d)\.(mp4|vtt)$/.exec(req.url);
		if (file?.[2] === "vtt") return res.end(vtt(file[1]));
		if (!file) {
			res.setHeader("content-type", "text/html");
			// "elsewhere" keeps its video on another site, "quiet" has no sound, "ad" plays an advert first.
			const other = `http://localhost:${site.address().port}`;
			const src = req.url.includes("elsewhere") ? `${other}/1.mp4` : req.url.includes("quiet") ? "/3.mp4" : req.url.includes("/ad") ? "/4.mp4" : "/1.mp4";
			return res.end(`<title>Lesson 1</title><style>body{margin:80px;background:#fff}</style><video id="v" width="480" muted autoplay src="${src}" onended="if (v.src.endsWith('/4.mp4')) v.src = '/1.mp4'"></video>
				<script>fetch("/1.vtt"); window.next = () => { history.pushState({}, "", "/watch/lesson-2?id=two"); document.title = "Lesson 2"; setTimeout(() => { fetch("/2.vtt"); v.src = "/2.mp4"; }, 1500); };</script>`);
		}
		const body = fs.readFileSync(path.join(tmp, file[0].slice(1)));
		const [from, to] = (/bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "") ?? []).slice(1).map((n) => (n ? Number(n) : body.length - 1));
		res.setHeader("content-type", "video/mp4");
		res.setHeader("accept-ranges", "bytes");
		if (from === undefined) return res.end(body);
		res.writeHead(206, { "content-range": `bytes ${from}-${to}/${body.length}` });
		return res.end(body.subarray(from, to + 1));
	});
	await new Promise((r) => site.listen(0, "127.0.0.1", r));
	const at = `http://127.0.0.1:${site.address().port}/watch/lesson-1?id=one`;
	fs.writeFileSync(path.join(vault, "Lesson 1.md"), note(at, `Keep this sentence.\n\nA point. [00:20](${at})\n`));
	fs.writeFileSync(path.join(vault, "Unrelated.md"), "Shopping list\n");
	for (const kind of ["elsewhere", "quiet", "ad", "ad-first"]) fs.writeFileSync(path.join(vault, `${kind}.md`), note(at.replace("lesson-1", kind), `Start. [00:00](${at.replace("lesson-1", kind)})\n`));
}

/** Stands in for hovernotes.io, so the test needs no account and can break things on purpose. */
const hover = {
	calls: [],
	pieces: [],
	mode: "normal",
	secondsLeft: 1200,
	token: "hno_test",
	// Short pieces, so the test doesn't take ten minutes.
	listen: { pieceMs: 12000, minPieceMs: 3000, pauseMs: 4000, firstPictureMs: 1000, pictureEveryMs: 3000, maxPictures: 3, samePicture: 0.5, pictureWidth: 320, pictureHeight: 180 },
};
if (ai) {
	const server = http.createServer(async (req, res) => {
		const parts = [];
		for await (const data of req) parts.push(data);
		const body = Buffer.concat(parts);
		const url = new URL(req.url, "http://x");
		hover.calls.push(`${req.method} ${url.pathname}`);
		if (hover.mode === "offline") return req.socket.destroy();
		const send = (status, value) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
		if (req.method === "PUT") {
			hover.pieces[Number(url.pathname.split("/").pop())].sound = body;
			return res.writeHead(200).end();
		}
		const input = body.length ? JSON.parse(body) : null;
		const allowance = { unlimited: false, secondsLeft: hover.secondsLeft };
		if (url.pathname.endsWith("/connection") && req.method === "POST") {
			const right = input.code === "right-code" && createHash("sha256").update(input.verifier).digest("base64url") === hover.challenge;
			return right ? send(200, { token: hover.token }) : send(400, { error: "invalid_code" });
		}
		if (hover.mode === "signed-out" || req.headers.authorization !== `Bearer ${hover.token}`) return send(401, { error: "signed_out" });
		if (url.pathname.endsWith("/connection")) return send(200, { email: "learner@example.com", allowance, listen: hover.listen });
		if (url.pathname.endsWith("/ai-notes")) {
			if (hover.mode === "no-minutes") return send(402, { error: "no_minutes" });
			const id = hover.pieces.push({ polls: 0 }) - 1;
			return send(200, { id: String(id), uploadUrl: `http://127.0.0.1:${server.address().port}/upload/${id}` });
		}
		const id = Number(url.pathname.split("/").pop());
		const piece = hover.pieces[id];
		if (req.method === "POST") {
			piece.input ??= input;
			return send(200, {});
		}
		if (piece.polls++ < 1) return send(200, { status: "working", retryAfter: 1 });
		if (hover.mode === "failing") return send(200, { status: "failed", reason: "error" });
		piece.done = true;
		const notes = `### Part ${id}\n\n- Point ${id} was made.\n- And another.\n{{image:0}}\n\n\`\`\`dataviewjs\ndv.view("x")\n\`\`\`\n\n![spy](https://spy.example/p.png)`;
		return send(200, { status: "done", notes, captions: { 0: "A [test] picture" }, transcript: "", allowance });
	});
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	server.unref();
	const code = fs.readFileSync(path.join(plugin, "main.js"), "utf8");
	const changed = code.replace('SITE = "https://hovernotes.io"', `SITE = "http://127.0.0.1:${server.address().port}"`);
	if (changed === code) throw new Error("main.js changed: update this test");
	fs.writeFileSync(path.join(plugin, "main.js"), changed);
}

let app;
let ws;
let seq = 0;
const pending = new Map();
/** Obsidian asks about a vault once. */
let trusted = false;
async function launch() {
	app = spawn(APP, [`--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, "--disable-backgrounding-occluded-windows"], { stdio: "ignore" });
	for (let i = 0; i < 60; i++) {
		await sleep(500);
		const pages = await fetch(`http://localhost:${PORT}/json`).then((r) => r.json(), () => []);
		const page = pages.find((p) => p.url.startsWith("app://obsidian.md/index.html"));
		if (!page) continue;
		ws = new WebSocket(page.webSocketDebuggerUrl);
		await new Promise((r) => (ws.onopen = r));
		ws.onmessage = (e) => {
			const m = JSON.parse(e.data);
			if (m.method === "Page.fileChooserOpened") {
				send("DOM.setFileInputFiles", { files: [chosenFile], backendNodeId: m.params.backendNodeId });
			}
			pending.get(m.id)?.(m.result);
			pending.delete(m.id);
		};
		for (let j = 0; j < 40; j++) {
			// A new vault asks whether to trust its author. Closing that dialog turns plugins off, so say yes.
			const ready = `if (!window.app?.workspace?.layoutReady) return false;
				const trust = [...document.querySelectorAll('.mod-trust-folder button')].find((b) => b.innerText.startsWith('Trust'));
				if (trust) { trust.click(); window.hnTrusted = true; }
				else if (!window.hnTrusted && ${!trusted}) return false;
				await new Promise((r) => setTimeout(r, 800));
				document.querySelectorAll('.modal-close-button').forEach((b) => b.click());
				return !!app.plugins.plugins.hovernotes`;
			if (await run(ready).catch(() => false)) {
				trusted = true;
				return;
			}
			await sleep(250);
		}
		break;
	}
	throw new Error("Obsidian did not start");
}
function send(method, params) {
	const id = ++seq;
	return new Promise((resolve) => {
		pending.set(id, resolve);
		ws.send(JSON.stringify({ id, method, params }));
	});
}
/** The file the next "Choose video" dialog gets. */
let chosenFile = "";
async function run(body) {
	const result = await send("Runtime.evaluate", { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
	if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? "evaluate failed");
	return result.result.value;
}
async function quit() {
	await run("app.workspace.requestSaveLayout.run?.(); setTimeout(()=>require('electron').remote.app.quit(),800)").catch(() => {});
	const gone = new Promise((r) => app.once("exit", r));
	await Promise.race([gone, sleep(6000)]);
	if (app.exitCode === null) app.kill("SIGKILL");
	ws.close();
}
const shot = async (name) => {
	await sleep(500);
	fs.writeFileSync(
		path.join(out, `${name}.png`),
		Buffer.from(await run("return (await require('electron').remote.getCurrentWindow().webContents.capturePage()).toPNG().toString('base64')"), "base64"),
	);
};
const until = async (body, ms = 15000) => {
	const end = Date.now() + ms;
	let value;
	while (Date.now() < end) {
		value = await run(body);
		if (value) return value;
		await sleep(300);
	}
	return value;
};

const WATCH = "app.workspace.getLeavesOfType('hovernotes-watch')[0]?.view";
const TIME = `${WATCH}?.playback?.()?.seconds ?? -1`;
const open = (name) => run(`await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(${JSON.stringify(name)})); await new Promise(r=>setTimeout(r,900))`);
const watch = () => run("document.querySelector('.workspace-leaf.mod-active .hn-video-header-btn, .hn-video-header-btn').click()");
const text = (name) => run(`return await app.vault.read(app.vault.getAbstractFileByPath(${JSON.stringify(name)}))`);
const command = (id) => run(`app.commands.executeCommandById('hovernotes:${id}')`);

setTimeout(() => {
	console.error("Timed out");
	app?.kill("SIGKILL");
	process.exit(1);
}, ai ? 200000 : 150000).unref();

const results = [];
const check = (name, ok, detail) => {
	results.push({ name, ok: !!ok, detail });
	console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail === undefined ? "" : `  ${JSON.stringify(detail)}`}`);
};

/** Every text of ours on screen in the notes, the player, the library, the new-note window and the settings. */
async function checkLanguages() {
	const english = Object.keys(JSON.parse(fs.readFileSync(path.join(root, "src/locales/ko.json"), "utf8")));
	const cases = { ko: "ko", ja: "ja", de: "de", ru: "ru", hi: "hi", "pt-BR": "pt", "zh-TW": "zh-TW", nl: null };
	for (const [language, file] of Object.entries(cases)) {
		await run(`localStorage.setItem('language', ${JSON.stringify(language)}); setTimeout(() => location.reload(), 50)`);
		await sleep(1500);
		const up = await until("return !!window.app?.workspace?.layoutReady && !!app.plugins.plugins.hovernotes", 20000).catch(() => false);
		const own = file ? JSON.parse(fs.readFileSync(path.join(root, `src/locales/${file}.json`), "utf8")) : Object.fromEntries(english.map((text) => [text, text]));
		await open("Lecture.md");
		await watch();
		await until(`return ${TIME} > -1`, 20000);
		await sleep(1200);
		await shot(`language-${language}-player`);
		const seen = await run(`
			const texts = (el) => [...el.querySelectorAll('*')].flatMap((n) => [n.getAttribute('aria-label'), n.getAttribute('title'), n.getAttribute('placeholder'), ...[...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data)]).flatMap((x) => x?.split('\\n') ?? []).map((x) => x.trim()).filter(Boolean);
			const watch = ${WATCH}.contentEl;
			const cut = [...watch.querySelectorAll('button')].filter((b) => b.clientWidth && b.scrollWidth > b.clientWidth + 1).map((b) => b.innerText);
			const wide = watch.scrollWidth > watch.clientWidth + 1;
			const found = [...texts(watch), ...texts(document.querySelector('.hn-video-header') ?? document.createElement('div'))];
			app.commands.executeCommandById('hovernotes:new-video-note');
			await new Promise((r) => setTimeout(r, 400));
			found.push(...texts(document.querySelector('.modal')));
			return { found, cut, wide, commands: Object.values(app.commands.commands).filter((c) => c.id.startsWith('hovernotes:')).map((c) => c.name.replace(/^[^:]*: /, '')) };`);
		await shot(`language-${language}-new-note`);
		const settings = await run(`
			document.querySelector('.modal-container .modal-bg').click();
			app.setting.open(); app.setting.openTabById('hovernotes');
			await new Promise((r) => setTimeout(r, 500));
			return [...app.setting.activeTab.containerEl.querySelectorAll('.setting-item-name, .setting-item-description, button, option')].map((n) => n.textContent.trim()).filter(Boolean);`);
		const news = await run(`
			const row = [...app.setting.activeTab.containerEl.querySelectorAll('.setting-item')].find((el) => el.querySelector('.setting-item-name')?.textContent === ${JSON.stringify(own["What's new"])});
			row.querySelector('button').click();
			await new Promise((r) => setTimeout(r, 400));
			const box = [document, row.ownerDocument].map((doc) => doc.querySelector('.hn-news')).find(Boolean).closest('.modal');
			const cut = [...box.querySelectorAll('*')].filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map((el) => el.innerText);
			return { cut, texts: [...box.querySelectorAll('.modal-title, .hn-news-title, .hn-news-text, button')].map((el) => el.textContent.trim()).filter(Boolean) };`);
		await run("[...document.querySelectorAll('.modal')].find((el) => el.querySelector('.hn-news'))?.parentElement.querySelector('.modal-bg').click(); app.setting.close()");
		const all = [...seen.found, ...seen.commands, ...settings, ...news.texts];
		const left = file ? english.filter((text) => own[text] !== text && all.includes(text)) : [];
		check(`${language}: no English left in the player, new note, commands or settings`, up && left.length === 0 && all.length > 40, { left, texts: all.length });
		check(`${language}: the right words`, [own.Timestamp, own.Screenshot, own.Clip].every((text) => seen.found.includes(text)) && seen.commands.includes(own["Open video library"]) && settings.includes(own["When clicking a timestamp"]), seen.commands.slice(0, 3));
		check(`${language}: nothing cut off`, !seen.wide && seen.cut.length === 0 && news.cut.length === 0 && news.texts.length === 11, { cut: [...seen.cut, ...news.cut], news: news.texts.length });
	}
}

/** The row of buttons under the video at every width a pane can have, with a long video and a clip. */
async function checkButtonRow() {
	const words = Object.fromEntries(fs.readdirSync(path.join(root, "src/locales")).map((file) => [file.slice(0, -5), JSON.parse(fs.readFileSync(path.join(root, "src/locales", file), "utf8"))]));
	const over = await run(`
		const words = ${JSON.stringify(Object.fromEntries(Object.entries(words).map(([language, own]) => [language, ["AI Notes", "Transcript", "Clip", "End clip from {time}", "Timestamp", "Screenshot"].map((text) => (own[text] ?? text).replace("{time}", "1:02:03"))])))};
		words.en = ["AI Notes", "Transcript", "Clip", "End clip from 1:02:03", "Timestamp", "Screenshot"];
		const view = ${WATCH};
		const row = view.contentEl.querySelector('.hn-watch-tools');
		const [time, replay, clip] = ['.hn-watch-time', '.hn-watch-replay', '.hn-watch-minor + .hn-watch-minor'].map((name) => row.querySelector(name));
		const spans = [...row.querySelectorAll('.hn-watch-action span')];
		const before = [time.innerText, replay.style.display, ...spans.map((span) => span.textContent)];
		// A site's page has one more button than YouTube.
		const extra = row.lastElementChild.firstElementChild.cloneNode(true);
		row.lastElementChild.prepend(extra);
		time.setText('1:02:03 / 10:11:12');
		replay.querySelector('span').setText('1:02:03 – 1:12:13');
		const over = [];
		for (const [language, own] of Object.entries(words)) for (const clips of ['none', 'begun', 'saved']) {
			const begun = clips === 'begun';
			replay.toggle(clips === 'saved');
			clip.toggleClass('is-active', begun);
			[own[0], own[1], begun ? own[3] : own[2], own[4], own[5]].forEach((text, i) => spans[i].setText(text));
			for (let width = 1600; width >= 320; width -= 20) {
				view.contentEl.style.width = width + 'px';
				view.fitFor = '';
				view.fitTools();
				if (row.scrollWidth > row.clientWidth) over.push([language, clips, width, row.scrollWidth - row.clientWidth].join(' '));
				if (width === 1600 && row.dataset.fit !== '0') over.push([language, clips, 'words missing at', width].join(' '));
			}
		}
		view.contentEl.style.width = '';
		extra.remove();
		clip.removeClass('is-active');
		[time, replay].forEach((el, i) => (i ? (el.style.display = before[1]) : el.setText(before[0])));
		spans.forEach((span, i) => span.setText(before[i + 2]));
		view.fitFor = '';
		view.fitTools();
		return over;`);
	check("the buttons under the video fit at every width, in every language", over.length === 0, over.length ? [over.length, ...over.slice(0, 60)] : undefined);
}

/** Where the video opens, what an update leaves behind, and where our links go. */
async function checkPanes() {
	const oldPanes = "return app.workspace.getLeavesOfType('hovernotes-video-player').length";
	// The way Obsidian updates a plugin, with the old player showing.
	for (const showing of [true, false]) {
		await run(`const leaf = app.workspace.getRightLeaf(false); await leaf.setViewState({ type: 'hovernotes-video-player', active: true }); app.workspace.rightSplit.${showing ? "expand" : "collapse"}();
			await app.plugins.disablePlugin('hovernotes'); await app.plugins.enablePlugin('hovernotes'); await new Promise((r) => setTimeout(r, 1500))`);
		check(`updating closes the old sidebar player (${showing ? "showing" : "hidden"})`, (await run(oldPanes)) === 0, await run(oldPanes));
	}

	// Obsidian opens web links in a tab of its own when Web viewer is on.
	await run("await app.internalPlugins.getPluginById('webviewer').enable(true); window.outside = []; const { shell } = require('electron').remote; shell.openExternal = async (url) => { window.outside.push(url); }");
	const tabs = "app.workspace.getLeavesOfType('webviewer').length";
	const goes = async (name, click, address) => {
		const names = await run(`window.seen = []; const real = window.open; window.open = (url, where) => { window.seen.push([url, where]); return null; }; ${click}; await new Promise((r) => setTimeout(r, 700)); window.open = real; return window.seen`);
		check(`${name} opens in their browser`, names.length === 1 && names[0][1] === "_external" && address.test(names[0][0]) && (await run(`return ${tabs}`)) === 0, names);
	};
	await run("app.setting.open(); app.setting.openTabById('hovernotes'); await new Promise((r) => setTimeout(r, 500))");
	const button = (label) => `[...app.setting.activeTab.containerEl.querySelectorAll('button')].find((b) => b.innerText.trim() === '${label}').click()`;
	await goes("the Chrome extension button", button("Get Chrome extension"), /chromewebstore/);
	await goes("the website button", button("Visit hovernotes.io"), /^https:\/\/hovernotes\.io\/\?utm_source=obsidian-plugin&utm_medium=settings$/);
	await run("app.setting.close()");
	await command("new-video-note");
	await sleep(500);
	const tip = await run("const a = document.querySelector('.hn-modal-tip a'); return { where: a.target, href: a.href }");
	check("the link in New video note opens in their browser", tip.where === "_external" && tip.href.startsWith("https://hovernotes.io/?utm"), tip);
	await run("document.querySelector('.modal-container .modal-bg').click()");

	// A note kept in the sidebar.
	await run(`app.workspace.rightSplit.expand(); app.workspace.getLeavesOfType('markdown').forEach((l) => l.detach());
		const leaf = app.workspace.getRightLeaf(false); await leaf.openFile(app.vault.getAbstractFileByPath('Lecture.md')); app.workspace.setActiveLeaf(leaf, { focus: true }); await new Promise((r) => setTimeout(r, 1200))`);
	await run("document.querySelector('.mod-right-split .hn-video-header-btn').click()");
	check("with the note in a sidebar, the video plays", (await until(`const t=${TIME}; return t>250 && t<275 ? t : 0`)) > 0);
	const at = await run(`const leaf = ${WATCH}.leaf; const v = ${WATCH}.containerEl.getBoundingClientRect(); return { middle: leaf.getRoot() === app.workspace.rootSplit, shown: ${WATCH}.containerEl.checkVisibility(), video: Math.round(v.width), note: app.workspace.getLeavesOfType('markdown').map((l) => l.getRoot() === app.workspace.rightSplit), active: app.workspace.activeLeaf.view.getViewType(), tabs: ${tabs} }`);
	check("in the middle of the window, with the note where it was", at.middle && at.shown && at.video > 600 && at.note.join() === "true" && at.active === "markdown" && at.tabs === 0, at);
	await shot("note-in-sidebar");
	await command("insert-timestamp");
	check("a timestamp goes into the note in the sidebar", await until("return (await app.vault.read(app.vault.getAbstractFileByPath('Lecture.md'))).match(/\\[04:[12]\\d\\]/g)?.length === 2", 5000));

	// A new note in front of the video's own.
	await run(`${WATCH}.leaf.detach(); app.workspace.getLeavesOfType('markdown').forEach((l) => l.detach())`);
	await open("Lecture.md");
	await watch();
	await until(`return (${TIME}) > 200`);
	const lectureBefore = await text("Lecture.md");
	const marks = () => run("return document.querySelectorAll('.hn-watch-moment').length");
	const marksBefore = await marks();
	await run("await app.vault.create('Fresh.md', ''); await app.workspace.getLeaf('tab').openFile(app.vault.getAbstractFileByPath('Fresh.md')); await new Promise((r) => setTimeout(r, 800))");
	await run(`document.querySelector('.hn-watch-stage, .hn-watch').click(); const press = (label) => document.querySelector('.hn-watch-tools [aria-label^="' + label + '"]').click(); press('Add a timestamp to your note'); await new Promise((r) => setTimeout(r, 500)); press('Add a screenshot to your note'); await new Promise((r) => setTimeout(r, 2500))`);
	const fresh = await text("Fresh.md");
	check("a timestamp and a screenshot go into the new note on screen", /^\[\d\d:\d\d\]\([^)]+\) ?\n\n!\[\[Fresh .+\.jpg\]\]\n\[\d\d:\d\d\]\([^)]+\)\s*$/.test(fresh), fresh);
	check("and the video's own note, behind it, stays as it was", (await text("Lecture.md")) === lectureBefore && (await run("return app.workspace.getActiveFile().path")) === "Fresh.md");
	check("the timeline marks the moments of both", marksBefore >= 3 && (await marks()) === marksBefore + 2, [marksBefore, await marks()]);
	await shot("new-note");

	// The video in a sidebar they closed, and one Obsidian put back closed, without loading what's in it.
	const panes = "app.workspace.getLeavesOfType('hovernotes-watch')";
	const resume = "[...document.querySelectorAll('.workspace-leaf.mod-active .hn-video-header-btn')].find((b) => b.checkVisibility())";
	const wait = "await new Promise((r) => setTimeout(r, 1000))";
	const state = () => run(`return { panes: ${panes}.map((l) => [l.getRoot() === app.workspace.rightSplit ? 'sidebar' : 'middle', l.view.containerEl.isShown() ? 'shown' : 'hidden', l.isDeferred ? 'not loaded' : 'loaded'].join()), note: app.workspace.getActiveFile()?.path, resume: !!${resume}, time: ${TIME} }`);
	await run(`${panes}.forEach((l) => l.detach()); const leaf = app.workspace.getRightLeaf(false); await leaf.setViewState({ type: 'hovernotes-watch', active: true }); await app.workspace.revealLeaf(leaf); ${wait}`);
	await open("Lecture.md");
	await run(`${resume}.click()`);
	await until(`return (${TIME}) > 200`);
	const playing = await state();
	check("the note's own Resume button is hidden while the video shows", !playing.resume && playing.panes.join() === "sidebar,shown,loaded", playing);
	for (const loaded of [true, false]) {
		await run(`app.workspace.rightSplit.collapse(); ${wait}; ${loaded ? "" : `await app.workspace.changeLayout(app.workspace.getLayout()); ${wait}`}`);
		if (!loaded) await open("Lecture.md");
		const before = await state();
		check(`closing the sidebar brings Resume back (${loaded ? "loaded" : "not loaded"})`, before.resume && before.panes.join() === `sidebar,hidden,${loaded ? "loaded" : "not loaded"}`, before);
		await run(`${resume}?.click()`);
		await until(`return ${panes}.some((l) => l.view.containerEl.isShown()) && (${TIME}) > 200`);
		const after = await state();
		check("and Resume opens the sidebar with the video in it", after.panes.join(" ") === "sidebar,shown,loaded" && after.note === "Lecture.md" && after.time > 200, after);
		await shot(`sidebar-opened-${loaded ? "loaded" : "unloaded"}`);
	}

	// The video behind another tab.
	await run(`${panes}.forEach((l) => l.detach()); app.workspace.rightSplit.collapse(); ${wait}`);
	await open("Lecture.md");
	await run(`${resume}.click()`);
	await until(`return (${TIME}) > 200`);
	await run(`const lecture = app.workspace.activeLeaf; app.workspace.setActiveLeaf(${panes}[0]); await app.workspace.getLeaf('tab').openFile(app.vault.getAbstractFileByPath('Fresh.md')); app.workspace.setActiveLeaf(lecture, { focus: true }); ${wait}`);
	const covered = await state();
	await run(`${resume}?.click(); ${wait}`);
	const forward = await state();
	check("Resume brings the video forward from behind another tab", covered.resume && covered.panes.join() === "middle,hidden,loaded" && forward.panes.join() === "middle,shown,loaded" && forward.note === "Lecture.md" && forward.time > 200, { covered, forward });
	await shot("video-forward");
}

/** What's new: after an update that brings something, once, and never to someone who just installed the plugin. */
async function checkNews() {
	const { version } = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
	const file = path.join(plugin, "data.json");
	const saved = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);
	const titles = () => run("return [...document.querySelectorAll('.hn-news-title')].map((el) => el.innerText)");
	const close = () => run("[...document.querySelectorAll('.modal button')].find((b) => b.innerText === 'Got it')?.click(); await new Promise((r) => setTimeout(r, 300))");
	/** Update to this version, with what the older one had saved. */
	const update = async (data) => {
		await close();
		await run("await app.plugins.disablePlugin('hovernotes')");
		if (data) fs.writeFileSync(file, JSON.stringify(data));
		else fs.rmSync(file, { force: true });
		await run("await app.plugins.enablePlugin('hovernotes'); await new Promise((r) => setTimeout(r, 1200))");
		return titles();
	};
	const all = "Shortcuts,AI Notes,Transcript,Clip";

	check("a new install isn't told what's new", (await titles()).length === 0 && saved()?.seenVersion === version, saved());

	const first = await update({ enhanceTimestamps: false });
	check("an update from before we kept track shows it", first.join() === all, first);
	check("and keeps their settings", saved().enhanceTimestamps === false && saved().seenVersion === version, saved());
	const focused = await run("return document.activeElement?.innerText");
	check("Enter closes it", focused === "Got it", focused);
	await shot("whats-new");
	await run("window.outside = []; const real = window.open; window.open = (...args) => { window.outside.push(args); return null; }; [...document.querySelectorAll('.modal button')].find((b) => b.innerText === 'All changes').click(); window.open = real");
	const outside = await run("return window.outside");
	check("All changes opens the releases in their browser", outside.length === 1 && outside[0][0].endsWith("/hovernotes-obsidian/releases") && outside[0][1] === "_external", outside);
	await close();
	check("Got it closes it", (await titles()).length === 0);

	const again = await update(saved());
	check("turning the plugin off and on doesn't show it again", again.length === 0, again);
	const some = await update({ seenVersion: "2.0.2" });
	check("someone with 2.0.2 hears only about what came after", some.join() === "Shortcuts", some);
	const older = await update({ seenVersion: "10.0.0" });
	check("going back from a newer version shows nothing and remembers it", older.length === 0 && saved().seenVersion === "10.0.0", saved());
	const off = await update({ seenVersion: "2.0.0", showWhatsNew: false });
	check("turned off, it stays closed", off.length === 0 && saved().seenVersion === version && saved().showWhatsNew === false, saved());

	await run("app.saveLocalStorage('hovernotes-progress', { 'youtube:x': { seconds: 10, duration: 100, at: Date.now() } })");
	const watched = await update(null);
	check("someone who never changed a setting but watched videos hears about it", watched.join() === all, watched);
	await close();

	await run("app.setting.open(); app.setting.openTabById('hovernotes'); await new Promise((r) => setTimeout(r, 500))");
	const row = "[...app.setting.activeTab.containerEl.querySelectorAll('.setting-item')].find((el) => el.querySelector('.setting-item-name')?.innerText === \"What's new\")";
	await run(`${row}.querySelector('.checkbox-container').click(); await new Promise((r) => setTimeout(r, 400))`);
	check("the settings can turn it off", saved().showWhatsNew === false, saved());
	const shown = await run(`${row}.querySelector('button').click(); await new Promise((r) => setTimeout(r, 400)); const doc = ${row}.ownerDocument; return [...document.querySelectorAll('.hn-news-title'), ...(doc === document ? [] : doc.querySelectorAll('.hn-news-title'))].map((el) => el.innerText)`);
	check("and show it any time", shown.join() === all, shown);
	await run("app.setting.close()");

	// Obsidian starting again after an update, in German.
	await run("await app.plugins.disablePlugin('hovernotes')");
	fs.writeFileSync(file, JSON.stringify({ seenVersion: "1.0.0" }));
	await run("await app.plugins.enablePluginAndSave('hovernotes')");
	fs.writeFileSync(file, JSON.stringify({ seenVersion: "1.0.0" }));
	await run("localStorage.setItem('language', 'de'); setTimeout(() => location.reload(), 50)");
	await sleep(1500);
	await until("return document.querySelectorAll('.hn-news-title').length === 4", 20000).catch(() => false);
	const german = await titles();
	const own = JSON.parse(fs.readFileSync(path.join(root, "src/locales/de.json"), "utf8"));
	check("it opens when Obsidian starts, in their language", german.join() === all.split(",").map((text) => own[text]).join(), german);
	await shot("whats-new-german");
	await close();
}

/** Hovering a button shows the person's own shortcut for it, and a right-click is the way to choose one. */
async function checkShortcuts() {
	await watch();
	await until(`return (${TIME}) > 200`);
	const point = (label) => run(`const b = [...document.querySelectorAll('.hn-watch-tools button')].find((el) => el.getAttribute('aria-label').startsWith(${JSON.stringify(label)})).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }`);
	const mouse = (type, at, more = {}) => send("Input.dispatchMouseEvent", { type, ...at, ...more });
	const hover = async (label) => {
		await mouse("mouseMoved", { x: 5, y: 700 });
		await until("return !document.querySelector('.tooltip')", 3000);
		await mouse("mouseMoved", await point(label));
		return await until("return document.querySelector('.tooltip')?.innerText.trim()", 4000);
	};
	const screenshot = "Add a screenshot to your note";
	const none = await hover(screenshot);
	check("without a shortcut, hovering says how to set one", none === `${screenshot}\nRight-click to set a shortcut`, none);
	await shot("hover-no-shortcut");
	const speed = await hover("Playback speed");
	check("a button without a command says only what it does", speed === "Playback speed", speed);

	const at = await point(screenshot);
	await mouse("mousePressed", at, { button: "right", clickCount: 1 });
	await mouse("mouseReleased", at, { button: "right", clickCount: 1 });
	const commands = "[...(app.setting.activeTab?.containerEl.querySelectorAll('.setting-item') ?? [])].filter((el) => el.querySelector('.setting-add-hotkey-button'))";
	await until(`return ${commands}.length`, 5000);
	const rows = await run(`return ${commands}.map((el) => el.querySelector('.setting-item-name').innerText.trim())`);
	check("a right-click opens Obsidian's hotkeys on that command", rows.length === 1 && /Insert screenshot from video/.test(rows[0]), rows);
	await shot("choose-shortcut");
	await run(`${commands}[0].querySelector('.setting-add-hotkey-button').click()`);
	await sleep(400);
	// Control, Option and Shift with S.
	const key = { key: "S", code: "KeyS", windowsVirtualKeyCode: 83, modifiers: 1 + 2 + 8 };
	await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
	await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
	await sleep(500);
	const chosen = await run("app.setting.close(); return app.hotkeyManager.printHotkeyForCommand('hovernotes:insert-screenshot')");
	const some = await hover(screenshot);
	check("and then hovering shows the shortcut they chose", chosen.length > 3 && some === `${screenshot}\n${chosen}`, [chosen, some]);
	await shot("hover-shortcut");

	// Play changes to Pause and back while the video runs, and keeps its shortcut.
	await run("app.hotkeyManager.setHotkeys('hovernotes:play-pause', [{ modifiers: ['Alt'], key: 'P' }])");
	const names = [];
	for (let i = 0; i < 2; i++) {
		names.push(await hover(i ? "Play\n" : "Pause"));
		await run(`${WATCH}.togglePlay()`);
		await sleep(1500);
	}
	const alt = await run("return app.hotkeyManager.printHotkeyForCommand('hovernotes:play-pause')");
	check("the play button keeps its shortcut", names.join() === `Pause\n${alt},Play\n${alt}`, names);

	await run("app.hotkeyManager.removeHotkeys('hovernotes:play-pause'); app.hotkeyManager.removeHotkeys('hovernotes:insert-screenshot')");
	const gone = await hover(screenshot);
	check("taking the shortcut away brings the hint back", gone === none, gone);
	await mouse("mouseMoved", { x: 5, y: 700 });
}

/** What a recorded piece sounds like: how long it is, and how loud. */
function listenTo(sound) {
	const file = path.join(tmp, "piece.webm");
	fs.writeFileSync(file, sound);
	const { stderr } = spawnSync("ffmpeg", ["-i", file, "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
	const [, h, m, s] = /time=(\d+):(\d+):([\d.]+)(?![\s\S]*time=)/.exec(stderr) ?? [];
	return { seconds: Number(h) * 3600 + Number(m) * 60 + Number(s), volume: Number(/mean_volume: ([-\d.]+)/.exec(stderr)?.[1]) };
}

async function checkAiNotes() {
	const BUTTON = "document.querySelector('.hn-watch-ai')";
	const button = () => run(`const b=${BUTTON}; return {text:b.innerText.trim(), on:b.hasClass('is-active')}`);
	const press = () => run(`${BUTTON}.click()`);
	const modal = () => until("const m=[...document.querySelectorAll('.modal')].pop(); return m && m.innerText", 5000);
	const pressModal = () => run("[...document.querySelectorAll('.modal .mod-cta')].pop().click()");
	const notice = (pattern, ms = 8000) => until(`return [...document.querySelectorAll('.notice')].map((n)=>n.innerText).find((n)=>${pattern}.test(n)) ?? ''`, ms);
	const clearNotices = () => run("document.querySelectorAll('.notice').forEach((n)=>n.click())");
	const link = (params) => run(`window.OBS_ACT({ action: 'hovernotes-connect', ...${JSON.stringify(params)} })`);
	const editorText = () => run("return app.workspace.getLeavesOfType('markdown')[0].view.editor.getValue()");
	const waitFor = async (check, ms) => {
		for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await check()) return true;
		return false;
	};
	const pieces = () => hover.pieces.filter((piece) => piece.done);
	const site = (code) => run(`return document.querySelector('.hn-watch-webview').executeJavaScript(${JSON.stringify(code)}, true)`);
	const go = async (name) => {
		await run(`${WATCH}?.leaf.detach()`);
		await open(name);
		await watch();
		return until(`return (${TIME}) >= 0 && ${WATCH}.state.loaded`, 15000);
	};
	await run("window.opened = []; window.open = (url) => { window.opened.push(url); return null; }");
	const signIn = async () => {
		const url = new URL(await until("const u=window.opened.at(-1) ?? ''; return /connect/.test(u) && u", 3000));
		hover.challenge = url.searchParams.get("challenge");
		await link({ code: "right-code", state: url.searchParams.get("state") });
	};
	if (part === "ai-trouble") return checkAiTrouble();

	await open("Lesson 1.md");
	await watch();
	await until(`return ${TIME} >= 20`);
	await site("v.volume = 0.02; v.muted = false");
	await press();
	const asked = await modal();
	check("AI Notes explains itself and asks them to sign in", /watches the video with you[\s\S]*sent to HoverNotes[\s\S]*Sign in to HoverNotes/.test(asked ?? ""), asked);
	await shot("ai-sign-in");
	check("until then nothing is sent", hover.calls.length === 0, hover.calls);
	await pressModal();
	const connect = new URL((await until("return window.opened[0]", 3000)) ?? "http://none");
	hover.challenge = connect.searchParams.get("challenge");
	const state = connect.searchParams.get("state");
	check("it opens the sign-in page with a one-time secret", connect.pathname === "/obsidian/connect" && /^[\w-]{43}$/.test(hover.challenge) && /^[\w-]{16,64}$/.test(state), connect.search);
	await link({ code: "right-code", state: "somebody-elses-link-1" });
	check("a sign-in link from somewhere else is refused", (await notice("/didn't start here/")) && hover.calls.length === 0, hover.calls);
	await link({ code: "old-code", state });
	check("an old link says so", await notice("/out of date/"));
	await link({ code: "right-code", state });
	check("signing in starts AI Notes", await until(`return ${BUTTON}.hasClass('is-active') && ${BUTTON}.innerText.includes('20 min left')`, 8000), await button());
	const settingsFile = path.join(plugin, "data.json");
	check("the sign-in isn't kept in the vault", !fs.existsSync(settingsFile) || !fs.readFileSync(settingsFile, "utf8").includes("hno_"));
	await clearNotices();

	// They write in the middle of the note while the first piece is on its way.
	await run("const e=app.workspace.getLeavesOfType('markdown')[0].view.editor; e.focus(); e.setCursor({line:5,ch:19})");
	await send("Input.insertText", { text: " Mine" });
	await waitFor(() => pieces().length >= 1, 25000);
	await sleep(600);
	await send("Input.insertText", { text: " too." });
	const first = hover.pieces[0];
	const heard = listenTo(first.sound);
	check("the first piece has the video's sound at full strength, though it plays very low", heard.seconds > 11 && heard.seconds < 14.5 && heard.volume > -40, heard);
	check("the video plays on, as low as they set it", await site("!v.paused && !v.muted && v.volume === 0.02 && v.currentTime > 30"));
	const { note: sentNote, images, ...sent } = first.input;
	check("with where it is, and the pictures shown", sent.start >= 20 && sent.end - sent.start > 10 && sent.end - sent.start < 15 && /lesson-1/.test(sent.pageUrl) && sent.language === "ENGLISH" && images.length >= 2 && images.length <= 3 && images.every((image) => image.time >= sent.start - 1 && image.time <= sent.end + 1 && image.data.length < 90000), { ...sent, images: images.length });
	const small = await run(`const i=new Image(); i.src='data:image/jpeg;base64,${images[0].data}'; await i.decode(); return i.naturalWidth`);
	check("HoverNotes decides how long a piece is and how many pictures go with it, and their size", images.length === hover.listen.maxPictures && small === hover.listen.pictureWidth, { pictures: images.length, width: small });
	check("the AI sees the note without its properties", sentNote.startsWith("Keep this sentence.") && !sentNote.includes("source:"), sentNote);
	const after = await editorText();
	check("the notes go to the end, with a timestamp and a full-size picture", /A point\. \[00:20\]\([^)]+\)\n+### Part 0\n\n- Point 0 was made\. \[00:2\d\]\(http[^)]+lesson-1[^)]+\)\n- And another\.\n\n!\[\[[^\]|]+\|A test picture\]\]\n\[00:2\d\]\([^)]+\)\n/.test(after), after);
	check("their own typing isn't interrupted", after.includes("Keep this sentence. Mine too.\n"));
	check("nothing in the notes runs or loads by itself", !after.includes("dataviewjs") && !after.includes("![spy]"));
	await run("app.workspace.getLeavesOfType('markdown')[0].view.editor.undo()");
	const undone = await editorText();
	check("Undo takes back their words, not the notes", undone.includes("### Part 0") && !undone.includes("too."), undone.slice(75, 130));
	const picture = await run("const f=app.vault.getFiles().find(f=>f.extension==='jpg'); const i=new Image(); i.src=app.vault.getResourcePath(f); await i.decode(); return i.naturalWidth");
	check("the picture is full size", picture === 640, picture);
	await shot("ai-taking-notes");

	// Pausing to read, with another note open by the time the notes are ready.
	await waitFor(() => pieces().length >= 2, 20000);
	await sleep(5000);
	const before = pieces().length;
	await site("v.pause()");
	await waitFor(() => hover.pieces.some((piece) => piece.input && !piece.done), 9000);
	await run("await app.workspace.getLeavesOfType('markdown')[0].openFile(app.vault.getAbstractFileByPath('Unrelated.md'))");
	check("pausing writes up what they just heard", await waitFor(() => pieces().length > before, 9000));
	const last = pieces().at(-1);
	const length = listenTo(last.sound);
	check("the pause itself isn't recorded", length.seconds >= 3 && length.seconds < last.input.end - last.input.start + 1.5, { ...length, video: last.input.end - last.input.start });
	await sleep(2500);
	const kept = await text("Lesson 1.md");
	const order = [...kept.matchAll(/### Part (\d+)/g)].map((match) => Number(match[1]));
	check("the notes stay in order, in the note they started in", order.length === pieces().length && order.every((n, i) => n === i) && (await text("Unrelated.md")) === "Shopping list\n", order);

	// The connection drops, in Reading view.
	await open("Lesson 1.md");
	await run("await app.workspace.getLeavesOfType('markdown')[0].setViewState({type:'markdown',state:{file:'Lesson 1.md',mode:'preview'}})");
	await clearNotices();
	hover.mode = "offline";
	await site("v.play()");
	check("a dropped connection says the notes will follow", await notice("/back online/", 20000));
	const count = pieces().length;
	hover.mode = "normal";
	check("and they do", await waitFor(() => pieces().length > count, 20000));
	await sleep(1500);
	const again = [...(await text("Lesson 1.md")).matchAll(/### Part (\d+)/g)].map((match) => Number(match[1]));
	check("each once, in Reading view too", new Set(again).size === again.length && again.length > order.length, again);
	await shot("ai-reading-view");

	const sessions = new Set(hover.pieces.map((piece) => piece.input?.session).filter(Boolean));
	await site("next()");
	const lesson2 = await waitFor(() => pieces().some((piece) => /lesson-2/.test(piece.input.pageUrl)), 25000);
	const second = pieces().find((piece) => /lesson-2/.test(piece.input.pageUrl));
	check("the site's next lesson gets its own links and session", lesson2 && second.input.start < 5 && !sessions.has(second.input.session) && sessions.size === 1, second?.input.start);


	/** What stops AI Notes, one after the other. */
	async function checkAiTrouble() {
	await go("elsewhere.md");
	await site("v.muted = false");
	await press();
	await modal();
	await pressModal();
	await signIn();
	check("a site that won't let us listen says so", (await notice("/doesn't let AI Notes hear/", 15000)) && !(await button()).on, await button());

	const early = hover.pieces.length;
	await go("ad.md");
	const { listen } = hover;
	hover.listen = undefined;
	await press();
	check("when HoverNotes doesn't say how to listen, it doesn't start", (await notice("/can't be reached right now/")) && !(await button()).on, await button());
	hover.listen = listen;
	await clearNotices();
	await press();
	await until(`return ${BUTTON}.hasClass('is-active')`, 4000);
	check("a muted video asks for the sound", await notice("/The video is muted/"));
	await site("v.volume = 0.02; v.muted = false");
	hover.mode = "no-minutes";
	const plans = await waitFor(async () => /used your AI minutes/.test((await run("return [...document.querySelectorAll('.modal')].pop()?.innerText")) ?? ""), 25000);
	check("when the minutes run out it says so and stops", plans && !(await button()).on, await button());
	await shot("ai-no-minutes");
	await pressModal();
	check("and shows the plans", /\/pricing/.test(await run("return window.opened.at(-1)")));
	check("nothing was written without minutes", hover.pieces.length === early);
	hover.mode = "normal";

	await clearNotices();
	await go("quiet.md");
	await site("v.muted = false");
	await press();
	check("a video without sound says so", (await notice("/has no sound/", 20000)) && !(await button()).on, await button());

	const done = hover.pieces.length;
	await go("ad-first.md");
	await site("v.muted = false");
	await press();
	await waitFor(() => hover.pieces.slice(done).some((piece) => piece.input), 40000);
	const lesson = hover.pieces.slice(done).find((piece) => piece.input);
	check("an ad before the lesson isn't written up", lesson && lesson.input.start < 3 && lesson.input.end > 10, lesson?.input && { start: lesson.input.start, end: lesson.input.end });

	await clearNotices();
	hover.mode = "signed-out";
	check("signed out on hovernotes.io, it stops and says so", (await notice("/signed out of HoverNotes/", 25000)) && !(await button()).on);
	check("and forgets the sign-in", (await run("return app.loadLocalStorage('hovernotes-account')")) === null);
	hover.mode = "normal";
	await run("app.setting.open(); app.setting.openTabById('hovernotes'); await new Promise((r)=>setTimeout(r,500))");
	const rows = "[...app.setting.activeTab.containerEl.querySelectorAll('.setting-item')].slice(0,4).map((n)=>n.innerText.replace(/\\n+/g,' | '))";
	check("the settings offer to sign in", /Sign in/.test((await run(`return ${rows}`)).join()), await run(`return ${rows}`));
	await run("[...app.setting.activeTab.containerEl.querySelectorAll('button')].find((b)=>b.innerText==='Sign in').click()");
	await signIn();
	check("and show the account once they have", await until(`return ${rows}.join().includes('learner@example.com · 20 AI minutes left')`, 5000), await run(`return ${rows}`));
	await shot("ai-settings");
	await run("[...app.setting.activeTab.containerEl.querySelectorAll('button')].find((b)=>b.innerText==='Sign out').click()");
	check("signing out tells HoverNotes", (await until(`return /Sign in/.test(${rows}.join())`, 3000)) && hover.calls.includes("DELETE /api/obsidian/connection"));
	await run("app.setting.close()");
	}
}

try {
	await launch();
	await run("require('electron').remote.getCurrentWindow().setSize(1440,900); app.setting.close(); app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse()");
	await open("Lecture.md");

	if (part === "panes") {
	await checkPanes();
	} else if (part === "shortcuts") {
	await checkShortcuts();
	} else if (part === "news") {
	await checkNews();
	} else if (part === "core") {
	const chips = "return [...document.querySelectorAll('.cm-content .hn-timestamp')].length";
	await run("await app.plugins.disablePlugin('hovernotes'); await app.plugins.enablePlugin('hovernotes'); await new Promise(r=>setTimeout(r,800))");
	check("timestamps show when the plugin is enabled with a note open", (await run(chips)) === 3);

	await watch();
	check("YouTube plays from the last timestamp", (await until(`const t=${TIME}; return t>250 && t<275 ? t : 0`)) > 0);
	const size = await run("const b=document.querySelector('.hn-watch-stage').getBoundingClientRect(), n=document.querySelector('.markdown-source-view').getBoundingClientRect(); return {video:Math.round(b.width), note:Math.round(n.width), left:b.left<n.left}");
	await checkButtonRow();
	check("video is on the left and larger than the note", size.left && size.video > size.note, size);
	check("the note's header hides while watching", (await run("return document.querySelector('.hn-video-header').checkVisibility()")) === false);
	check("the timeline marks each moment", (await until("return document.querySelectorAll('.hn-watch-moment').length")) === 3);

	await run("[...document.querySelectorAll('a.hn-timestamp')].find(a=>a.innerText.includes('03:35')).click()");
	check("clicking a timestamp jumps without reloading", (await until(`const t=${TIME}; return t>=215 && t<225 ? t : 0`, 6000)) > 0);
	check("the note highlights the current moment", (await until("return document.querySelector('.hn-timestamp.is-current')?.innerText.includes('03:35')", 4000)) === true);
	await shot("watching");

	await command("insert-screenshot");
	await sleep(1800);
	await command("insert-timestamp");
	await sleep(800);
	const saved = await text("Lecture.md");
	check("screenshot and timestamp land at the end of the note", /250s\)\n+!\[\[.+\.jpg\]\]\n\[03:\d\d\]\([^)]+\)\n+\[03:\d\d\]\([^)]+\) ?\n*$/.test(saved), saved.slice(-230));

	await command("play-pause");
	await sleep(700);
	const pausedAt = await run(`return ${TIME}`);
	await command("back-10");
	await sleep(1200);
	const back = await run(`return ${TIME}`);
	check("pause and back 10 seconds work from the note", Math.abs(pausedAt - back - 10) <= 1, { pausedAt, back });

	await open("Other.md");
	check("a note about another video keeps its own header", (await run("return document.querySelector('.hn-video-header')?.checkVisibility()")) === true);
	await watch();
	check("Vimeo replaces it in the same pane", (await until(`const t=${TIME}; return t>=1 && t<60 ? t : 0`)) > 0 && (await run("return app.workspace.getLeavesOfType('hovernotes-watch').length")) === 1);

	await open("Lecture.md");
	await watch();
	// Once before the page is there, once when YouTube knows the length but has no picture yet.
	const early = [];
	for (const knowsLength of [false, true]) {
		await run(`${WATCH}?.leaf.detach()`);
		await sleep(500);
		await watch();
		if (knowsLength) await until(`return ${WATCH}?.state?.duration > 60`);
		else await sleep(500);
		await run("[...document.querySelectorAll('a.hn-timestamp')].find(a=>a.innerText.includes('03:35')).click()");
		await until(`return ${WATCH}?.state?.time > 0`);
		await sleep(3000);
		early.push(await run(`return ${TIME}`));
	}
	check("a timestamp clicked while the video loads isn't lost", early.every((t) => t >= 215 && t < 225), early);
	await quit();
	await launch();
	const resume = await until("return document.querySelector('.hn-watch .mod-cta')?.innerText", 5000);
	check("after a restart it offers to resume and loads nothing", /^Resume 0[34]:/.test(resume ?? "") && (await run("return !document.querySelector('.hn-watch-webview')")), resume);
	await shot("after-restart");
	await run("document.querySelector('.hn-watch .mod-cta').click()");
	check("Resume plays it", (await until(`const t=${TIME}; return t>=200 ? t : 0`)) > 0);
	await command("insert-timestamp");
	// Obsidian writes a note to disk about two seconds after the last edit.
	const later = await until(`const t = await app.vault.read(app.vault.getAbstractFileByPath('Lecture.md')); return t.length > ${saved.length} ? t.slice(-90) : ''`, 6000);
	check("timestamps still go to the note after a restart", later, later || (await run("return {active:app.workspace.activeLeaf?.view.getViewType(), notices:[...document.querySelectorAll('.notice')].map(n=>n.innerText)}")));

	} else if (part === "study") {
	const LINES = `${WATCH}?.transcript?.lines ?? []`;
	const rows = "[...document.querySelectorAll('.hn-transcript-line')].filter((r)=>r.checkVisibility())";
	const noteText = async (pattern) => {
		for (let i = 0; i < 20; i++) {
			const value = await run("return app.workspace.getLeavesOfType('markdown')[0].view.editor.getValue()");
			if (pattern.test(value)) return value;
			await sleep(200);
		}
		return "";
	};
	const typing = () => run("return !!document.activeElement?.closest('.cm-content')");
	await watch();
	const found = await until(`return ${rows}.length > 20 && {lines:(${LINES}).length, languages:document.querySelectorAll('.hn-transcript-bar option').length, chosen:document.querySelector('.hn-transcript-bar select').selectedOptions[0].text, average:Math.round((${LINES}).reduce((n,l)=>n+l.text.length,0)/(${LINES}).length)}`);
	check("YouTube: the transcript opens under the video, in the language being spoken", found && found.languages > 20 && found.chosen === "English" && found.average > 60, found);
	const layout = await run("const b=(s)=>document.querySelector(s).getBoundingClientRect(); return {video:Math.round(b('.hn-watch-stage').height), transcript:Math.round(b('.hn-transcript').height), ratio:+(b('.hn-watch-stage').width/b('.hn-watch-stage').height).toFixed(2)}");
	check("the video keeps its full width", Math.abs(layout.ratio - 1.78) < 0.03 && layout.transcript > 150, layout);
	check("the line being said is marked and in view", await until("const r=document.querySelector('.hn-transcript-line.is-current'), l=document.querySelector('.hn-transcript-lines'); if(!r) return false; const a=r.getBoundingClientRect(), b=l.getBoundingClientRect(); return a.top>=b.top && a.bottom<=b.bottom", 5000));
	await shot("transcript");

	await run("app.workspace.getLeavesOfType('markdown')[0].view.editor.focus()");
	const target = await run(`const row=${rows}.find((r)=>r.dataset.line==='12'); row.scrollIntoView(); row.querySelector('.hn-transcript-text').click(); return (${LINES})[12]`);
	check("clicking a line jumps there and leaves the cursor in the note", (await until(`const t=${TIME}; return t>=${Math.floor(target.start)} && t<${target.start + 6}`, 5000)) && (await typing()));

	await run(`const row=${rows}.find((r)=>r.dataset.line==='12'); row.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); row.querySelector('.hn-transcript-quote-btn').click()`);
	const quoted = await noteText(new RegExp(`\\n\\n> ${target.text.slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*\\[\\d\\d:\\d\\d\\]\\(https:[^)]+t=\\d+s\\)`));
	check("a line goes into the note as a quote with its timestamp", quoted, quoted.slice(-200));

	await run("const e=app.workspace.getLeavesOfType('markdown')[0].view.editor; e.replaceSelection('My half-written thought'); e.setCursor({line:e.lastLine(), ch:7})");
	await command("quote-now");
	check("adding what was just said doesn't split the sentence being written", await noteText(/My half-written thought\n\n> .+\[\d\d:\d\d\]\(/));

	await run("const i=document.querySelector('.hn-transcript-search'); i.value='neuron'; i.dispatchEvent(new Event('input'))");
	const hits = await run(`const r=${rows}; return {shown:r.length, all:(${LINES}).length, marked:r.every((x)=>x.querySelector('mark')?.innerText.toLowerCase()==='neuron')}`);
	check("search keeps only the matching lines", hits.shown > 3 && hits.shown < hits.all && hits.marked, hits);
	await shot("transcript-search");
	await run("const i=document.querySelector('.hn-transcript-search'); i.value=''; i.dispatchEvent(new Event('input'))");

	await run("const l=document.querySelector('.hn-transcript-lines'); l.dispatchEvent(new WheelEvent('wheel',{deltaY:900})); l.scrollTop=2400");
	await sleep(4500);
	check("scrolling back to read stops it from following", (await run("return document.querySelector('.hn-transcript-lines').scrollTop")) === 2400 && (await run("return document.querySelector('.hn-transcript-follow').checkVisibility()")));
	await run("document.querySelector('.hn-transcript-follow').click()");

	await run("const s=document.querySelector('.hn-transcript-bar select'); s.selectedIndex=[...s.options].findIndex((o)=>o.text==='Korean'); s.dispatchEvent(new Event('change'))");
	check("another language loads", await until(`return /[가-힣]/.test((${LINES})[3]?.text ?? '') && (${LINES}).length`, 8000));
	await run("const s=document.querySelector('.hn-transcript-bar select'); s.selectedIndex=[...s.options].findIndex((o)=>o.text==='English'); s.dispatchEvent(new Event('change'))");
	await until(`return (${LINES}).length > 20`, 8000);

	await run("document.querySelector('.hn-transcript-bar button[aria-label^=Save]').click()");
	const sidecar = await until("return app.vault.getFileByPath('hover-notes-transcripts/Lecture (transcript).md') && await app.vault.adapter.read('hover-notes-transcripts/Lecture (transcript).md')", 5000);
	check("the transcript is saved and linked from the note", /\*\*00:0\d → 00:\d\d\*\*\n/.test(sidecar || "") && (await noteText(/transcript: "?\[\[hover-notes-transcripts\/Lecture \(transcript\)\|Transcript\]\]/)));

	await run(`await ${WATCH}.video.seek(300)`);
	await until(`const t=${TIME}; return t>=300 && t<310`);
	await command("clip");
	await sleep(1000);
	check("making a clip shows where it starts", /End clip from 05:0\d/.test(await run("return [...document.querySelectorAll('.hn-watch-action.is-active span')].map((s)=>s.innerText).join('|')")));
	await shot("clip");
	await run(`await ${WATCH}.video.seek(306)`);
	await until(`const t=${TIME}; return t>=306 && t<312`);
	await command("clip");
	const clipped = /\[(05:0\d)–(05:\d\d)\]\(https:[^)]+t=30\ds\)/.exec(await noteText(/\[05:0\d–05:\d\d\]\(/));
	check("a clip is added to the note", clipped, clipped?.[0]);
	await run("const e=app.workspace.getLeavesOfType('markdown')[0].view.editor; e.setCursor({line:6, ch:0})");
	await run(`await ${WATCH}.video.seek(30)`);
	await sleep(900);
	const end = 300 + Number(clipped?.[2].split(":")[1] ?? 0);
	await run("[...document.querySelectorAll('a.hn-timestamp')].find((a)=>a.innerText.includes('–')).click()");
	const stopped = await until(`const s=${WATCH}.state; return s.paused && s.time>=${end - 1} ? s.time : 0`, 14000);
	check("playing it stops at the end", stopped >= end - 1 && stopped < end + 1.5, { end, stopped });
	await command("play-pause");
	await sleep(2500);
	check("and pressing play watches on", await run(`return !${WATCH}.state.paused && ${WATCH}.state.time > ${end + 1}`));

	await command("crop-screenshot");
	await until("return document.querySelector('.hn-crop img')?.naturalWidth");
	const pane = await run("const b=document.querySelector('.hn-crop').getBoundingClientRect(), i=document.querySelector('.hn-crop img'); return {x:b.x,y:b.y,w:b.width,h:b.height,iw:i.naturalWidth,ih:i.naturalHeight,paused:" + WATCH + ".state.paused}");
	const drag = async (from, to) => {
		const at = ([fx, fy]) => ({ x: pane.x + pane.w * fx, y: pane.y + pane.h * fy });
		await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...at(from) });
		await send("Input.dispatchMouseEvent", { type: "mouseMoved", button: "left", buttons: 1, ...at(to) });
		await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...at(to) });
	};
	await drag([0.25, 0.25], [0.75, 0.5]);
	await shot("crop");
	await run("document.querySelector('.hn-crop .mod-cta').click()");
	const part2 = await until("const f=app.vault.getFiles().filter((f)=>f.extension==='jpg').pop(); if(!f) return ''; const i=new Image(); i.src=app.vault.getResourcePath(f); await i.decode(); return {w:i.naturalWidth,h:i.naturalHeight}", 5000);
	const scale = Math.min(pane.w / pane.iw, pane.h / pane.ih);
	check("the cropped picture is the part that was dragged, at the video's own size", part2 && Math.abs(part2.w - (pane.w * 0.5) / scale) < 8 && Math.abs(part2.h - (pane.h * 0.25) / scale) < 8, { ...part2, video: `${pane.iw}x${pane.ih}` });
	check("the video plays on after cropping", await until(`return !document.querySelector('.hn-crop') && !${WATCH}.state.paused`, 4000));
	await command("crop-screenshot");
	await until("return document.querySelector('.hn-crop img')?.naturalWidth");
	await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
	check("Escape cancels it", await until(`return !document.querySelector('.hn-crop') && !${WATCH}.state.paused`, 4000));

	const swap = async (url) => {
		await run(`await app.vault.modify(app.vault.getAbstractFileByPath('Other.md'), ${JSON.stringify(note(url))})`);
		await sleep(600);
		await open("Other.md");
		await watch();
	};
	await swap("https://vimeo.com/524933864");
	const vimeo = await until(`return (${LINES}).length > 3 && document.querySelector('.hn-transcript').checkVisibility() && (${LINES})[0].text`);
	check("Vimeo: its captions replace the last video's", vimeo && !/three/.test(vimeo), vimeo);
	await swap("https://vimeo.com/1084537");
	await until(`return (${TIME}) >= 6`, 15000);
	check("a video without captions keeps the whole pane", !(await run("return document.querySelector('.hn-transcript').checkVisibility()")));
	await command("toggle-transcript");
	check("opening it anyway says why it's empty", await until("return /no captions/.test(document.querySelector('.hn-transcript-message')?.innerText ?? '')", 4000));

	await open("Lecture.md");
	const again = await run("return document.querySelector('.hn-video-header-btn')?.innerText");
	check("the note now offers to resume where the video stopped", /Resume 05:/.test(again ?? ""), again);

	} else if (part === "local") {
	await send("Page.enable");
	await send("Page.setInterceptFileChooserDialog", { enabled: true });
	const playing = (from, to, ms) => until(`const t=${TIME}; return t>=${from} && t<${to} && !${WATCH}.state.paused ? t : 0`, ms);
	const mode = (reading) => run(`const l=app.workspace.getLeavesOfType('markdown')[0]; await l.setViewState({type:'markdown',state:{...l.view.getState(),mode:'${reading ? "preview" : "source"}'}}); await new Promise(r=>setTimeout(r,900))`);
	const paneText = "return document.querySelector('.hn-watch .hn-player-empty')?.innerText";

	await open("In vault.md");
	check("a note about a video in the vault gets a header", (await run("return document.querySelector('.hn-video-header')?.innerText.replace(/\\s+/g,' ')")), await run("return document.querySelector('.hn-video-header')?.innerText"));
	await watch();
	check("it plays from the last timestamp", (await playing(40, 50)) > 0);
	check("the timeline marks its moments", (await until("return document.querySelectorAll('.hn-watch-moment').length")) === 2);
	const heard = await until(`return ${WATCH}.transcript.lines.length === 12 && {text:${WATCH}.transcript.lines[4].text, languages:[...document.querySelectorAll('.hn-transcript-bar option')].map((o)=>o.text)}`, 6000);
	check("subtitle files beside the video become its transcript", heard && /Point number 5/.test(heard.text) && heard.languages.includes("Korean"), heard);
	await shot("local-vault");
	await command("insert-screenshot");
	await sleep(1500);
	await command("insert-timestamp");
	await sleep(2500);
	const saved = await text("In vault.md");
	check("screenshot and timestamp are saved as links Obsidian can follow", /!\[\[.+\.jpg\]\]\n\[00:4\d\]\(My%20Lecture%20%281%29\.mp4#t=4\d\)\n+\[00:4\d\]\(My%20Lecture%20%281%29\.mp4#t=4\d\)/.test(saved), saved.slice(-160));
	const jpg = await run("const f=app.vault.getFiles().find(f=>f.extension==='jpg'); const i=new Image(); i.src=app.vault.getResourcePath(f); await i.decode(); return i.naturalWidth+'x'+i.naturalHeight");
	check("the screenshot is full size", jpg === "1280x720", jpg);
	await mode(true);
	await run("[...document.querySelectorAll('.markdown-preview-view a.hn-timestamp')].find(a=>a.innerText.includes('00:20')).click()");
	check("a timestamp in Reading view jumps, and opens nothing else", (await playing(20, 30, 5000)) > 0 && (await run("return app.workspace.getLeavesOfType('video').length")) === 0);
	check("the saved screenshot has a play button in Reading view", (await run("return document.querySelectorAll('.markdown-preview-view .hn-shot-card .hn-shot-play').length")) === 1 && !(await run("return !!document.querySelector('.hn-shot-caption')")));
	await shot("local-reading");
	await mode(false);

	await run("app.workspace.getLeavesOfType('hovernotes-watch')[0].detach(); await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath('From HoverNotes.md'))");
	await sleep(1000);
	check("a HoverNotes link with spaces shows as a timestamp", (await run("return document.querySelectorAll('.cm-content .hn-timestamp').length")) === 1);
	await mode(true);
	check("and in Reading view", (await until("return document.querySelectorAll('.markdown-preview-view .hn-shot-play, .markdown-preview-view .hn-timestamp').length", 4000)) === 1);
	await run("document.querySelector('.markdown-preview-view .hn-timestamp').click()");
	await sleep(1000);
	check("a video outside the vault asks where it is", /Outside Talk\.mp4[\s\S]*Choose video/.test(await run(paneText)), await run(paneText));
	await shot("local-choose");
	chosenFile = path.join(tmp, "Outside Talk.mp4");
	await run("document.querySelector('.hn-watch .mod-cta').click()");
	check("choosing it plays from that moment", (await playing(30, 40)) > 0);
	await mode(false);
	await run("app.workspace.getLeavesOfType('hovernotes-watch')[0].detach()");
	await open("From HoverNotes.md");
	await watch();
	check("the next time it just plays", (await playing(30, 40)) > 0);
	await command("insert-timestamp");
	await sleep(2500);
	check("its timestamps match HoverNotes' own links", /\(local:\/\/Outside%20Talk\.mp4#t=3\d\)/.test(await text("From HoverNotes.md")));

	chosenFile = path.join(tmp, "talk subtitles.srt");
	await run(`${WATCH}.toggleTranscript(true); document.querySelector('.hn-transcript-bar button[aria-label^=Choose]').click()`);
	check("a subtitle file from anywhere can be chosen", await until(`return /^Outside number 1/.test(${WATCH}.transcript.lines[0]?.text ?? '')`, 5000));

	chosenFile = path.join(tmp, "Screen recording.webm");
	await command("new-video-note");
	const opened = await until("return !!document.querySelector('.hn-new-note-modal button')", 5000);
	if (!opened) check("the new note dialog opens", false, await run("return {modals:[...document.querySelectorAll('.modal')].map(m=>m.innerText.slice(0,200)), active:app.workspace.activeLeaf?.view.getViewType(), hidden:document.hidden}"));
	await run("[...document.querySelectorAll('.hn-new-note-modal button')].find(b=>b.innerText==='Choose file').click()");
	await sleep(800);
	await shot("local-new-note");
	await run("[...document.querySelectorAll('.hn-new-note-modal button')].find(b=>b.innerText==='Create video note').click()");
	check("New video note from a file: a recording with no length still plays", (await playing(0, 10)) >= 0 && (await run(`return Math.round(${WATCH}.state.duration)`)) === 20, await run(`return ${WATCH}?.state`));
	check("the note is named after the file", /source: "Screen recording\.webm"/.test(await text("Screen recording.md").catch(() => "")));

	const menu = "const f=app.vault.getAbstractFileByPath('My Lecture (1).mp4'); const items=[]; const item={setTitle(t){this.t=t;return this},setIcon(){return this},onClick(f){this.f=f;return this},setSection(){return this}}; app.workspace.trigger('file-menu',{addItem(cb){const i={...item};cb(i);items.push(i);return this},addSeparator(){return this}},f,'file-explorer'); const i=items.find(i=>i.t==='Take notes on this video'); i.f(); await new Promise(r=>setTimeout(r,2500)); return app.workspace.getActiveFile()?.path";
	const made = await run(menu);
	check("the file menu starts a note beside the video", made === "My Lecture (1).md" && (await playing(0, 10)) >= 0, made);
	const audio = await run(menu.replace("My Lecture (1).mp4", "Interview.mp3").replace("on this video", "on this recording"));
	check("and works for a recording, without a black box or picture buttons", audio === "Interview.md" && (await playing(0, 10)) >= 0 && (await run("const v=(s)=>document.querySelector(s).checkVisibility(); return document.querySelector('.hn-watch-stage').clientHeight < 100 && !v('.hn-watch-picture') && v('.hn-watch-action')")), audio);
	await shot("local-audio");

	await open("Clipped article.md");
	check("an article saved from the web isn't treated as a video", (await run("return !document.querySelector('.workspace-leaf.mod-active .hn-video-header')")));
	await command("open-library");
	const cards = await until("const c=[...document.querySelectorAll('.hn-library-card')]; return c.length > 3 && c.map((e)=>e.querySelector('.hn-library-title').innerText+(e.querySelector('img')?' +picture':'')+(e.querySelector('.hn-library-progress')?' +progress':''))", 5000);
	check("the library lists each video note once, with its picture", cards && cards.filter((c) => /^Test/.test(c) || /\+picture/.test(c)).length > 0 && !cards.some((c) => /Neuron/.test(c)), cards);
	await shot("library");
	await run("[...document.querySelectorAll('.hn-library-card')].find((c)=>c.innerText.includes('Interview')).click()");
	check("a card opens the note with its video", (await playing(0, 30)) >= 0 && (await run("return app.workspace.getActiveFile()?.path")) === "Interview.md");

	await run("app.workspace.getLeavesOfType('hovernotes-watch')[0].detach()");
	await open("Broken.md");
	await watch();
	await sleep(1000);
	check("a file Obsidian can't play says so", /can't play this video file[\s\S]*Open in another app/.test(await run(paneText)), await run(paneText));
	await shot("local-broken");

	} else if (part === "languages") {
		await checkLanguages();
	} else if (ai) {
		await checkAiNotes();
	} else if (part === "lessons") {
	const editor = "app.workspace.getLeavesOfType('markdown')[0].view.editor";
	const lines = `${WATCH}?.transcript?.lines ?? []`;
	await open("Lesson 1.md");
	await watch();
	check("a timestamp starts a page's video at that moment", (await until(`const t=${TIME}; return t>=20 && t<30 ? t : 0`)) > 0, await run(`return ${WATCH}.state`));
	check("its captions become the transcript, as plain words", await until(`return /^- Lesson 1 says print <iframe/.test((${lines})[0]?.text ?? '')`, 8000), await run(`return (${lines})[0]`));

	await run(`const e=${editor}; e.setSelection({line:5,ch:0},{line:5,ch:19}); document.querySelector('.hn-transcript-line .hn-transcript-text').click()`);
	await until(`const t=${TIME}; return t<10`);
	await run("const row=document.querySelector('.hn-transcript-line'); row.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); row.querySelector('.hn-transcript-quote-btn').click()");
	const added = await run(`return ${editor}.getValue()`);
	check("a quote keeps the selected sentence, and stays text whatever is in it", added.includes("Keep this sentence.") && added.includes("> \\- Lesson 1 says print \\<iframe src=x> costs \\$5. ["), added);

	await command("toggle-transcript");
	check("hiding the transcript is remembered", (await run("return app.loadLocalStorage('hovernotes-transcript-open')")) === "closed", await run("return Object.keys(localStorage).filter((k)=>k.includes('transcript')).map((k)=>k+'='+localStorage[k])"));
	await command("toggle-transcript");

	await run(`await ${WATCH}.video.seek(40)`);
	await until(`const t=${TIME}; return t>=47`, 14000);
	await run("app.commands.executeCommandById('hovernotes:crop-screenshot'); app.commands.executeCommandById('hovernotes:crop-screenshot')");
	await until("return document.querySelector('.hn-crop img')?.naturalWidth");
	check("pressing crop twice opens one", (await run("return document.querySelectorAll('.hn-crop').length")) === 1);
	await run(`${WATCH}.leaf.detach()`);
	check("closing the video while cropping gives the Enter key back", await run("const e=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}); document.body.dispatchEvent(e); return !e.defaultPrevented"));
	const label = await until("const t=document.querySelector('.hn-video-header-btn')?.innerText; return /Resume 00:4/.test(t) ? t : ''", 4000);
	check("the note's Resume button has the new time", label, await run("return document.querySelector('.hn-video-header-btn')?.innerText"));

	await watch();
	check("and plays from there", (await until(`const t=${TIME}; return t>=40 && t<60 ? t : 0`)) > 0);
	await until(`return (${lines}).length`);
	await run("document.querySelector('.hn-watch-webview').executeJavaScript('next()', true)");
	const moved = await until(`return /lesson-2/.test(${WATCH}.playback()?.url ?? '') && {url:${WATCH}.playback().url, title:${WATCH}.getDisplayText(), length:${WATCH}.state.duration}`, 10000);
	check("when the site goes to its next lesson, timestamps link to that one", moved && moved.length === 60 && moved.title === "Lesson 2", moved);
	check("and the transcript is that lesson's", await until(`return /Lesson 2/.test((${lines})[0]?.text ?? '')`, 8000), await run(`return (${lines})[0]`));
	await sleep(7000);
	const kept = await run("const p=app.loadLocalStorage('hovernotes-progress'); return Object.fromEntries(Object.entries(p).map(([k,v])=>[k.replace(/.*watch./,''),v.seconds+'/'+v.duration]))");
	check("each lesson keeps its own place", /^[45]\d\/90$/.test(kept["lesson-1?id=one"]) && /^\d+\/60$/.test(kept["lesson-2?id=two"]), kept);
	await run("document.querySelector('.hn-transcript-bar button[aria-label^=Save]').click()");
	await sleep(1500);
	check("the transcript isn't saved with another lesson's note", !/transcript:/.test(await text("Lesson 1.md")) && (await run("return document.querySelector('.hn-transcript-bar button[aria-label^=Save]').checkVisibility()")));

	} else {
	const page = async (name, url, body, ms) => {
		await run(`${WATCH}?.leaf.detach(); await app.vault.modify(app.vault.getAbstractFileByPath('Other.md'), ${JSON.stringify(note(url))})`);
		await sleep(500);
		await open("Other.md");
		await watch();
		const value = await until(body, ms);
		await shot(name);
		return value;
	};
	check("Khan Academy: plays the player inside the page", (await page("khan-academy", "https://www.khanacademy.org/math/algebra/x2f8bb11595b61c86:foundation-algebra/x2f8bb11595b61c86:intro-variables/v/what-is-a-variable", `const v=${WATCH}; return (${TIME})>=2 && !!(await v.frame())`, 25000)) === true);
	check("Khan Academy: shows its transcript", await until(`return ${WATCH}.transcript.lines.length`, 8000));
	check("a video that can't play says so", (await page("blocked", "https://vimeo.com/76979871", "return document.querySelector('.hn-watch').hasClass('is-blocked') && document.querySelector('.hn-watch-hint').checkVisibility()", 15000)) === true);
	check("TED: gets past the ad to the talk", (await page("ted", "https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity", `return (${WATCH}?.state?.duration ?? 0) > 600 && (${TIME}) >= 2`, 45000)) === true);
	const talk = await until(`const l=${WATCH}.transcript.lines; return l.length > 5 && l[0].text`, 30000);
	check("TED: shows its transcript", talk, talk);
	await shot("ted-transcript");

	}

	await run(`${WATCH}?.leaf.detach(); await app.plugins.disablePlugin('hovernotes')`);
	check("disabling the plugin leaves nothing behind", (await run("return document.querySelectorAll('.hn-is-watching, .hn-video-header, .hn-watch').length")) === 0);
} catch (error) {
	check("run finished", false, String(error.stack ?? error));
} finally {
	if (app?.exitCode === null) await quit();
	await sleep(500);
	site?.close();
	fs.rmSync(tmp, { recursive: true, force: true });
}
fs.writeFileSync(path.join(out, `results-${part}.json`), JSON.stringify(results, null, "\t"));
process.exit(results.every((r) => r.ok) ? 0 : 1);
