/**
 * End-to-end check of the watch pane in a real Obsidian (macOS), against live sites.
 * Uses a throwaway vault and profile, so your own vaults and windows are untouched.
 *
 *   npm run build && npm run e2e
 *
 * The two halves (core, sites) run side by side. Results and screenshots go to artifacts/e2e.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "artifacts/e2e");
const part = process.argv[2];
if (!part) {
	const codes = await Promise.all(
		["core", "sites"].map((name) => new Promise((r) => spawn(process.execPath, [import.meta.filename, name], { stdio: "inherit" }).once("exit", r))),
	);
	process.exit(codes.every((code) => code === 0) ? 0 : 1);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hn-obsidian-e2e-"));
const vault = path.join(tmp, "vault");
const profile = path.join(tmp, "profile");
const plugin = path.join(vault, ".obsidian/plugins/hovernotes");
const PORT = part === "core" ? 9334 : 9335;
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

let app;
let ws;
let seq = 0;
const pending = new Map();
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
			pending.get(m.id)?.(m.result);
			pending.delete(m.id);
		};
		for (let j = 0; j < 40; j++) {
			// A new vault starts in restricted mode, with community plugins off.
			const ready = "if (!window.app?.workspace?.layoutReady) return false; if (!app.plugins.isEnabled()) await app.plugins.setEnable(true); if (!app.plugins.plugins.hovernotes) await app.plugins.enablePluginAndSave('hovernotes'); document.querySelectorAll('.modal-close-button').forEach((b) => b.click()); return !!app.plugins.plugins.hovernotes";
			if (await run(ready).catch(() => false)) return;
			await sleep(250);
		}
		break;
	}
	throw new Error("Obsidian did not start");
}
async function run(body) {
	const id = ++seq;
	const result = await new Promise((resolve) => {
		pending.set(id, resolve);
		ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true } }));
	});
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
	await run("document.querySelectorAll('.modal-close-button').forEach((b) => b.click()); await new Promise((r) => setTimeout(r, 500))");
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
