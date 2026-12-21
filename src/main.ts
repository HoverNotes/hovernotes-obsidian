import {
	FileSystemAdapter,
	MarkdownView,
	Notice,
	Platform,
	Plugin,
	TFile,
	normalizePath,
	type WorkspaceLeaf,
} from "obsidian";
import { createLivePreviewExtension } from "./live-preview";
import { NewVideoNoteModal, type NewVideoNoteResult } from "./new-video-note-modal";
import { HoverNotesPlayerView, type PlayerTarget, VIEW_TYPE_HOVERNOTES_PLAYER } from "./player-view";
import { createHoverNotesPostProcessor } from "./post-processor";
import { HoverNotesSettingTab } from "./settings";
import { buildVideoHeaderElement, type VideoHeaderCallbacks } from "./video-header";
import { TimestampPickerModal } from "./timestamp-modal";
import { extractWikilinkTarget, parseTranscriptSidecar } from "./transcript";
import { TranscriptSearchModal } from "./transcript-modal";
import {
	HoverNotesWatchView,
	VIEW_TYPE_HOVERNOTES_WATCH,
	highlightCurrentMoment,
} from "./watch-view";
import {
	DEFAULT_SETTINGS,
	type HoverNotesSettings,
	type ParsedVideoUrl,
	type PlaybackRequest,
	type TimestampMatch,
} from "./types";
import {
	buildTimestampUrl,
	buildHoverNotesHandoffUrl,
	encodePath,
	extractTimestampsFromMarkdown,
	findLatestTimestamp,
	isVideoFile,
	parseVideoUrl,
} from "./video-url";

