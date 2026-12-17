import {
	MarkdownView,
	Notice,
	Plugin,
	TFile,
	normalizePath,
	type WorkspaceLeaf,
} from "obsidian";
import { createLivePreviewExtension } from "./live-preview";
import { NewVideoNoteModal, type NewVideoNoteResult } from "./new-video-note-modal";
import { HoverNotesPlayerView, VIEW_TYPE_HOVERNOTES_PLAYER } from "./player-view";
import { createHoverNotesPostProcessor } from "./post-processor";
import { HoverNotesSettingTab } from "./settings";
import { buildVideoHeaderElement, type VideoHeaderCallbacks } from "./video-header";
import { TimestampPickerModal } from "./timestamp-modal";
import { extractWikilinkTarget, parseTranscriptSidecar } from "./transcript";
import { TranscriptSearchModal } from "./transcript-modal";
import {
	DEFAULT_SETTINGS,
	type HoverNotesSettings,
	type PlaybackRequest,
	type TimestampMatch,
} from "./types";
import {
	buildHoverNotesHandoffUrl,
	extractTimestampsFromMarkdown,
	findLatestTimestamp,
	parseVideoUrl,
} from "./video-url";

interface ActiveNoteMeta {
	file: TFile;
	source?: string;
	title?: string;
	author?: string;
	docId?: string;
	transcriptProp?: unknown;
}

export default class HoverNotesPlugin extends Plugin {
	settings: HoverNotesSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(
			VIEW_TYPE_HOVERNOTES_PLAYER,
			(leaf) => new HoverNotesPlayerView(leaf),
		);

		const headerCallbacks = this.createHeaderCallbacks();

