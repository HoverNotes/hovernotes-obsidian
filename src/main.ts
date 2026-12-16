import { MarkdownView, Notice, Plugin, type WorkspaceLeaf } from "obsidian";
import { createLivePreviewExtension } from "./live-preview";
import { HoverNotesPlayerView, VIEW_TYPE_HOVERNOTES_PLAYER } from "./player-view";
import { createHoverNotesPostProcessor } from "./post-processor";
import { HoverNotesSettingTab } from "./settings";
import { TimestampPickerModal } from "./timestamp-modal";
import { DEFAULT_SETTINGS, type HoverNotesSettings, type PlaybackRequest } from "./types";
import { extractTimestampsFromMarkdown, parseVideoUrl } from "./video-url";

export default class HoverNotesPlugin extends Plugin {
	settings: HoverNotesSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(
			VIEW_TYPE_HOVERNOTES_PLAYER,
			(leaf) => new HoverNotesPlayerView(leaf),
		);

		this.registerMarkdownPostProcessor(
			createHoverNotesPostProcessor({
				getSettings: () => this.settings,
				onPlay: (req) => void this.handlePlayback(req),
			}),
		);

		this.registerEditorExtension(
			createLivePreviewExtension({
				getSettings: () => this.settings,
				onPlay: (req) => void this.handlePlayback(req),
			}),
		);

		this.addCommand({
			id: "open-source-video",
			name: "Open video for current note",
			checkCallback: (checking) => {
				const meta = this.getActiveNoteMeta();
				if (!meta?.source) return false;
				if (!checking) {
					void this.handlePlayback({
						url: meta.source,
						title: meta.title,
						author: meta.author,
					});
				}
				return true;
			},
		});

		this.addCommand({
			id: "jump-to-timestamp",
			name: "Jump to timestamp in current note",
			editorCallback: (editor, ctx) => {
				const content = editor.getValue();
				const timestamps = extractTimestampsFromMarkdown(content);
				if (timestamps.length === 0) {
					new Notice("No video timestamps found in this note.");
					return;
				}
				const meta = this.getActiveNoteMeta();
				new TimestampPickerModal(this.app, timestamps, (item) => {
					editor.setCursor({ line: Math.max(0, item.lineNumber - 1), ch: 0 });
					editor.scrollIntoView(
						{
							from: { line: Math.max(0, item.lineNumber - 1), ch: 0 },
							to: { line: Math.max(0, item.lineNumber - 1), ch: 0 },
						},
						true,
					);
					void this.handlePlayback({
						url: item.url,
						seconds: item.seconds,
						label: item.label,
						title: meta?.title ?? ctx.file?.basename,
						author: meta?.author,
					});
				}).open();
			},
		});

		this.addCommand({
			id: "open-side-player",
			name: "Open video player pane",
			callback: () => {
				void this.activatePlayerLeaf();
			},
		});

		this.addSettingTab(new HoverNotesSettingTab(this.app, this));
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<HoverNotesSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.rerenderOpenMarkdownViews();
	}

	private getActiveNoteMeta(): {
		source?: string;
		title?: string;
		author?: string;
	} | null {
		const file = this.app.workspace.getActiveFile();
		if (!file) return null;
		const cache = this.app.metadataCache.getFileCache(file);
		const fm = cache?.frontmatter;
		return {
			source: typeof fm?.source === "string" ? fm.source.trim() : undefined,
			title: typeof fm?.title === "string" ? fm.title.trim() : file.basename,
			author: typeof fm?.author === "string" ? fm.author.trim() : undefined,
		};
	}

	private async handlePlayback(req: PlaybackRequest): Promise<void> {
		const parsed = parseVideoUrl(req.url, req.seconds ?? null);
		if (!parsed) {
			window.open(req.url, "_blank", "noopener,noreferrer");
			return;
		}

		if (this.settings.playbackMode === "side-player" && parsed.embedUrl) {
			const leaf = await this.activatePlayerLeaf();
			if (leaf && leaf.view instanceof HoverNotesPlayerView) {
				leaf.view.loadVideo({
					parsed,
					title: req.title ?? this.getActiveNoteMeta()?.title,
					author: req.author ?? this.getActiveNoteMeta()?.author,
				});
				return;
			}
		}

		window.open(parsed.originalUrl, "_blank", "noopener,noreferrer");
	}

	private async activatePlayerLeaf(): Promise<WorkspaceLeaf | null> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null =
			workspace.getLeavesOfType(VIEW_TYPE_HOVERNOTES_PLAYER)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			if (!leaf) return null;
			await leaf.setViewState({
				type: VIEW_TYPE_HOVERNOTES_PLAYER,
				active: true,
			});
		}
		await workspace.revealLeaf(leaf);
		return leaf;
	}

	private rerenderOpenMarkdownViews(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) {
				leaf.view.previewMode?.rerender(true);
			}
		});
	}
}
