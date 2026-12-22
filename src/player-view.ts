import { ItemView, setIcon, type WorkspaceLeaf } from "obsidian";
import type { ParsedVideoUrl } from "./types";
import { buildTimestampUrl, formatTimestamp } from "./video-url";

export const VIEW_TYPE_HOVERNOTES_PLAYER = "hovernotes-video-player";

const HOVERNOTES_PLAYER_URL =
	"https://hovernotes.io/obsidian-video-notes?utm_source=obsidian-plugin&utm_medium=player-empty";

export interface PlayerTarget {
	parsed: ParsedVideoUrl;
	title?: string;
	author?: string;
	/** Playing a clip: where it ends. */
	end?: number | null;
	/** Local videos: Obsidian's address for the file, or null when we don't know where it is. */
	file?: { src: string | null; vaultPath: string | null };
	/** Local videos: two folders can each have a "lecture 1.mp4", so progress goes by the whole path. */
	progressKey?: string;
}

export interface CurrentPlaybackSnapshot {
	originalUrl: string;
	timestampedUrl: string;
	seconds: number;
	label: string;
}

export class HoverNotesPlayerView extends ItemView {
	private currentTarget: PlayerTarget | null = null;
	private currentSeconds = 0;
	private iframeEl: HTMLIFrameElement | null = null;
	private timeBadgeEl: HTMLElement | null = null;

