import { ItemView, setIcon, type WorkspaceLeaf } from "obsidian";
import type { ParsedVideoUrl } from "./types";
import { formatTimestamp } from "./video-url";
import { siteName, t } from "./i18n";
import { siteUrl } from "./links";

export const VIEW_TYPE_HOVERNOTES_PLAYER = "hovernotes-video-player";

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
	seconds: number;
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
		return {
			originalUrl: this.currentTarget.parsed.originalUrl,
			seconds: Math.max(0, Math.floor(this.currentSeconds)),
		};
	}

	pause(): void {
		const player = this.iframeEl?.contentWindow;
		if (this.currentTarget?.parsed.platform === "youtube") {
			player?.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), "https://www.youtube-nocookie.com");
		} else {
			player?.postMessage(JSON.stringify({ method: "pause" }), "https://player.vimeo.com");
		}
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

		// Vimeo ignores what it is asked before it is ready.
		if (record.event === "ready" && this.currentTarget?.parsed.platform === "vimeo") {
			this.subscribeToIframeTime(this.iframeEl, "vimeo");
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
				text: t("No video open"),
			});
			empty.createEl("p", {
				cls: "hn-player-empty-desc",
				text: t("Click a timestamp in a video note to watch it here."),
			});

			const tip = empty.createDiv({ cls: "hn-player-empty-tip" });
			tip.createSpan({ text: `${t("Want study notes and screenshots taken for you, on Udemy and Coursera too?")} ` });
			tip.createEl("a", {
				text: t("Try HoverNotes for Chrome"),
				href: siteUrl("player-empty"),
				attr: { target: "_external", rel: "noopener noreferrer" },
			});
			return;
		}

		const { parsed, title, author, end } = this.currentTarget;

		const header = root.createDiv({ cls: "hn-player-header" });
		const meta = header.createDiv({ cls: "hn-player-meta" });

		const badges = meta.createDiv({ cls: "hn-player-badges" });
		badges.createSpan({
			cls: "hn-platform-badge",
			text: siteName(parsed),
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
				"aria-label": t("Open in browser"),
				title: t("Open in browser"),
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
				title: title || t("Video"),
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
