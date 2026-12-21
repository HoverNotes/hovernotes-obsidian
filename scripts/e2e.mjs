/**
 * End-to-end check of the watch pane in a real Obsidian (macOS), against live sites.
 * Uses a throwaway vault and profile, so your own vaults and windows are untouched.
 *
 *   npm run build && npm run e2e
 *
 * The three parts (core, sites, local) run side by side; local needs ffmpeg to make its test videos. Results and screenshots go to artifacts/e2e.
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "artifacts/e2e");
const part = process.argv[2];
if (!part) {
	const codes = await Promise.all(
		["core", "sites", "local"].map((name) => new Promise((r) => spawn(process.execPath, [import.meta.filename, name], { stdio: "inherit" }).once("exit", r))),
	);
	process.exit(codes.every((code) => code === 0) ? 0 : 1);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hn-obsidian-e2e-"));
const vault = path.join(tmp, "vault");
const profile = path.join(tmp, "profile");
const plugin = path.join(vault, ".obsidian/plugins/hovernotes");
const PORT = { core: 9334, sites: 9335, local: 9336 }[part];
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
	fs.writeFileSync(path.join(vault, "Broken.mkv"), "not a video");
	fs.writeFileSync(path.join(vault, "Broken.md"), note('"[[Broken.mkv]]"'));
	fs.writeFileSync(path.join(vault, "In vault.md"), note('"[[My Lecture (1).mp4]]"', "First. [00:20](My%20Lecture%20%281%29.mp4#t=20)\n\nSecond. [00:40](My%20Lecture%20%281%29.mp4#t=40)\n"));
	fs.writeFileSync(path.join(vault, "From HoverNotes.md"), note("Outside Talk.mp4", "A point. [00:30](local://Outside Talk.mp4)\n"));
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
const TIME = `${WATCH}?.playback()?.seconds ?? -1`;
const open = (name) => run(`await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(${JSON.stringify(name)})); await new Promise(r=>setTimeout(r,900))`);
const watch = () => run("document.querySelector('.workspace-leaf.mod-active .hn-video-header-btn, .hn-video-header-btn').click()");
const text = (name) => run(`return await app.vault.read(app.vault.getAbstractFileByPath(${JSON.stringify(name)}))`);
const command = (id) => run(`app.commands.executeCommandById('hovernotes:${id}')`);

setTimeout(() => {
	console.error("Timed out");
	app?.kill("SIGKILL");
	process.exit(1);
}, 150000).unref();

const results = [];
const check = (name, ok, detail) => {
	results.push({ name, ok: !!ok, detail });
	console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail === undefined ? "" : `  ${JSON.stringify(detail)}`}`);
};

try {
	await launch();
	await run("require('electron').remote.getCurrentWindow().setSize(1440,900); app.setting.close(); app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse()");
	await open("Lecture.md");

	if (part === "core") {
	const chips = "return [...document.querySelectorAll('.cm-content .hn-timestamp')].length";
	await run("await app.plugins.disablePlugin('hovernotes'); await app.plugins.enablePlugin('hovernotes'); await new Promise(r=>setTimeout(r,800))");
	check("timestamps show when the plugin is enabled with a note open", (await run(chips)) === 3);

	await watch();
	check("YouTube plays from the last timestamp", (await until(`const t=${TIME}; return t>250 && t<275 ? t : 0`)) > 0);
	const size = await run("const b=document.querySelector('.hn-watch-stage').getBoundingClientRect(), n=document.querySelector('.markdown-source-view').getBoundingClientRect(); return {video:Math.round(b.width), note:Math.round(n.width), left:b.left<n.left}");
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
	await until(`const t=${TIME}; return t>=200 ? t : 0`);
	await sleep(1500);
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

	await run("app.workspace.getLeavesOfType('hovernotes-watch')[0].detach()");
	await open("Broken.md");
	await watch();
	await sleep(1000);
	check("a file Obsidian can't play says so", /can't play this video file[\s\S]*Open in another app/.test(await run(paneText)), await run(paneText));
	await shot("local-broken");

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
	check("a video that can't play says so", (await page("blocked", "https://vimeo.com/76979871", "return document.querySelector('.hn-watch').hasClass('is-blocked') && document.querySelector('.hn-watch-hint').checkVisibility()", 15000)) === true);
	check("TED: gets past the ad to the talk", (await page("ted", "https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity", `return (${WATCH}?.state?.duration ?? 0) > 600 && (${TIME}) >= 2`, 45000)) === true);

	}

	await run(`${WATCH}?.leaf.detach(); await app.plugins.disablePlugin('hovernotes')`);
	check("disabling the plugin leaves nothing behind", (await run("return document.querySelectorAll('.hn-is-watching, .hn-video-header, .hn-watch').length")) === 0);
} catch (error) {
	check("run finished", false, String(error.stack ?? error));
} finally {
	if (app?.exitCode === null) await quit();
	await sleep(500);
	fs.rmSync(tmp, { recursive: true, force: true });
}
fs.writeFileSync(path.join(out, `results-${part}.json`), JSON.stringify(results, null, "\t"));
process.exit(results.every((r) => r.ok) ? 0 : 1);