		this.registerMarkdownPostProcessor(
			createHoverNotesPostProcessor(headerCallbacks),
		);

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => this.syncLivePreviewHeaders()),
		);
		this.registerEvent(
			this.app.workspace.on("layout-change", () => this.syncLivePreviewHeaders()),
		);
		this.registerEvent(
			this.app.metadataCache.on("changed", () => this.syncLivePreviewHeaders()),
		);
		this.app.workspace.onLayoutReady(() => this.syncLivePreviewHeaders());

		this.registerEditorExtension(
			createLivePreviewExtension({
				getSettings: () => this.settings,
				onPlay: (req) => void this.handlePlayback(req),
			}),
		);

		this.addCommand({
			id: "new-video-note",
			name: "New video note from URL",
			callback: () => {
				const activeFolder = this.app.workspace.getActiveFile()?.parent?.path ?? "";
				const defaultFolder = activeFolder === "/" ? "" : activeFolder;
				new NewVideoNoteModal(this.app, defaultFolder, (result) =>
					this.createVideoNote(result),
				).open();
			},
		});

		this.addCommand({
			id: "insert-timestamp",
			name: "Insert timestamp from video player",
			editorCallback: (editor) => {
				const playerView = this.getActivePlayerView();
				const snapshot = playerView?.getCurrentPlayback();
				if (snapshot) {
					editor.replaceSelection(`[${snapshot.label}](${snapshot.timestampedUrl}) `);
					return;
				}
				const meta = this.getActiveNoteMeta();
				if (meta?.source) {
					editor.replaceSelection(`[00:00](${meta.source}) `);
					new Notice("Player pane isn't active — inserted 00:00 from note source.");
					return;
				}
				new Notice("Open a video in the HoverNotes player pane first.");
			},
		});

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
						docId: meta.docId,
					});
				}
				return true;
			},
		});

		this.addCommand({
			id: "continue-in-hovernotes",
			name: "Continue in HoverNotes (browser)",
			checkCallback: (checking) => {
				const meta = this.getActiveNoteMeta();
				if (!meta?.source) return false;
				if (!checking) {
					void this.continueInHoverNotes(meta);
				}
				return true;
			},
		});

		this.addCommand({
			id: "search-transcript",
			name: "Search video transcript",
			checkCallback: (checking) => {
				const meta = this.getActiveNoteMeta();
				if (!meta) return false;
				const transcriptFile = this.resolveTranscriptFile(
					meta.file.path,
					meta.docId,
					meta.transcriptProp,
				);
				if (!transcriptFile) return false;
				if (!checking) {
					void this.openTranscriptSearchForFile(meta, transcriptFile);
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
						docId: meta?.docId,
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

	onunload(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) {
				leaf.view.contentEl
					.querySelectorAll(".hn-video-header-live")
					.forEach((node) => node.remove());
			}
		});
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<HoverNotesSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.rerenderOpenMarkdownViews();
	}

	private async createVideoNote(result: NewVideoNoteResult): Promise<void> {
		const folder = result.folder.replace(/^\/+|\/+$/g, "");
		if (folder) {
			const existingFolder = this.app.vault.getAbstractFileByPath(normalizePath(folder));
			if (!existingFolder) {
				await this.app.vault.createFolder(normalizePath(folder));
			}
		}

		const basePath = folder ? `${folder}/${result.title}` : result.title;
		let targetPath = normalizePath(`${basePath}.md`);
		let suffix = 2;
		while (this.app.vault.getAbstractFileByPath(targetPath)) {
			targetPath = normalizePath(`${basePath} ${suffix}.md`);
			suffix += 1;
		}

		const today = new Date().toISOString().slice(0, 10);
		const safeYamlTitle = result.title.replace(/"/g, '\\"');
		const content = [
			"---",
			`title: "${safeYamlTitle}"`,
			`source: ${result.url}`,
			`created: ${today}`,
			"tags:",
			"  - video-notes",
			"---",
			"",
			`# ${result.title}`,
			"",
			"",
		].join("\n");

		const file = await this.app.vault.create(targetPath, content);
		const leaf = this.app.workspace.getLeaf(false);
		await leaf.openFile(file);

		const parsed = parseVideoUrl(result.url);
		if (this.settings.playbackMode === "side-player" && parsed?.embedUrl) {
			await this.handlePlayback({
				url: result.url,
				title: result.title,
			});
		}
	}

	private getActivePlayerView(): HoverNotesPlayerView | null {
		const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_HOVERNOTES_PLAYER)[0];
		if (leaf && leaf.view instanceof HoverNotesPlayerView) {
			return leaf.view;
		}
		return null;
	}

	private getNoteMetaForFile(file: TFile): ActiveNoteMeta {
		const cache = this.app.metadataCache.getFileCache(file);
		const fm = cache?.frontmatter as Record<string, unknown> | undefined;
		const rawDocId = fm?.["hovernotes-id"];
		return {
			file,
			source: typeof fm?.source === "string" ? fm.source.trim() : undefined,
			title: typeof fm?.title === "string" ? fm.title.trim() : file.basename,
			author: typeof fm?.author === "string" ? fm.author.trim() : undefined,
			docId: typeof rawDocId === "string" ? rawDocId.trim() : undefined,
			transcriptProp: fm?.transcript,
		};
	}

	private getActiveNoteMeta(): ActiveNoteMeta | null {
		const file = this.app.workspace.getActiveFile();
		if (!file) return null;
		return this.getNoteMetaForFile(file);
	}

	private async getLatestTimestampForPath(sourcePath: string): Promise<TimestampMatch | null> {
		if (!sourcePath) return null;
		const abstractFile = this.app.vault.getAbstractFileByPath(sourcePath);
		if (!(abstractFile instanceof TFile)) return null;
		try {
			const content = await this.app.vault.cachedRead(abstractFile);
			return findLatestTimestamp(content);
		} catch {
			return null;
		}
	}

	private resolveTranscriptFile(
		sourcePath: string,
		docId?: string,
		transcriptProp?: unknown,
	): TFile | null {
		// 1. Direct wikilink or path from frontmatter `transcript` property.
		const target = extractWikilinkTarget(transcriptProp);
		if (target) {
			const linked = this.app.metadataCache.getFirstLinkpathDest(target, sourcePath);
			if (linked instanceof TFile) return linked;

			const direct = this.app.vault.getAbstractFileByPath(
				normalizePath(target.endsWith(".md") ? target : `${target}.md`),
			);
			if (direct instanceof TFile) return direct;
		}

		// 2. Fallback: match `hovernotes-transcript-of: <hovernotes-id>` inside hover-notes-transcripts/.
		if (!docId) return null;
		const files = this.app.vault.getMarkdownFiles();
		for (const candidate of files) {
			if (!candidate.path.includes("hover-notes-transcripts/")) continue;
			const fm = this.app.metadataCache.getFileCache(candidate)?.frontmatter as
				| Record<string, unknown>
				| undefined;
			const linkedId = fm?.["hovernotes-transcript-of"];
			if (typeof linkedId === "string" && linkedId.trim() === docId) {
				return candidate;
			}
		}

		return null;
	}

	private async openTranscriptSearchForPath(sourcePath: string): Promise<void> {
		const abstractFile = this.app.vault.getAbstractFileByPath(sourcePath);
		if (!(abstractFile instanceof TFile)) return;
		const meta = this.getNoteMetaForFile(abstractFile);
		const transcriptFile = this.resolveTranscriptFile(
			meta.file.path,
			meta.docId,
			meta.transcriptProp,
		);
		if (!transcriptFile) {
			new Notice("No local transcript found for this video note.");
			return;
		}
		await this.openTranscriptSearchForFile(meta, transcriptFile);
	}

	private async openTranscriptSearchForFile(
		meta: ActiveNoteMeta,
		transcriptFile: TFile,
	): Promise<void> {
		const markdown = await this.app.vault.cachedRead(transcriptFile);
		const segments = parseTranscriptSidecar(markdown);
		if (segments.length === 0) {
			new Notice("Transcript file has no timestamped segments yet.");
			return;
		}

		new TranscriptSearchModal(this.app, segments, (segment) => {
			if (!meta.source) {
				new Notice("This note has no source video URL.");
				return;
			}
			void this.handlePlayback({
				url: meta.source,
				seconds: segment.startSeconds,
				label: segment.label,
				title: meta.title,
				author: meta.author,
				docId: meta.docId,
			});
		}).open();
	}

	private async continueInHoverNotes(meta: ActiveNoteMeta): Promise<void> {
		if (!meta.source) return;
		const latest = await this.getLatestTimestampForPath(meta.file.path);
		const handoffUrl = buildHoverNotesHandoffUrl(meta.source, {
			seconds: latest?.seconds,
			docId: meta.docId,
			resume: true,
		});
		window.open(handoffUrl, "_external");
	}

	private async handlePlayback(req: PlaybackRequest): Promise<void> {
		const activeMeta = this.getActiveNoteMeta();
		const docId = req.docId ?? activeMeta?.docId;
		const parsed = parseVideoUrl(req.url, req.seconds ?? null);

		if (!parsed) {
			const fallbackUrl = buildHoverNotesHandoffUrl(req.url, {
				seconds: req.seconds,
				docId,
				resume: req.resume,
			});
			window.open(fallbackUrl, "_external");
			return;
		}

		if (
			!req.forceBrowser &&
			!req.resume &&
			this.settings.playbackMode === "side-player" &&
			parsed.embedUrl
		) {
			const leaf = await this.activatePlayerLeaf();
			if (leaf && leaf.view instanceof HoverNotesPlayerView) {
				leaf.view.loadVideo({
					parsed,
					title: req.title ?? activeMeta?.title,
					author: req.author ?? activeMeta?.author,
				});
				return;
			}
		}

		const browserUrl = buildHoverNotesHandoffUrl(parsed.originalUrl, {
			seconds: parsed.seconds,
			docId,
			resume: req.resume,
		});
		window.open(browserUrl, "_external");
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
		this.syncLivePreviewHeaders(true);
	}

	private createHeaderCallbacks(): VideoHeaderCallbacks {
		return {
			getSettings: () => this.settings,
			onPlay: (req) => void this.handlePlayback(req),
			hasTranscript: (sourcePath, docId, transcriptProp) =>
				this.resolveTranscriptFile(sourcePath, docId, transcriptProp) !== null,
			getLatestTimestamp: (sourcePath) => this.getLatestTimestampForPath(sourcePath),
			onSearchTranscript: (sourcePath) => void this.openTranscriptSearchForPath(sourcePath),
		};
	}

	private syncLivePreviewHeaders(forceRebuild = false): void {
		const callbacks = this.createHeaderCallbacks();

		this.app.workspace.iterateAllLeaves((leaf) => {
			if (!(leaf.view instanceof MarkdownView)) return;
			const view = leaf.view;
			const sizer = view.contentEl.querySelector(
				".markdown-source-view.is-live-preview .cm-sizer",
			);
			const existing = view.contentEl.querySelector(".hn-video-header-live");

			if (!this.settings.showVideoHeader || !sizer || !view.file) {
				existing?.remove();
				return;
			}

			const meta = this.getNoteMetaForFile(view.file);
			if (!meta.source) {
				existing?.remove();
				return;
			}

			const hasTranscript = callbacks.hasTranscript(
				meta.file.path,
				meta.docId,
				meta.transcriptProp,
			);
			const renderKey = [
				meta.file.path,
				meta.source,
				meta.title ?? "",
				meta.author ?? "",
				meta.docId ?? "",
				String(hasTranscript),
				this.settings.playbackMode,
			].join("|");

			if (
				!forceRebuild &&
				existing?.instanceOf(HTMLElement) &&
				existing.dataset.hnHeaderKey === renderKey &&
				existing.parentElement === sizer
			) {
				return;
			}

			existing?.remove();

			const header = buildVideoHeaderElement(
				{
					sourcePath: meta.file.path,
					source: meta.source,
					title: meta.title,
					author: meta.author,
					docId: meta.docId,
					transcriptProp: meta.transcriptProp,
				},
				callbacks,
				"hn-video-header-live",
			);
			if (!header) return;

			header.dataset.hnHeaderKey = renderKey;

			const metadataEl = sizer.querySelector(":scope > .metadata-container");
			const titleEl = sizer.querySelector(":scope > .inline-title");
			const anchor = metadataEl ?? titleEl;
			if (anchor && anchor.nextSibling) {
				sizer.insertBefore(header, anchor.nextSibling);
			} else if (anchor) {
				anchor.after(header);
			} else {
				sizer.prepend(header);
			}
		});
	}
}