	constructor(leaf: WorkspaceLeaf) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_HOVERNOTES_PLAYER;
	}

	getDisplayText(): string {
		return this.currentTarget?.title?.trim() || "HoverNotes player";
	}

	getIcon(): string {
		return "play-circle";
	}

	async onOpen(): Promise<void> {
		this.registerDomEvent(window, "message", (evt: MessageEvent) => {
			this.handlePlayerMessage(evt);
		});
		this.render();
		await Promise.resolve();
	}

	async onClose(): Promise<void> {
		this.iframeEl = null;
		this.timeBadgeEl = null;
		this.contentEl.empty();
		await Promise.resolve();
	}

	loadVideo(target: PlayerTarget): void {
		this.currentTarget = target;
		this.currentSeconds = target.parsed.seconds;
		this.render();
	}

	getCurrentPlayback(): CurrentPlaybackSnapshot | null {
		if (!this.currentTarget) return null;
		const seconds = Math.max(0, Math.floor(this.currentSeconds));
		return {
			originalUrl: this.currentTarget.parsed.originalUrl,
			timestampedUrl: buildTimestampUrl(
				this.currentTarget.parsed.originalUrl,
				seconds,
			),
			seconds,
			label: formatTimestamp(seconds),
		};
	}

	private handlePlayerMessage(evt: MessageEvent): void {
		if (!this.iframeEl || evt.source !== this.iframeEl.contentWindow) return;
		if (
			evt.origin !== "https://www.youtube-nocookie.com" &&
			evt.origin !== "https://www.youtube.com" &&
			evt.origin !== "https://player.vimeo.com"
		) {
			return;
		}

		let payload: unknown = evt.data;
		if (typeof payload === "string") {
			try {
				payload = JSON.parse(payload);
			} catch {
				return;
			}
		}
		if (!payload || typeof payload !== "object") return;
		const record = payload as Record<string, unknown>;

		// YouTube iframe API: { event: "infoDelivery", info: { currentTime: number } }
		if (record.event === "infoDelivery" && record.info && typeof record.info === "object") {
			const info = record.info as Record<string, unknown>;
			if (typeof info.currentTime === "number" && Number.isFinite(info.currentTime)) {
				this.updateCurrentSeconds(info.currentTime);
			}
			return;
		}

		// Vimeo Player API: { event: "timeupdate", data: { seconds: number } }
		if (
			(record.event === "timeupdate" || record.event === "playProgress") &&
			record.data &&
			typeof record.data === "object"
		) {
			const data = record.data as Record<string, unknown>;
			if (typeof data.seconds === "number" && Number.isFinite(data.seconds)) {
				this.updateCurrentSeconds(data.seconds);
			}
		}
	}

	private updateCurrentSeconds(seconds: number): void {
		const rounded = Math.max(0, Math.floor(seconds));
		if (rounded === Math.floor(this.currentSeconds)) return;
		this.currentSeconds = rounded;
		if (this.timeBadgeEl) {
			this.timeBadgeEl.setText(formatTimestamp(rounded));
		}
	}

	private subscribeToIframeTime(iframe: HTMLIFrameElement, platform: string): void {
		const targetWindow = iframe.contentWindow;
		if (!targetWindow) return;

		if (platform === "youtube") {
			targetWindow.postMessage(
				JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
				"https://www.youtube-nocookie.com",
			);
			targetWindow.postMessage(
				JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"] }),
				"https://www.youtube-nocookie.com",
			);
		} else if (platform === "vimeo") {
			targetWindow.postMessage(
				JSON.stringify({ method: "addEventListener", value: "timeupdate" }),
				"https://player.vimeo.com",
			);
		}
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass("hn-player-view");
		this.iframeEl = null;
		this.timeBadgeEl = null;

		if (!this.currentTarget || !this.currentTarget.parsed.embedUrl) {
			const empty = root.createDiv({ cls: "hn-player-empty" });
			const iconEl = empty.createDiv({ cls: "hn-player-empty-icon" });
			setIcon(iconEl, "play-circle");
			empty.createEl("p", {
				cls: "hn-player-empty-title",
				text: "HoverNotes video player",
			});
			empty.createEl("p", {
				cls: "hn-player-empty-desc",
				text: "Click any YouTube or Vimeo timestamp or screenshot in your study notes to watch right beside your note.",
			});

			const tip = empty.createDiv({ cls: "hn-player-empty-tip" });
			tip.createSpan({
				text: "Capturing from YouTube, Udemy, or Coursera? Save timestamped study notes & screenshots straight to this vault with ",
			});
			tip.createEl("a", {
				text: "HoverNotes",
				href: HOVERNOTES_PLAYER_URL,
				attr: { target: "_blank", rel: "noopener noreferrer" },
			});
			tip.createSpan({ text: "." });
			return;
		}

		const { parsed, title, author, end } = this.currentTarget;

		const header = root.createDiv({ cls: "hn-player-header" });
		const meta = header.createDiv({ cls: "hn-player-meta" });

		const badges = meta.createDiv({ cls: "hn-player-badges" });
		badges.createSpan({
			cls: "hn-platform-badge",
			text: parsed.platformLabel,
		});
		this.timeBadgeEl = badges.createSpan({
			cls: "hn-player-time",
			text: formatTimestamp(this.currentSeconds),
		});

		if (title) {
			meta.createDiv({ cls: "hn-player-title", text: title });
		}
		if (
			author &&
			author.trim().toLowerCase() !== parsed.platformLabel.trim().toLowerCase()
		) {
			meta.createDiv({ cls: "hn-player-author", text: author });
		}

		const extBtn = header.createEl("a", {
			cls: "hn-player-external",
			href: parsed.originalUrl,
			attr: {
				target: "_external",
				rel: "noopener noreferrer",
				"aria-label": "Open video in browser",
				title: "Open video in browser",
			},
		});
		setIcon(extBtn, "external-link");
		extBtn.addEventListener("click", (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			window.open(parsed.originalUrl, "_external");
		});

		const frameWrap = root.createDiv({ cls: "hn-player-frame-wrap" });
		const iframe = frameWrap.createEl("iframe", {
			cls: "hn-player-iframe",
			attr: {
				// YouTube can stop at the end of a clip by itself.
				src: end && parsed.platform === "youtube" ? `${parsed.embedUrl}&end=${end}` : parsed.embedUrl,
				title: title || "Video player",
				frameborder: "0",
				allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen",
				allowfullscreen: "true",
			},
		});
		this.iframeEl = iframe;
		iframe.addEventListener("load", () => {
			this.subscribeToIframeTime(iframe, parsed.platform);
		});
	}
}