/** Where this computer keeps the videos that notes only know by name. */
const LOCAL_VIDEOS_KEY = "hovernotes-local-videos";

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
	/** The note being written beside the watch pane. */
	private noteLeaf: WorkspaceLeaf | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(
			VIEW_TYPE_HOVERNOTES_PLAYER,
			(leaf) => new HoverNotesPlayerView(leaf),
		);

		this.registerView(
			VIEW_TYPE_HOVERNOTES_WATCH,
			(leaf) =>
				new HoverNotesWatchView(leaf, {
					onTimestamp: () => this.insertTimestamp(),
					onScreenshot: () => void this.insertScreenshot(),
					onResume: (req) => void this.handlePlayback(req),
					onOpenInBrowser: (url, seconds) =>
						window.open(
							buildHoverNotesHandoffUrl(url, {
								seconds,
								docId: this.getActiveNoteMeta()?.docId,
							}),
							"_external",
						),
					onFilePicked: (parsed, path) => {
						this.rememberLocalVideo(parsed.videoKey, path, this.getActiveNoteMeta()?.file.path);
						void this.handlePlayback({ url: parsed.originalUrl, seconds: parsed.seconds });
					},
					onOpenInOtherApp: (path) => this.openInOtherApp(path),
					onTick: (videoKey, seconds) => {
						const note = this.getWatchedNote();
						if (note) highlightCurrentMoment(note.contentEl, videoKey, seconds);
					},
					getMoments: (videoKey) => this.getMoments(videoKey),
					onClosed: () => this.setNoteLeaf(null),
				}),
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
			this.app.metadataCache.on("changed", (file) => {
				this.syncLivePreviewHeaders();
				if (file === this.getWatchedNote()?.file) void this.getWatchView()?.refreshMoments();
			}),
		);
		this.registerEvent(this.app.workspace.on("file-open", () => this.markWatching()));
		this.app.workspace.onLayoutReady(() => {
			this.syncLivePreviewHeaders();
			// The sidebar player from before 1.3.0: the watch pane replaced it on desktop.
			if (Platform.isDesktopApp) this.app.workspace.detachLeavesOfType(VIEW_TYPE_HOVERNOTES_PLAYER);
		});

		this.registerEditorExtension(
			createLivePreviewExtension({
				getSettings: () => this.settings,
				onPlay: (req) => void this.handlePlayback(req),
			}),
		);

		this.addCommand({
			id: "new-video-note",
			name: "New video note",
			callback: () => this.openNewNoteModal(),
		});

		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (!(file instanceof TFile) || !isVideoFile(file.name)) return;
				menu.addItem((item) =>
					item
						.setTitle("Take notes on this video")
						.setIcon("file-video")
						.onClick(() => void this.createVideoNote(this.noteForFile(file))),
				);
			}),
		);

		this.addCommand({
			id: "insert-timestamp",
			name: "Insert timestamp from video player",
			checkCallback: (checking) => {
				// Clicking the video moves focus out of the note, and this has to keep working then.
				const watching = !!this.getWatchView()?.playback();
				const editor = this.app.workspace.activeEditor?.editor;
				if (!watching && !editor) return false;
				if (checking) return true;
				if (watching || !editor) {
					this.insertTimestamp();
					return;
				}
				const playerView = this.getActivePlayerView();
				const snapshot = playerView?.getCurrentPlayback();
				if (snapshot) {
					editor.replaceSelection(`[${snapshot.label}](${snapshot.timestampedUrl}) `);
					return;
				}
				const meta = this.getActiveNoteMeta();
				if (meta?.source) {
					editor.replaceSelection(`[00:00](${buildTimestampUrl(meta.source, 0)}) `);
					new Notice("Player pane isn't active — inserted 00:00 from note source.");
					return;
				}
				new Notice("Open a video in the HoverNotes player pane first.");
			},
		});

		const watchCommands: [string, string, (view: HoverNotesWatchView) => void][] = [
			["insert-screenshot", "Insert screenshot from video", () => void this.insertScreenshot()],
			["play-pause", "Play or pause video", (view) => view.togglePlay()],
			["back-10", "Go back 10 seconds", (view) => view.skip(-10)],
			["forward-10", "Go forward 10 seconds", (view) => view.skip(10)],
		];
		for (const [id, name, run] of watchCommands) {
			this.addCommand({
				id,
				name,
				checkCallback: (checking) => {
					const view = this.getWatchView();
					if (!view?.videoKey) return false;
					if (!checking) run(view);
					return true;
				},
			});
		}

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
				if (!meta?.source || parseVideoUrl(meta.source)?.localPath) return false;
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
				if (!Platform.isDesktopApp) {
					void this.activatePlayerLeaf();
					return;
				}
				const view = this.getWatchView();
				const meta = this.getActiveNoteMeta();
				if (view) void this.app.workspace.revealLeaf(view.leaf);
				else if (meta?.source) void this.handlePlayback({ url: meta.source, title: meta.title });
				else new Notice("Open a note that has a video first.");
			},
		});

		this.addSettingTab(new HoverNotesSettingTab(this.app, this));
	}

	onunload(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) {
				leaf.view.containerEl.removeClass("hn-is-watching");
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
			`source: ${/^https?:/i.test(result.url) ? result.url : JSON.stringify(result.url)}`,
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
		if (parsed?.localPath) {
			const path = this.knownLocalVideos()[parsed.videoKey];
			if (path) this.rememberLocalVideo(parsed.videoKey, path, targetPath);
		}
		if (parsed && this.playsBesideNote(parsed)) {
			await this.handlePlayback({
				url: result.url,
				title: result.title,
			});
		}
	}

	private openNewNoteModal(): void {
		const activeFolder = this.app.workspace.getActiveFile()?.parent?.path ?? "";
		const defaultFolder = activeFolder === "/" ? "" : activeFolder;
		new NewVideoNoteModal(
			this.app,
			defaultFolder,
			(parsed) => this.playsBesideNote(parsed),
			(path) => this.sourceForPickedFile(path),
			(result) => this.createVideoNote(result),
		).open();
	}

	private noteForFile(file: TFile): NewVideoNoteResult {
		const folder = file.parent?.path ?? "";
		return { url: `[[${file.path}]]`, title: file.basename, folder: folder === "/" ? "" : folder };
	}

	/** A link for a video in the vault; otherwise its name, with the place it's kept remembered here. */
	private sourceForPickedFile(path: string): string {
		const slashed = path.replace(/\\/g, "/");
		const { adapter } = this.app.vault;
		const base = adapter instanceof FileSystemAdapter ? `${adapter.getBasePath().replace(/\\/g, "/")}/` : null;
		if (base && slashed.startsWith(base)) {
			const file = this.app.vault.getAbstractFileByPath(normalizePath(slashed.slice(base.length)));
			if (file) return `[[${file.path}]]`;
		}
		const name = slashed.split("/").pop() ?? slashed;
		this.rememberLocalVideo(`local:${name.toLowerCase()}`, path);
		return name;
	}

	private knownLocalVideos(): Record<string, string> {
		return (this.app.loadLocalStorage(LOCAL_VIDEOS_KEY) as Record<string, string> | null) ?? {};
	}

	/** Kept per note as well as by name: two courses can each have a "lecture 1.mp4". */
	private rememberLocalVideo(videoKey: string, path: string, notePath?: string): void {
		const known = { ...this.knownLocalVideos(), [videoKey]: path };
		if (notePath) known[`${notePath}|${videoKey}`] = path;
		this.app.saveLocalStorage(LOCAL_VIDEOS_KEY, known);
	}

	private openInOtherApp(path: string): void {
		// Not in the public typings; the file menu's "Open in default app" uses it.
		const app = this.app as unknown as { openWithDefaultApp?: (path: string) => void };
		app.openWithDefaultApp?.(path);
	}

	/**
	 * Find a note's local video: in the vault, at its full path, or where this computer last had it.
	 * The link we write for it is one Obsidian can follow without this plugin whenever possible.
	 */
	private locateLocalVideo(
		parsed: ParsedVideoUrl,
		sourcePath: string,
	): { parsed: ParsedVideoUrl; file: NonNullable<PlayerTarget["file"]>; vaultFile: TFile | null } {
		const localPath = parsed.localPath ?? "";
		const name = localPath.split(/[\\/]/).pop() ?? localPath;
		const absolute = parsed.originalUrl.startsWith("file:");
		const vaultFile = absolute
			? null
			: (this.app.metadataCache.getFirstLinkpathDest(localPath, sourcePath) ??
				this.app.metadataCache.getFirstLinkpathDest(name, sourcePath));
		if (vaultFile) {
			const link = encodePath(this.app.metadataCache.fileToLinktext(vaultFile, sourcePath));
			return {
				parsed: { ...parsed, originalUrl: link },
				file: { src: this.app.vault.getResourcePath(vaultFile), vaultPath: vaultFile.path },
				vaultFile,
			};
		}
		const known = this.knownLocalVideos();
		const path =
			known[`${sourcePath}|${parsed.videoKey}`] ?? (absolute ? localPath : known[parsed.videoKey]) ?? null;
		return {
			parsed: absolute ? parsed : { ...parsed, originalUrl: `local://${encodePath(name)}` },
			file: {
				src: path && Platform.resourcePathPrefix + encodePath(path.replace(/\\/g, "/").replace(/^\//, "")),
				vaultPath: null,
			},
			vaultFile: null,
		};
	}

	private async playLocalVideo(found: ParsedVideoUrl, req: PlaybackRequest): Promise<void> {
		const meta = this.getActiveNoteMeta();
		const { parsed, file, vaultFile } = this.locateLocalVideo(found, meta?.file.path ?? "");
		if (!Platform.isDesktopApp) {
			// Obsidian's own viewer plays a video that's in the vault.
			if (vaultFile) await this.app.workspace.getLeaf("tab").openFile(vaultFile, { eState: { subpath: `#t=${parsed.seconds}` } });
			else new Notice("This video is on your computer. Open the note there to watch it.");
			return;
		}
		const view = await this.openWatchView(parsed.videoKey);
		if (!view) return;
		const shown = view.show({
			parsed,
			file,
			title: req.title ?? meta?.title,
			author: req.author ?? meta?.author,
		});
		this.markWatching();
		await shown;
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
		const fm: Record<string, unknown> | undefined = cache?.frontmatter;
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
			const fm: Record<string, unknown> | undefined =
				this.app.metadataCache.getFileCache(candidate)?.frontmatter;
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

		if (parsed.localPath) {
			await this.playLocalVideo(parsed, req);
			return;
		}

		if (
			!req.forceBrowser &&
			!req.resume &&
			this.playsBesideNote(parsed)
		) {
			if (Platform.isDesktopApp) {
				const view = await this.openWatchView(parsed.videoKey);
				if (view) {
					const shown = view.show({
						parsed,
						title: req.title ?? activeMeta?.title,
						author: req.author ?? activeMeta?.author,
					});
					this.markWatching();
					await shown;
					return;
				}
			}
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

	/**
	 * Desktop plays any site in a webview. Udemy copy-protects its course videos,
	 * so those stay in the browser. Mobile has no webview: YouTube and Vimeo only.
	 */
	private canPlayHere(parsed: ParsedVideoUrl): boolean {
		if (parsed.embedUrl) return true;
		return Platform.isDesktopApp && parsed.platform !== "udemy";
	}

	private playsBesideNote(parsed: ParsedVideoUrl): boolean {
		if (parsed.localPath) return Platform.isDesktopApp;
		return this.settings.playbackMode === "side-player" && this.canPlayHere(parsed);
	}

	private getWatchView(): HoverNotesWatchView | null {
		const view = this.app.workspace.getLeavesOfType(VIEW_TYPE_HOVERNOTES_WATCH)[0]?.view;
		return view instanceof HoverNotesWatchView ? view : null;
	}

	private getWatchedNote(): MarkdownView | null {
		const view = this.noteLeaf?.view;
		return view instanceof MarkdownView && view.contentEl.isConnected ? view : null;
	}

	/** Put the video on the left and the note on the right, with the video the larger of the two. */
	private async openWatchView(videoKey: string): Promise<HoverNotesWatchView | null> {
		const { workspace } = this.app;
		const note =
			workspace.getActiveViewOfType(MarkdownView)?.leaf ??
			this.getWatchedNote()?.leaf ??
			this.findNoteLeaf(videoKey);
		const existing = this.getWatchView();
		if (existing) {
			this.setNoteLeaf(note);
			return existing;
		}

		// A narrow window gets the video above the note instead of two cramped columns.
		const width = note?.view.containerEl.clientWidth ?? 0;
		const sideBySide = width >= 900;
		const leaf = note
			? workspace.createLeafBySplit(note, sideBySide ? "vertical" : "horizontal", true)
			: workspace.getLeaf("tab");
		await leaf.setViewState({ type: VIEW_TYPE_HOVERNOTES_WATCH, active: false });
		if (note) {
			// Not in the public typings; without it the split is an even 50/50.
			const size = (item: WorkspaceLeaf, percent: number): void =>
				(item.parent as unknown as { setDimension?: (n: number) => void }).setDimension?.(percent);
			size(leaf, sideBySide ? 60 : 50);
			size(note, sideBySide ? 40 : 50);
			workspace.setActiveLeaf(note, { focus: true });
		}
		this.setNoteLeaf(note);
		return leaf.view instanceof HoverNotesWatchView ? leaf.view : null;
	}

	private noteVideoKey(view: MarkdownView): string | null {
		const source = view.file ? this.getNoteMetaForFile(view.file).source : undefined;
		return parseVideoUrl(source)?.videoKey ?? null;
	}

	/** An open note about this video, or failing that any open note. */
	private findNoteLeaf(videoKey: string): WorkspaceLeaf | null {
		const leaves = this.app.workspace
			.getLeavesOfType("markdown")
			.filter((leaf) => leaf.view instanceof MarkdownView);
		return (
			leaves.find((leaf) => this.noteVideoKey(leaf.view as MarkdownView) === videoKey) ??
			leaves[0] ??
			null
		);
	}

	private setNoteLeaf(note: WorkspaceLeaf | null): void {
		this.noteLeaf = note;
		this.markWatching();
	}

	/** The header card repeats what the video pane shows, so hide it on that video's note. */
	private markWatching(): void {
		const playing = this.noteLeaf ? (this.getWatchView()?.videoKey ?? null) : null;
		for (const { view } of this.app.workspace.getLeavesOfType("markdown")) {
			if (!(view instanceof MarkdownView)) continue;
			view.containerEl.toggleClass("hn-is-watching", !!playing && this.noteVideoKey(view) === playing);
		}
	}

	private async getMoments(videoKey: string): Promise<TimestampMatch[]> {
		const file = this.getWatchedNote()?.file;
		if (!file) return [];
		return extractTimestampsFromMarkdown(await this.app.vault.cachedRead(file)).filter(
			(item) => parseVideoUrl(item.url)?.videoKey === videoKey,
		);
	}

	/** Insert at the cursor, or at the end when the cursor was never placed in the note's text. */
	private insertIntoNote(text: string): void {
		const key = this.getWatchView()?.videoKey;
		if (!this.getWatchedNote() && key) this.setNoteLeaf(this.findNoteLeaf(key));
		const note = this.getWatchedNote();
		if (!note) {
			new Notice("Open a note beside the video first.");
			return;
		}
		const { editor } = note;
		const frontmatterEnd = note.file
			? (this.app.metadataCache.getFileCache(note.file)?.frontmatterPosition?.end.line ?? -1)
			: -1;
		// Obsidian opens a note with the cursor at the start of the first line after the properties.
		const { line, ch } = editor.getCursor();
		if (line <= frontmatterEnd || (line <= frontmatterEnd + 1 && ch === 0)) {
			const last = editor.lastLine();
			editor.setCursor({ line: last, ch: editor.getLine(last).length });
			if (editor.getLine(last).trim()) editor.replaceSelection("\n\n");
			else if (last > 0 && editor.getLine(last - 1).trim()) editor.replaceSelection("\n");
		}
		editor.replaceSelection(text);
		editor.scrollIntoView({ from: editor.getCursor(), to: editor.getCursor() });
		editor.focus();
	}

	private insertTimestamp(): void {
		const now = this.getWatchView()?.playback();
		if (now) this.insertIntoNote(`[${now.label}](${now.url}) `);
	}

	private async insertScreenshot(): Promise<void> {
		const view = this.getWatchView();
		const now = view?.playback();
		if (!view || !now) return;
		if (!this.getWatchedNote() && view.videoKey) this.setNoteLeaf(this.findNoteLeaf(view.videoKey));
		const file = this.getWatchedNote()?.file;
		if (!file) {
			new Notice("Open a note beside the video first.");
			return;
		}
		const frame = await view.frame();
		if (!frame) {
			new Notice("This site doesn't allow screenshots here. Open the video in your browser instead.");
			return;
		}
		const path = await this.app.fileManager.getAvailablePathForAttachment(
			`${file.basename} ${now.label.replace(/:/g, "-")}.jpg`,
			file.path,
		);
		const image = await this.app.vault.createBinary(path, frame);
		const link = this.app.fileManager.generateMarkdownLink(image, file.path);
		this.insertIntoNote(`${link.startsWith("!") ? link : `!${link}`}\n[${now.label}](${now.url})\n\n`);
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
			canPlayHere: (parsed) => this.canPlayHere(parsed),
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
