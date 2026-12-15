import { ItemView, setIcon, type WorkspaceLeaf } from "obsidian";
import type { ParsedVideoUrl } from "./types";
import { formatTimestamp } from "./video-url";

export const VIEW_TYPE_HOVERNOTES_PLAYER = "hovernotes-video-player";

export interface PlayerTarget {
	parsed: ParsedVideoUrl;
	title?: string;
	author?: string;
}

export class HoverNotesPlayerView extends ItemView {
	private currentTarget: PlayerTarget | null = null;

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
		this.render();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	loadVideo(target: PlayerTarget): void {
		this.currentTarget = target;
		this.render();
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass("hn-player-view");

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
			return;
		}

		const { parsed, title, author } = this.currentTarget;

		const header = root.createDiv({ cls: "hn-player-header" });
		const meta = header.createDiv({ cls: "hn-player-meta" });

		const badges = meta.createDiv({ cls: "hn-player-badges" });
		badges.createSpan({
			cls: "hn-platform-badge",
			text: parsed.platformLabel,
		});
		if (parsed.seconds > 0) {
			badges.createSpan({
				cls: "hn-player-time",
				text: formatTimestamp(parsed.seconds),
			});
		}

		if (title) {
			meta.createDiv({ cls: "hn-player-title", text: title });
		}
		if (author) {
			meta.createDiv({ cls: "hn-player-author", text: author });
		}

		const extBtn = header.createEl("a", {
			cls: "hn-player-external",
			href: parsed.originalUrl,
			attr: {
				target: "_blank",
				rel: "noopener noreferrer",
				"aria-label": "Open video in browser",
				title: "Open video in browser",
			},
		});
		setIcon(extBtn, "external-link");

		const frameWrap = root.createDiv({ cls: "hn-player-frame-wrap" });
		frameWrap.createEl("iframe", {
			cls: "hn-player-iframe",
			attr: {
				src: parsed.embedUrl,
				title: title || "Video player",
				frameborder: "0",
				allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen",
				allowfullscreen: "true",
			},
		});
	}
}
