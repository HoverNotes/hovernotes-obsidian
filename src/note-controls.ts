import { setIcon, type App, type MarkdownView } from "obsidian";
import { t } from "./i18n";
import { addToDock, leaveDock, placeDock } from "./note-dock";
import type { ButtonLabel } from "./types";
import { describe, scrollingText, showLabel, videoButton } from "./video-button";
import { formatTimestamp } from "./video-url";
import type { VideoState } from "./webview-video";

export interface NoteControlsCallbacks {
	onAiNotes: () => void;
	onTimestamp: () => void;
	onScreenshot: () => void;
	onCrop: () => void;
	onClip: () => void;
	togglePlay: () => void;
	skip: (direction: 1 | -1) => void;
	nextSpeed: () => void;
	skipSeconds: () => number;
}

/** What the video and AI Notes are doing, for the buttons. */
export interface NoteControlsState {
	video: VideoState;
	aiNotes: ButtonLabel;
	clip: ButtonLabel;
}

const MOST_FIT = 7;

/** The buttons for the video, in the note that what they add goes into. */
export class NoteControls {
	private el: HTMLElement | null = null;
	private note: MarkdownView | null = null;
	private aiBtn!: HTMLElement;
	private clipBtn!: HTMLElement;
	private playBtn!: HTMLElement;
	private backBtn!: HTMLElement;
	private forwardBtn!: HTMLElement;
	private speedBtn!: HTMLElement;
	private timeEl!: HTMLElement;
	private fitFor = "";

	constructor(
		private readonly app: App,
		private readonly callbacks: NoteControlsCallbacks,
	) {}

	/** Asked on every tick, so it only touches the page when something changed. */
	show(note: MarkdownView | null, state: NoteControlsState | null): void {
		if (!note || !state) {
			this.hide();
			return;
		}
		if (note !== this.note || !this.el?.isConnected) this.build(note);
		this.update(state);
	}

	hide(): void {
		if (this.note && this.el) leaveDock(this.note, this.el);
		this.el = this.note = null;
	}

	private build(note: MarkdownView): void {
		this.hide();
		this.note = note;
		this.fitFor = "";
		const { app, callbacks } = this;
		const el = createDiv({ cls: "hn-note-buttons", attr: { "data-fit": "0" } });
		this.el = el;
		// First what they add to the note themselves.
		const action = (name: string, icon: string, text: string, label: string, run: () => void, command: string): HTMLElement => {
			const btn = videoButton(app, el, icon, label, run, command);
			btn.addClasses(["hn-watch-action", `hn-note-${name}`]);
			if (text) btn.createSpan({ text });
			return btn;
		};
		action("timestamp", "clock", t("Timestamp"), t("Add a timestamp to your note"), callbacks.onTimestamp, "insert-timestamp");
		action("screenshot", "camera", t("Screenshot"), t("Add a screenshot to your note"), callbacks.onScreenshot, "insert-screenshot").addClass("hn-watch-picture");
		action("crop", "crop", "", t("Add part of the picture to your note"), callbacks.onCrop, "crop-screenshot").addClass("hn-watch-picture");
		this.clipBtn = action("clip", "scissors", t("Clip"), t("Start a clip here"), callbacks.onClip, "clip");
		el.createDiv({ cls: "hn-note-line" });
		this.backBtn = videoButton(app, el, "rotate-ccw", "", () => callbacks.skip(-1), "back-10");
		this.playBtn = videoButton(app, el, "play", t("Play"), () => callbacks.togglePlay(), "play-pause");
		this.forwardBtn = videoButton(app, el, "rotate-cw", "", () => callbacks.skip(1), "forward-10");
		this.forwardBtn.addClass("hn-note-minor");
		this.timeEl = el.createSpan({ cls: "hn-watch-time" });
		this.speedBtn = videoButton(app, el, "gauge", t("Playback speed"), () => callbacks.nextSpeed());
		this.speedBtn.addClasses(["hn-watch-speed", "hn-note-minor"]);
		// On its own at the end: it's a switch, and the others are pressed all the time.
		this.aiBtn = action("ai", "notebook-pen", "", t("Have study notes written as you watch"), callbacks.onAiNotes, "ai-notes");
		scrollingText(this.aiBtn, t("AI Notes"));
		addToDock(note, el, "bottom");
	}

	private update({ video, aiNotes, clip }: NoteControlsState): void {
		const { app } = this;
		showLabel(app, this.aiBtn, aiNotes);
		showLabel(app, this.clipBtn, clip);
		const icon = video.paused ? "play" : "pause";
		if (this.playBtn.dataset.state !== icon) {
			this.playBtn.dataset.state = icon;
			setIcon(this.playBtn, icon);
			describe(app, this.playBtn, video.paused ? t("Play") : t("Pause"));
		}
		const seconds = String(this.callbacks.skipSeconds());
		if (this.backBtn.dataset.seconds !== seconds) {
			this.backBtn.dataset.seconds = seconds;
			describe(app, this.backBtn, t("Back {seconds} seconds", { seconds }));
			describe(app, this.forwardBtn, t("Forward {seconds} seconds", { seconds }));
		}
		this.timeEl.setText(formatTimestamp(video.time));
		this.speedBtn.setText(`${video.rate}×`);
		this.el?.toggleClass("is-audio", video.audioOnly && video.duration > 0);
		this.fit();
		if (this.note) placeDock(this.note);
	}

	/** The less room there is, the fewer words. AI Notes keeps its own the longest: they say where the notes go. */
	private fit(): void {
		const { el } = this;
		const room = el?.parentElement?.clientWidth;
		if (!el || !room) return;
		const now = `${room}|${el.className}|${el.textContent?.replace(/\d/g, "0")}`;
		if (now === this.fitFor) return;
		this.fitFor = now;
		for (let fit = 0; fit <= MOST_FIT; fit++) {
			el.dataset.fit = String(fit);
			if (el.scrollWidth <= el.clientWidth) return;
		}
	}
}
