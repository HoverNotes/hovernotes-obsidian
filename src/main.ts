import {
	editorInfoField,
	FileSystemAdapter,
	MarkdownView,
	Notice,
	Platform,
	Plugin,
	TFile,
	debounce,
	getLanguage,
	normalizePath,
	parseYaml,
	TFolder,
	requestUrl,
	type ObsidianProtocolData,
	type WorkspaceLeaf,
} from "obsidian";
import { newestOf, newSince, WhatsNewModal } from "./whats-new";
import { type CaptionTrack, type Cue, parseCaptions, readableLines } from "./captions";
import { removeEntryPoints, showInNotes, showOnNewTabs } from "./entry-points";
import { HoverNotesLibraryView, type LibraryItem, VIEW_TYPE_HOVERNOTES_LIBRARY } from "./library-view";
import { AiNotes, gapAfter } from "./ai-notes";
import { editorOf, liveNotesExtension } from "./live-notes";
import { createLivePreviewExtension } from "./live-preview";
import { SUBTITLE_EXTENSIONS, type SubtitleFile } from "./local-video";
import { cleanPageTitle, NewVideoNoteModal, type NewVideoNoteResult, type NewVideoNoteStart } from "./new-video-note-modal";
import { KeyboardBar } from "./keyboard-bar";
import { addLogoIcon, LOGO_ICON } from "./logo";
import { NoteControls } from "./note-controls";
import { addDetails, isNewNote, type NoteDetails, saysItsVideo, today, videoTags } from "./note-details";
import { PhonePlayer } from "./phone-player";
import { createHoverNotesPostProcessor } from "./post-processor";
import { HoverNotesSettingTab } from "./settings";
import { buildVideoHeaderElement, REFRESH_HEADER, type VideoHeaderCallbacks } from "./video-header";
import { TimestampPickerModal } from "./timestamp-modal";
import { buildTranscriptSidecar, escapeMarkdown, extractWikilinkTarget, parseTranscriptSidecar } from "./transcript";
import { TranscriptSearchModal } from "./transcript-modal";
import {
	HoverNotesWatchView,
	VIEW_TYPE_HOVERNOTES_WATCH,
	highlightCurrentMoment,
	type TranscriptSource,
} from "./watch-view";
import {
	DEFAULT_SETTINGS,
	type HoverNotesSettings,
	type ParsedVideoUrl,
	type PictureFormat,
	type PlaybackRequest,
	type TimestampMatch,
	type VideoDetails,
	type WatchProgress,
	type PlayerTarget,
} from "./types";
import type { VideoPlayer } from "./webview-video";
import {
	buildTimestampUrl,
	buildHoverNotesHandoffUrl,
	encodePath,
	extractTimestampsFromMarkdown,
	findLatestTimestamp,
	findNoteVideo,
	formatMoment,
	formatTimestamp,
	isMediaFile,
	parseUrlTimeParam,
	parseVideoUrl,
	resumePoint,
	sanitizeNoteFilename,
	writeTimestamp,
} from "./video-url";
import { setLanguage, siteName, t } from "./i18n";

/** Where this computer keeps the videos that notes only know by name. */
const LOCAL_VIDEOS_KEY = "hovernotes-local-videos";
const LOCAL_SUBTITLES_KEY = "hovernotes-local-subtitles";
/** Kept on this computer, not in the vault: it changes every few seconds and would sync. */
const PROGRESS_KEY = "hovernotes-progress";
const PROGRESS_LIMIT = 500;
const PROGRESS_EVERY_MS = 5000;
const TRANSCRIPT_OPEN_KEY = "hovernotes-transcript-open";
const TRANSCRIPT_LANGUAGE_KEY = "hovernotes-transcript-language";
/** Where HoverNotes keeps transcripts too. */
const TRANSCRIPT_FOLDER = "hover-notes-transcripts";
const IMAGES_FOLDER = "hover-notes-images";
/** They write timestamps as code blocks, and show them themselves. */
const TIMESTAMP_BLOCK_PLUGINS = ["obsidian-timestamp-notes", "smart-media-notes"];
const PICKED_SUBTITLES = "file:picked";
const OLD_PLAYER = "hovernotes-video-player";

interface ActiveNoteMeta {
	file: TFile;
	source?: string;
	/** `source` is a video for certain. Otherwise it's a page that can be an article. */
	sureVideo: boolean;
	title?: string;
	author?: string;
	docId?: string;
	transcriptProp?: unknown;
}

/** A narrower window gets the video above the note instead of two cramped columns. */
const SIDE_BY_SIDE_WIDTH = 600;
/** A note made this long before the video came on was made for it. */
const NEW_NOTE_MS = 10 * 60_000;

export default class HoverNotesPlugin extends Plugin {
	settings: HoverNotesSettings = { ...DEFAULT_SETTINGS };
	/** The note the video was opened from. */
	private noteLeaf: WorkspaceLeaf | null = null;
	/** The note they were in last. */
	private lastNote: WorkspaceLeaf | null = null;
	private progressSavedAt = 0;
	private newNote: NewVideoNoteModal | null = null;
	/** There were saved settings when the plugin started. */
	private usedBefore = false;
	aiNotes!: AiNotes;
	private readonly phonePlayer = new PhonePlayer({
		bar: new KeyboardBar(this.app),
		onTimestamp: () => this.insertTimestamp(),
		onOpenInBrowser: (url, seconds) =>
			window.open(buildHoverNotesHandoffUrl(url, { seconds, docId: this.getActiveNoteMeta()?.docId }), "_external"),
		onChanged: () => this.markWatching(),
		onTick: (target, note, seconds, duration) => {
			this.saveProgress(target.progressKey ?? target.parsed.videoKey, seconds, duration);
			highlightCurrentMoment(note.contentEl, target.parsed.videoKey, seconds);
		},
		skipSeconds: () => this.settings.skipSeconds,
		noteVideoKey: (note) => this.noteVideoKey(note),
	});
	/** A note is on its way to the place beside the video. */
	private opening: Promise<MarkdownView | null> | null = null;
	/** Tabs that had a note when we last looked. */
	private readonly noteTabs = new WeakSet<WorkspaceLeaf>();
	private readonly noteControls = new NoteControls(this.app, {
		onAiNotes: () => void this.aiNotes.toggleIn(this.shownNote()?.file ?? null),
		onCrop: () => void this.cropScreenshot(),
		onClip: () => this.getWatchView()?.toggleClip(),
		onTimestamp: () => this.insertTimestamp(),
		onScreenshot: () => void this.insertScreenshot(),
		togglePlay: () => this.getWatchView()?.togglePlay(),
		skip: (direction) => this.getWatchView()?.skip(direction),
		nextSpeed: () => this.getWatchView()?.nextSpeed(),
		skipSeconds: () => this.settings.skipSeconds,
	});
	/** The video each note had when it last changed. */
	private readonly noteVideos = new WeakMap<TFile, string | undefined>();
	private readonly refreshLibrary = debounce(() => {
		for (const { view } of this.app.workspace.getLeavesOfType(VIEW_TYPE_HOVERNOTES_LIBRARY)) {
			if (view instanceof HoverNotesLibraryView) view.refresh();
		}
	}, 500);

	private showLibraryChanges(): void {
		for (const { view } of this.app.workspace.getLeavesOfType(VIEW_TYPE_HOVERNOTES_LIBRARY)) {
			if (view instanceof HoverNotesLibraryView) view.refreshIfStale();
		}
	}

	async onload(): Promise<void> {
		setLanguage(getLanguage());
		await this.loadSettings();

		const settingTab = new HoverNotesSettingTab(this.app, this);
		this.aiNotes = new AiNotes({
			app: this.app,
			version: this.manifest.version,
			settings: () => this.settings,
			view: () => this.getWatchView(),
			showNote: async () => (await this.noteToWriteIn())?.file ?? null,
			goTo: (file) => void this.showBeside(file),
			savePicture: async (file, jpeg, seconds, url, caption) =>
				this.savePicture(file, Uint8Array.from(atob(jpeg), (ch) => ch.charCodeAt(0)).buffer, "jpeg", seconds, url, caption),
			addDetails: (file) => this.addVideoDetails(file),
			onAccountChange: () => settingTab.refresh(),
			// Not in the public typings.
			closeSettings: () => (this.app as unknown as { setting?: { close?: () => void } }).setting?.close?.(),
		});
		this.registerObsidianProtocolHandler("hovernotes-open", (params) => void this.openFromLink(params));
		this.registerObsidianProtocolHandler("hovernotes-connect", (params) => void this.aiNotes.onSignInLink(params));
		for (const event of ["keydown", "pointerdown", "wheel"] as const) {
			this.registerDomEvent(activeDocument, event, ({ target }) => this.aiNotes.busy(target), { passive: true, capture: true });
		}
		this.registerEditorExtension(liveNotesExtension);

		this.registerView(
			VIEW_TYPE_HOVERNOTES_WATCH,
			(leaf) =>
				new HoverNotesWatchView(leaf, {
					onTimestamp: () => this.insertTimestamp(),
					onScreenshot: () => void this.insertScreenshot(),
					onCrop: () => void this.cropScreenshot(),
					onCroppedScreenshot: (picture, seconds, format) => {
						void this.addPicture(picture, format, seconds);
						return this.settings.pauseOnAdd;
					},
					onClip: (seconds, end) => this.insertClip(seconds, end),
					onQuote: (text, seconds) => this.insertQuote(text, seconds),
					backToNote: () => {
						const note = this.noteInView();
						if (note) this.app.workspace.setActiveLeaf(note.leaf, { focus: true });
					},
					skipSeconds: () => this.settings.skipSeconds,
					transcript: this.createTranscriptSource(),
					findSubtitles: (target) => this.findSubtitles(target),
					onSubtitlePicked: (target, path) => {
						const known = (this.app.loadLocalStorage(LOCAL_SUBTITLES_KEY) as Record<string, string> | null) ?? {};
						this.app.saveLocalStorage(LOCAL_SUBTITLES_KEY, { ...known, [target.progressKey ?? target.parsed.videoKey]: path });
						this.getWatchView()?.reloadTranscript(PICKED_SUBTITLES);
					},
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
					onTick: (target, seconds, duration) => {
						this.saveProgress(target.progressKey ?? target.parsed.videoKey, seconds, duration);
						for (const note of this.notesInUse()) highlightCurrentMoment(note.contentEl, target.parsed.videoKey, seconds);
						this.placeButtons();
					},
					onNewLesson: () => {
						this.markWatching();
						this.placeButtons();
					},
					onShownOrHidden: () => this.markWatching(),
					aiNotes: { toggle: () => void this.aiNotes.toggle(), label: () => this.aiNotes.label },
					onTakeNotes: () => void this.takeNotes(),
					onNewNote: () => this.openNewNoteModal(),
					getMoments: (videoKey) => this.getMoments(videoKey),
					getProgress: (videoKey) => this.progress()[videoKey] ?? null,
					onClosed: () => {
						this.setNoteLeaf(null);
						this.placeButtons();
						this.refreshLibrary();
					},
				}),
		);

		this.registerView(
			VIEW_TYPE_HOVERNOTES_LIBRARY,
			(leaf) =>
				new HoverNotesLibraryView(leaf, {
					items: () => this.libraryItems(),
					onOpen: (item) => void this.openFromLibrary(item),
					onNew: () => this.openNewNoteModal(),
				}),
		);
		addLogoIcon();
		this.addRibbonIcon(LOGO_ICON, t("Open video library"), () => void this.openLibrary());
		this.addCommand({ id: "open-library", name: t("Open video library"), callback: () => void this.openLibrary() });

		const headerCallbacks = this.createHeaderCallbacks();

		this.registerMarkdownPostProcessor(
			createHoverNotesPostProcessor({
				...headerCallbacks,
				getNoteMeta: (sourcePath) => {
					const file = this.app.vault.getFileByPath(sourcePath);
					return file ? { ...this.getNoteMetaForFile(file), ownVideo: this.ownVideo(file) } : {};
				},
			}),
		);

		this.registerMarkdownPostProcessor((el, context) => this.aiNotes.onRender(el, context));

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				this.phonePlayer.follow();
				this.rememberNote();
				this.placeButtons();
				this.syncLivePreviewHeaders();
				this.showLibraryChanges();
			}),
		);
		this.registerEvent(
			this.app.workspace.on("layout-change", () => {
				this.syncLivePreviewHeaders();
				this.closeOldPlayer();
				this.phonePlayer.follow();
				this.showEntryPoints();
				this.placeButtons();
			}),
		);
		this.registerEvent(
			this.app.metadataCache.on("changed", (file) => {
				this.refreshTimestamps(file);
				this.syncLivePreviewHeaders();
				this.showEntryPoints();
				this.refreshLibrary();
				if (this.notesInUse().some((note) => note.file === file)) void this.getWatchView()?.refreshMoments();
			}),
		);
		this.registerEvent(this.app.vault.on("delete", () => this.refreshLibrary()));
		this.registerEvent(
			this.app.vault.on("rename", (file, from) => {
				this.phonePlayer.renamed(from, file.path);
				this.refreshLibrary();
			}),
		);
		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				this.rememberNote();
				this.phonePlayer.follow();
				this.markWatching();
				this.keepVideoInSight();
			}),
		);
		this.app.workspace.onLayoutReady(() => {
			this.rememberNote();
			this.syncLivePreviewHeaders();
			this.refreshLibrary();
			this.closeOldPlayer();
			this.showEntryPoints();
			this.keepVideoInSight();
			void this.tellWhatsNew();
		});

		this.registerEditorExtension(
			createLivePreviewExtension({
				getSettings: () => this.settings,
				ownVideo: (state) => this.ownVideo(state.field(editorInfoField, false)?.file),
				onPlay: (req) => void this.handlePlayback(req),
				showsBlocks: () => !this.hasPlugin(TIMESTAMP_BLOCK_PLUGINS),
			}),
		);

		this.addCommand({
			id: "new-video-note",
			name: t("New video note"),
			callback: () => this.openNewNoteModal(),
		});

		this.registerEvent(
			this.app.workspace.on("file-menu", (menu, file) => {
				if (file instanceof TFolder) {
					menu.addItem((item) =>
						item
							.setTitle(t("New video note"))
							.setIcon("file-video")
							.setSection("action-primary")
							.onClick(() => this.openNewNoteModal(undefined, file)),
					);
					return;
				}
				if (!(file instanceof TFile) || !isMediaFile(file.name)) return;
				menu.addItem((item) =>
					item
						.setTitle(this.isAudio(file) ? t("Take notes on this recording") : t("Take notes on this video"))
						.setIcon(this.isAudio(file) ? "file-audio" : "file-video")
						.onClick(() => void this.createVideoNote(this.noteForFile(file))),
				);
			}),
		);

		this.addCommand({
			id: "insert-timestamp",
			icon: "clock",
			name: t("Insert timestamp from video player"),
			checkCallback: (checking) => {
				// Clicking the video moves focus out of the note, and this has to keep working then.
				const watching = !!this.player()?.playback();
				const editor = this.app.workspace.activeEditor?.editor;
				if (!watching && !editor) return false;
				if (checking) return true;
				if (watching || !editor) {
					this.insertTimestamp();
					return;
				}
				const meta = this.getActiveNoteMeta();
				if (meta?.source) {
					editor.replaceSelection(`${writeTimestamp(this.settings.timestampPattern, "00:00", buildTimestampUrl(meta.source, 0), meta.title)} `);
					new Notice(t("No video is playing here, so this timestamp starts at 00:00."));
					return;
				}
				new Notice(t("Open a video first."));
			},
		});

		type Watching = HoverNotesWatchView;
		const watchCommands: [id: string, name: string, run: (view: Watching) => void, can?: (view: Watching) => boolean][] = [
			["take-notes", t("Open this video's note, or start one"), () => void this.takeNotes()],
			["ai-notes", t("Start or stop AI Notes"), () => void this.aiNotes.toggle()],
			["insert-screenshot", t("Insert screenshot from video"), () => void this.insertScreenshot()],
			["copy-screenshot", t("Copy screenshot"), () => void this.copyScreenshot()],
			["crop-screenshot", t("Insert part of the picture from video"), () => void this.cropScreenshot()],
			["clip", t("Start or end a clip"), (view) => view.toggleClip()],
			["toggle-transcript", t("Show or hide the transcript"), (view) => view.toggleTranscript()],
			[
				"quote-now",
				t("Add what was just said"),
				(view) => {
					if (!view.quoteNow()) new Notice(t("This video has no transcript."));
				},
			],
			["next-frame", t("Next frame"), (view) => view.stepFrame(1)],
			["previous-frame", t("Previous frame"), (view) => view.stepFrame(-1)],
			[
				"add-video-details",
				t("Add video details to this note"),
				() => {
					const file = this.noteInView()?.file;
					if (file) void this.addVideoDetails(file, "all");
				},
				() => {
					const note = this.noteInView();
					return !!note?.file && this.missingDetails(note.file, note.editor.getValue(), "all") !== null;
				},
			],
			["repeat-clip", t("Repeat the clip"), (view) => view.toggleRepeat(), (view) => view.canRepeat],
		];
		for (const [id, name, run, can] of watchCommands) {
			this.addCommand({
				id,
				name,
				checkCallback: (checking) => {
					const view = this.getWatchView();
					if (!view?.videoKey || can?.(view) === false) return false;
					if (!checking) run(view);
					return true;
				},
			});
		}

		// These work in the phone player too.
		const playerCommands: [id: string, icon: string, name: string, run: (player: HoverNotesWatchView | PhonePlayer) => void][] = [
			["copy-timestamp", "copy", t("Copy timestamp"), () => void this.copyTimestamp()],
			["play-pause", "play", t("Play or pause video"), (player) => player.togglePlay()],
			["back-10", "rotate-ccw", t("Go back"), (player) => player.skip(-1)],
			["forward-10", "rotate-cw", t("Go forward"), (player) => player.skip(1)],
			["speed-up", "chevrons-up", t("Speed up"), (player) => player.changeSpeed(1)],
			["speed-down", "chevrons-down", t("Slow down"), (player) => player.changeSpeed(-1)],
			["speed-reset", "gauge", t("Normal speed"), (player) => player.setSpeed(1)],
		];
		for (const [id, icon, name, run] of playerCommands) {
			this.addCommand({
				id,
				icon,
				name,
				checkCallback: (checking) => {
					const player = this.player();
					if (!player?.videoKey) return false;
					if (!checking) run(player);
					return true;
				},
			});
		}

		this.addCommand({
			id: "open-source-video",
			name: t("Open video for current note"),
			checkCallback: (checking) => {
				const meta = this.getActiveNoteMeta();
				if (!meta?.source) return false;
				if (!checking) void this.watchNote(meta);
				return true;
			},
		});

		this.addCommand({
			id: "continue-in-browser",
			name: t("Continue in HoverNotes (browser)"),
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
			name: t("Search video transcript"),
			checkCallback: (checking) => {
				const view = this.getWatchView();
				if (view?.videoKey) {
					if (!checking) view.searchTranscript();
					return true;
				}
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
			name: t("Jump to timestamp in current note"),
			editorCallback: (editor, ctx) => {
				const content = editor.getValue();
				const timestamps = extractTimestampsFromMarkdown(content, this.ownVideo(ctx.file));
				if (timestamps.length === 0) {
					new Notice(t("This note has no timestamps."));
					return;
				}
				const meta = this.getActiveNoteMeta();
				new TimestampPickerModal(this.app, timestamps, (item) => {
					const at = { line: item.lineNumber - 1, ch: 0 };
					// Obsidian lays out a table again, in the file too, once the cursor is in it.
					const inTable = (ctx.file && this.app.metadataCache.getFileCache(ctx.file)?.sections)?.some(
						({ type, position }) => type === "table" && position.start.line <= at.line && position.end.line >= at.line,
					);
					if (!inTable) editor.setCursor(at);
					editor.scrollIntoView({ from: at, to: at }, true);
					void this.handlePlayback({
						url: item.url,
						seconds: item.seconds,
						end: item.end,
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
			name: t("Open video player"),
			callback: () => {
				if (this.phonePlayer.videoKey) return;
				const view = this.getWatchView();
				const meta = this.getActiveNoteMeta();
				if (view) void this.app.workspace.revealLeaf(view.leaf);
				else if (meta?.source) void this.handlePlayback({ url: meta.source, title: meta.title });
				else new Notice(t("Open a note that has a video first."));
			},
		});

		this.addSettingTab(settingTab);
	}

	onunload(): void {
		this.noteControls.hide();
		removeEntryPoints(this.app);
		this.aiNotes.close();
		this.phonePlayer.close();
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) {
				leaf.view.containerEl.removeClass("hn-is-watching");
				leaf.view.contentEl
					.querySelectorAll(".hn-video-header-live")
					.forEach((node) => node.remove());
			}
		});
	}

	/** Once after an update that brings something people should know about. */
	private async tellWhatsNew(): Promise<void> {
		if (!Platform.isDesktopApp) return;
		const { seenVersion: seen, showWhatsNew } = this.settings;
		const now = this.manifest.version;
		const newest = newestOf(seen, now);
		if (newest === seen) return;
		this.settings.seenVersion = newest;
		await this.saveData(this.settings);
		// Nothing is new to someone who just installed the plugin.
		const updated = seen !== null || this.usedBefore || Object.keys(this.progress()).length > 0;
		const news = newSince(seen, now);
		if (updated && showWhatsNew && news.length > 0) new WhatsNewModal(this.app, news).open();
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<HoverNotesSettings> | null;
		this.usedBefore = loaded !== null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.rerenderOpenMarkdownViews();
		this.getWatchView()?.showSkip();
		this.placeButtons();
	}

	private async createVideoNote(result: NewVideoNoteResult): Promise<void> {
		const file = await this.createNoteFile(result);
		const view = await this.openNote(file);
		// Obsidian puts the cursor above the title.
		view?.editor.setCursor(view.editor.lastLine(), 0);
		const parsed = parseVideoUrl(result.url);
		if (parsed && this.playsBesideNote(parsed)) {
			await this.handlePlayback({
				url: result.url,
				seconds: result.seconds,
				title: result.title,
				author: result.author,
			});
		}
	}

	private async createNoteFile(result: NewVideoNoteResult): Promise<TFile> {
		const folder = result.folder.replace(/^\/+|\/+$/g, "");
		if (folder) {
			const existingFolder = this.app.vault.getAbstractFileByPath(normalizePath(folder));
			if (!existingFolder) {
				await this.app.vault.createFolder(normalizePath(folder));
			}
		}

		const name = sanitizeNoteFilename(result.title);
		const basePath = folder ? `${folder}/${name}` : name;
		let targetPath = normalizePath(`${basePath}.md`);
		let suffix = 2;
		while (this.app.vault.getAbstractFileByPath(targetPath)) {
			targetPath = normalizePath(`${basePath} ${suffix}.md`);
			suffix += 1;
		}

		// A "#" after a space at the end would close the heading instead of showing.
		const heading = escapeMarkdown(result.title).replace(/ (#+)$/, " \\$1");
		const content = `${addDetails("", this.detailsOf(result.url, result.title, result.author))?.text ?? ""}# ${heading}\n\n`;

		const file = await this.app.vault.create(targetPath, content);
		this.rememberFileOf(result.url, targetPath);
		return file;
	}

	/** Two notes can have a "lecture.mp4" of their own. */
	private rememberFileOf(url: string, notePath: string): void {
		const parsed = parseVideoUrl(url);
		const path = parsed?.localPath ? this.knownLocalVideos()[parsed.videoKey] : undefined;
		if (parsed && path) this.rememberLocalVideo(parsed.videoKey, path, notePath);
	}

	/** Where Obsidian would open it, but never on top of the video. */
	private async openNote(file: TFile): Promise<MarkdownView | null> {
		const { workspace } = this.app;
		const video = workspace.getActiveViewOfType(HoverNotesWatchView)?.leaf;
		const leaf = video ? this.leafBeside(video) : workspace.getLeaf(false);
		// `handlePlayback` is about to put it beside the video.
		this.noteTabs.add(leaf);
		await leaf.openFile(file);
		return leaf.view instanceof MarkdownView ? leaf.view : null;
	}

	/** From a note without a video: ask for one, add it to the note and watch it there. */
	private addVideoTo(note: MarkdownView): void {
		const { file } = note;
		if (!file) return;
		new NewVideoNoteModal(
			this.app,
			"",
			(parsed) => this.playsBesideNote(parsed),
			(path) => this.sourceForPickedFile(path),
			async (result) => {
				await this.linkVideo(file, result);
				if (note.file === file) this.app.workspace.setActiveLeaf(note.leaf, { focus: true });
				await this.handlePlayback({ url: result.url, title: result.title || undefined, author: result.author });
			},
			undefined,
			true,
		).open();
	}

	private async linkVideo(file: TFile, { url, title, author }: NewVideoNoteResult): Promise<void> {
		const details = { ...this.detailsOf(url, title, author), created: today(new Date(file.stat.ctime)) };
		const withVideo = (note: string): ReturnType<typeof addDetails> => {
			let own: Record<string, unknown> | null = null;
			try {
				own = parseYaml(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(note)?.[1] ?? "") as Record<string, unknown> | null;
			} catch {
				// Obsidian can't read them either. The link goes in as one more line.
			}
			// A `source` can be the article the note is about.
			const free = ["source", "video", "media"].find((name) => !own?.[name]) ?? "source";
			return addDetails(note, details, free);
		};
		await this.editStart(file, withVideo);
		this.rememberFileOf(url, file.path);
	}

	/** The button at the top of a note. */
	private async onNoteButton(note: MarkdownView): Promise<void> {
		const { file } = note;
		if (!file) return;
		if (!this.hasVideo(note)) {
			this.addVideoTo(note);
			return;
		}
		const meta = this.getNoteMetaForFile(file);
		const parsed = parseVideoUrl(meta.source);
		const watch = this.getWatchView();
		if (watch && parsed && watch.progressKey === this.progressKey(parsed, file.path)) {
			// It's open already: show it, where it was.
			await this.app.workspace.revealLeaf(watch.leaf);
			await this.showBeside(file);
			return;
		}
		this.app.workspace.setActiveLeaf(note.leaf, { focus: true });
		await this.watchNote(meta);
	}

	private showEntryPoints(): void {
		showOnNewTabs(this.app, () => this.openNewNoteModal());
		showInNotes(this.app, {
			hasVideo: (note) => this.hasVideo(note),
			onPress: (note) => void this.onNoteButton(note),
		});
	}

	private openNewNoteModal(start?: NewVideoNoteStart, folder?: TFolder): void {
		const activeFolder = (folder ?? this.app.workspace.getActiveFile()?.parent)?.path ?? "";
		const defaultFolder = activeFolder === "/" ? "" : activeFolder;
		this.newNote = new NewVideoNoteModal(
			this.app,
			defaultFolder,
			(parsed) => this.playsBesideNote(parsed),
			(path) => this.sourceForPickedFile(path),
			(result) => this.createVideoNote(result),
			start,
		);
		this.newNote.open();
	}

	/**
	 * `obsidian://hovernotes-open?url=…&t=…&title=…`, from a bookmark button, another app or any web page. So it opens a
	 * note they have, with that note's own link, or fills in a new one and waits.
	 */
	private async openFromLink({ url = "", t: time, title = "" }: ObsidianProtocolData): Promise<void> {
		const parsed = /^https?:\/\//i.test(url) && url.length <= 2000 ? parseVideoUrl(url) : null;
		if (!parsed) {
			new Notice(t("That doesn't look like a video link."));
			return;
		}
		const seconds = parseUrlTimeParam(time) || parsed.seconds;
		const note = await this.findVideoNote(parsed.videoKey);
		if (!note) {
			if (this.newNote?.inUse) return;
			this.newNote?.close();
			this.openNewNoteModal({ url: buildTimestampUrl(parsed.originalUrl, 0), title: cleanPageTitle(title), seconds });
			return;
		}
		const { workspace } = this.app;
		const open = workspace.getLeavesOfType("markdown").find(({ view }) => view instanceof MarkdownView && view.file === note.file);
		if (open) {
			await workspace.revealLeaf(open);
			workspace.setActiveLeaf(open, { focus: true });
		} else {
			await this.openNote(note.file);
		}
		// A video that only plays in the browser is where they just came from.
		const own = parseVideoUrl(note.source);
		if (own && this.playsBesideNote(own)) await this.watchNote(note, seconds || undefined);
	}

	/** The note about this video: one that's open, or the one they changed last. */
	private async findVideoNote(videoKey: string): Promise<ActiveNoteMeta | null> {
		const { vault, metadataCache, workspace } = this.app;
		await new Promise<void>((resolve) => workspace.onLayoutReady(resolve));
		// The link may have started Obsidian, which is then still reading the notes.
		for (let i = 0; i < 40 && vault.getMarkdownFiles().some((file) => !metadataCache.getFileCache(file)); i++) await sleep(250);
		const open = new Set(workspace.getLeavesOfType("markdown").map(({ view }) => (view instanceof MarkdownView ? view.file : null)));
		const notes = vault
			.getMarkdownFiles()
			.map((file) => this.getNoteMetaForFile(file))
			.filter((meta) => parseVideoUrl(meta.source)?.videoKey === videoKey);
		notes.sort((a, b) => Number(open.has(b.file)) - Number(open.has(a.file)) || b.file.stat.mtime - a.file.stat.mtime);
		return notes[0] ?? null;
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

	private hasPlugin(ids: string[]): boolean {
		// Not in the public typings.
		const { plugins } = this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } };
		return ids.some((id) => plugins?.enabledPlugins?.has(id));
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
			file: { src: path && this.resourceUrl(path), vaultPath: null },
			vaultFile: null,
		};
	}

	private progressKey(parsed: ParsedVideoUrl, sourcePath: string): string {
		if (!parsed.localPath) return parsed.videoKey;
		const { file } = this.locateLocalVideo(parsed, sourcePath);
		return `local:${file.vaultPath ?? (file.src ? this.pathOf(file.src) : parsed.localPath)}`;
	}

	private async playLocalVideo(found: ParsedVideoUrl, req: PlaybackRequest): Promise<void> {
		const meta = this.getActiveNoteMeta();
		const { parsed, file } = this.locateLocalVideo(found, meta?.file.path ?? "");
		const target: PlayerTarget = {
			parsed,
			file,
			end: req.end,
			progressKey: this.progressKey(found, meta?.file.path ?? ""),
			title: req.title ?? meta?.title,
			author: req.author ?? meta?.author,
		};
		if (!Platform.isDesktopApp) {
			if (file.vaultPath) this.playOnPhone(target);
			else new Notice(t("This video is on your computer. Open the note there to watch it."));
			return;
		}
		const view = await this.openWatchView(parsed.videoKey);
		if (!view) return;
		const shown = view.show(target);
		this.markWatching();
		await shown;
	}

	/**
	 * The sidebar player: gone from computers since 1.3.0 and from phones since 2.5.0. After an update,
	 * Obsidian puts it back a moment after the plugin loads.
	 */
	private closeOldPlayer(): void {
		this.app.workspace.detachLeavesOfType(OLD_PLAYER);
	}

	/** Puts the video at the top of its note. False when there's no note to put it in. */
	private playOnPhone(target: PlayerTarget): boolean {
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		const note = active ?? this.findNoteLeaf(target.parsed.videoKey)?.view;
		if (!(note instanceof MarkdownView)) return false;
		this.phonePlayer.show(target, note);
		return true;
	}

	/** The video that is open: beside the note on a computer, at the top of it on a phone. */
	private player(): HoverNotesWatchView | PhonePlayer | null {
		return this.phonePlayer.videoKey ? this.phonePlayer : this.getWatchView();
	}

	private getNoteMetaForFile(file: TFile): ActiveNoteMeta {
		const cache = this.app.metadataCache.getFileCache(file);
		const fm: Record<string, unknown> | undefined = cache?.frontmatter;
		const rawDocId = fm?.["hovernotes-id"];
		const video = findNoteVideo(fm);
		return {
			file,
			source: video?.url,
			sureVideo: video?.sure ?? false,
			title: typeof fm?.title === "string" ? fm.title.trim() : file.basename,
			author: typeof fm?.author === "string" ? fm.author.trim() : undefined,
			docId: typeof rawDocId === "string" ? rawDocId.trim() : undefined,
			transcriptProp: fm?.transcript,
		};
	}

	/** The video that `[04:12]()` in this note means. */
	private ownVideo(file: TFile | null | undefined): string | undefined {
		if (!file) return undefined;
		const meta = this.getNoteMetaForFile(file);
		return this.isVideoNote(meta) ? meta.source : undefined;
	}

	/** On a site we don't know, its timestamps or the video that plays say that its link is a video and not an article. */
	private hasVideo({ file, data }: MarkdownView): boolean {
		if (!file) return false;
		const meta = this.getNoteMetaForFile(file);
		const key = parseVideoUrl(meta.source)?.videoKey;
		return !!key && (key === this.getWatchView()?.videoKey || this.isVideoNote(meta, data));
	}

	/** When a note gets another video, its timestamps with an empty link change with it. */
	private refreshTimestamps(file: TFile): void {
		const video = this.ownVideo(file);
		if (this.noteVideos.has(file) && this.noteVideos.get(file) === video) return;
		this.noteVideos.set(file, video);
		for (const { view } of this.app.workspace.getLeavesOfType("markdown")) {
			if (view instanceof MarkdownView && view.file === file) editorOf(view).dispatch({});
		}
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
			return findLatestTimestamp(content, this.ownVideo(abstractFile));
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
			new Notice(t("This note has no transcript."));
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
			new Notice(t("This transcript is empty."));
			return;
		}

		new TranscriptSearchModal(this.app, segments, (segment) => {
			if (!meta.source) {
				new Notice(t("This note has no video link."));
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
		// The note's own link can have a time in it too.
		const url = req.seconds !== undefined && /^https?:/i.test(req.url) ? buildTimestampUrl(req.url, req.seconds) : req.url;
		const parsed = parseVideoUrl(url, req.seconds ?? null);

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
			const target: PlayerTarget = {
				parsed,
				end: req.end,
				title: req.title ?? activeMeta?.title,
				author: req.author ?? activeMeta?.author,
			};
			if (Platform.isDesktopApp) {
				const view = await this.openWatchView(parsed.videoKey);
				if (view) {
					const shown = view.show(target);
					this.markWatching();
					await shown;
					return;
				}
			} else if (this.playOnPhone(target)) return;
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
	 * so those stay in the browser. Mobile has no webview: YouTube, Vimeo and files in the vault only.
	 */
	private canPlayHere(parsed: ParsedVideoUrl): boolean {
		if (parsed.embedUrl || parsed.localPath) return true;
		return Platform.isDesktopApp && parsed.platform !== "udemy";
	}

	private playsBesideNote(parsed: ParsedVideoUrl): boolean {
		if (parsed.localPath) return true;
		return this.settings.playbackMode === "side-player" && this.canPlayHere(parsed);
	}

	private getWatchView(): HoverNotesWatchView | null {
		const views = this.app.workspace.getLeavesOfType(VIEW_TYPE_HOVERNOTES_WATCH).map((leaf) => leaf.view);
		return views.find((view) => view instanceof HoverNotesWatchView) ?? null;
	}

	private getWatchedNote(): MarkdownView | null {
		const view = this.noteLeaf?.view;
		return view instanceof MarkdownView && view.contentEl.isConnected ? view : null;
	}

	private rememberNote(): void {
		this.lastNote = this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf ?? this.lastNote;
	}

	/** The note they can see, and of those the one they were in last. What they add goes in there. */
	private shownNote(): MarkdownView | null {
		const leaves = [this.lastNote, this.noteLeaf, ...this.app.workspace.getLeavesOfType("markdown")];
		for (const leaf of leaves) {
			const view = leaf?.view;
			if (view instanceof MarkdownView && view.containerEl.isShown()) return view;
		}
		return null;
	}

	/** With none on screen, the video's own note, if that is open. */
	private noteInView(): MarkdownView | null {
		const shown = this.shownNote();
		if (shown) return shown;
		const key = this.getWatchView()?.videoKey;
		if (!this.getWatchedNote() && key) this.setNoteLeaf(this.findNoteLeaf(key));
		return this.getWatchedNote();
	}

	/** The video's own note, and the one they are writing in when that is another. */
	private notesInUse(): MarkdownView[] {
		const notes = [this.getWatchedNote(), this.noteInView()].filter((note) => note !== null);
		return notes.filter((note, i) => notes.findIndex((other) => other.file === note.file) === i);
	}

	/** Put the video beside the note, on the side they chose, with the video the larger of the two. */
	private async openWatchView(videoKey: string): Promise<HoverNotesWatchView | null> {
		const { workspace } = this.app;
		const own =
			workspace.getActiveViewOfType(MarkdownView)?.leaf ??
			this.getWatchedNote()?.leaf ??
			this.findNoteLeaf(videoKey);
		// Any note they can see shows where the video goes, also when it's about something else.
		const note = own ?? this.shownNote()?.leaf ?? null;
		const open = this.getWatchView()?.leaf ?? workspace.getLeavesOfType(VIEW_TYPE_HOVERNOTES_WATCH)[0];
		if (open) {
			// It may be behind another tab, or in a closed sidebar, where Obsidian may not have loaded it yet.
			if (!(open.view instanceof HoverNotesWatchView && open.view.containerEl.isShown())) await workspace.revealLeaf(open);
			this.setNoteLeaf(note && (await this.besideVideo(note, open)));
			return open.view instanceof HoverNotesWatchView ? open.view : null;
		}

		if (this.settings.videoPlace === "window") {
			const popout = workspace.openPopoutLeaf();
			await popout.setViewState({ type: VIEW_TYPE_HOVERNOTES_WATCH, active: false });
			this.setNoteLeaf(note);
			return popout.view instanceof HoverNotesWatchView ? popout.view : null;
		}

		// A note in a sidebar leaves the middle of the window for the video.
		const inSidebar = note?.getRoot() === workspace.leftSplit || note?.getRoot() === workspace.rightSplit;
		const split = note && !inSidebar;
		const width = note?.view.containerEl.clientWidth ?? 0;
		const sideBySide = this.fitsBeside(width);
		const leaf = split
			? workspace.createLeafBySplit(note, sideBySide ? "vertical" : "horizontal", !(sideBySide && this.settings.videoPlace === "right"))
			: workspace.getLeaf("tab");
		await leaf.setViewState({ type: VIEW_TYPE_HOVERNOTES_WATCH, active: false });
		if (!split) await workspace.revealLeaf(leaf);
		if (split) {
			this.shareRoom(leaf, note, sideBySide);
		}
		if (note) workspace.setActiveLeaf(note, { focus: true });
		this.setNoteLeaf(note);
		return leaf.view instanceof HoverNotesWatchView ? leaf.view : null;
	}

	private fitsBeside(width: number): boolean {
		if (this.settings.videoPlace === "above") return false;
		return width === 0 || width >= SIDE_BY_SIDE_WIDTH;
	}

	private shareRoom(video: WorkspaceLeaf, note: WorkspaceLeaf, sideBySide: boolean): void {
		// Not in the public typings; without it the split is an even 50/50.
		const size = (item: WorkspaceLeaf, percent: number): void =>
			(item.parent as unknown as { setDimension?: (n: number) => void }).setDimension?.(percent);
		size(video, sideBySide ? 60 : 50);
		size(note, sideBySide ? 40 : 50);
	}

	/** Tabs of one group cover each other. Then the note moves out, and the video plays on. */
	private async besideVideo(note: WorkspaceLeaf, video: WorkspaceLeaf): Promise<WorkspaceLeaf> {
		if (note.parent !== video.parent || !(note.view instanceof MarkdownView)) return note;
		const { workspace } = this.app;
		await note.view.save();
		const leaf = this.leafBeside(video);
		this.noteTabs.add(leaf);
		await leaf.setViewState(note.getViewState(), note.getEphemeralState());
		if (this.lastNote === note) this.lastNote = leaf;
		note.detach();
		workspace.setActiveLeaf(leaf, { focus: true });
		return leaf;
	}

	/** An empty place for a note: the pane next to the video if there is one, or else a new one. */
	private leafBeside(video: WorkspaceLeaf): WorkspaceLeaf {
		const { workspace } = this.app;
		const { rootSplit } = workspace;
		const inMain = video.getRoot() === rootSplit;
		let next: WorkspaceLeaf | null = null;
		workspace.iterateRootLeaves((leaf) => {
			if (leaf.getRoot() !== rootSplit || leaf.parent === video.parent || !leaf.view.containerEl.isShown()) return;
			if (!next || leaf === workspace.getMostRecentLeaf(rootSplit)) next = leaf;
		});
		const beside = (next as WorkspaceLeaf | null) ?? (inMain ? null : workspace.getMostRecentLeaf(rootSplit));
		if (beside) {
			if (beside.view.getViewType() === "empty") return beside;
			workspace.setActiveLeaf(beside);
			return workspace.getLeaf("tab");
		}
		const sideBySide = this.fitsBeside(video.view.containerEl.clientWidth);
		const leaf = workspace.createLeafBySplit(video, sideBySide ? "vertical" : "horizontal", sideBySide && this.settings.videoPlace === "right");
		this.shareRoom(video, leaf, sideBySide);
		return leaf;
	}

	/** This note on screen, next to the video, with the cursor in it. */
	private async showBeside(file: TFile): Promise<MarkdownView | null> {
		const { workspace } = this.app;
		const video = this.getWatchView()?.leaf;
		if (!video) return null;
		let leaf = workspace.getLeavesOfType("markdown").find(({ view }) => view instanceof MarkdownView && view.file === file);
		if (leaf) leaf = await this.besideVideo(leaf, video);
		else {
			leaf = this.leafBeside(video);
			this.noteTabs.add(leaf);
			await leaf.openFile(file);
		}
		await workspace.revealLeaf(leaf);
		workspace.setActiveLeaf(leaf, { focus: true });
		this.lastNote = leaf;
		this.setNoteLeaf(leaf);
		this.placeButtons();
		return leaf.view instanceof MarkdownView ? leaf.view : null;
	}

	/** The note they see, or else this video's own, brought beside the video. It is made when there is none. */
	private noteToWriteIn(): Promise<MarkdownView | null> {
		const shown = this.shownNote();
		if (shown?.file) return Promise.resolve(shown);
		this.opening ??= this.openOwnNote().finally(() => (this.opening = null));
		return this.opening;
	}

	private async openOwnNote(): Promise<MarkdownView | null> {
		const watch = this.getWatchView();
		const key = watch?.progressKey;
		if (!watch || !key) return null;
		const about = (file: TFile): string | null => {
			const parsed = parseVideoUrl(this.getNoteMetaForFile(file).source);
			return parsed && this.progressKey(parsed, file.path);
		};
		// The one the video was opened from may be on a whole course, and not say so.
		const from = this.getWatchedNote()?.file;
		const open = new Set(this.app.workspace.getLeavesOfType("markdown").map(({ view }) => (view instanceof MarkdownView ? view.file : null)));
		const own = this.app.vault
			.getMarkdownFiles()
			.filter((file) => about(file) === key)
			.sort((a, b) => Number(open.has(b)) - Number(open.has(a)) || b.stat.mtime - a.stat.mtime)[0];
		const known = this.aiNotes.note ?? (from && [key, null].includes(about(from)) ? from : null) ?? own;
		if (known) return this.showBeside(known);

		const link = watch.linkTo(0);
		if (!link) return null;
		const parsed = parseVideoUrl(link);
		const page = watch.ownTitle;
		const title =
			parsed?.localPath?.split(/[\\/]/).pop()?.replace(/\.\w+$/, "") ||
			cleanPageTitle(page?.title ?? "") ||
			watch.title ||
			(parsed ? t("{site} video notes", { site: siteName(parsed) }) : t("Video"));
		const folder = this.app.fileManager.getNewFileParent(this.app.workspace.getActiveFile()?.path ?? "").path;
		const file = await this.createNoteFile({ url: buildTimestampUrl(link, 0), title, author: page?.author || undefined, folder: folder === "/" ? "" : folder });
		const view = await this.showBeside(file);
		view?.editor.setCursor(view.editor.lastLine(), 0);
		return view;
	}

	private async takeNotes(): Promise<void> {
		const { note } = this.aiNotes;
		const view = note ? await this.showBeside(note) : await this.noteToWriteIn();
		if (view) this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
	}

	/** Obsidian opens a note in the pane they are in. When that is the video's, the note goes beside it. */
	private keepVideoInSight(): void {
		const { workspace } = this.app;
		const video = this.getWatchView();
		const added = workspace.getLeavesOfType("markdown").filter((leaf) => !this.noteTabs.has(leaf));
		for (const leaf of added) this.noteTabs.add(leaf);
		const leaf = added.find(({ view }) => view === workspace.getActiveViewOfType(MarkdownView));
		if (!leaf || !video?.videoKey || leaf.parent !== video.leaf.parent) return;
		void this.besideVideo(leaf, video.leaf).then((moved) => {
			this.lastNote = moved;
			this.setNoteLeaf(moved);
			this.placeButtons();
		});
	}

	private noteVideoKey(view: MarkdownView): string | null {
		const source = view.file ? this.getNoteMetaForFile(view.file).source : undefined;
		return parseVideoUrl(source)?.videoKey ?? null;
	}

	/** An open note about this video. */
	private findNoteLeaf(videoKey: string): WorkspaceLeaf | null {
		const leaves = this.app.workspace.getLeavesOfType("markdown");
		return leaves.find(({ view }) => view instanceof MarkdownView && this.noteVideoKey(view) === videoKey) ?? null;
	}

	private setNoteLeaf(note: WorkspaceLeaf | null): void {
		this.noteLeaf = note;
		this.markWatching();
	}

	/** The header card repeats what the video pane shows, so hide it on that video's note while the video is on screen. */
	private markWatching(): void {
		const watch = this.getWatchView();
		const playing = this.noteLeaf && watch?.containerEl.isShown() ? watch.videoKey : null;
		for (const { view } of this.app.workspace.getLeavesOfType("markdown")) {
			if (!(view instanceof MarkdownView)) continue;
			const here = view === this.phonePlayer.note ? this.phonePlayer.videoKey : playing;
			view.containerEl.toggleClass("hn-is-watching", !!here && this.noteVideoKey(view) === here);
			// Its Resume button may have a new time.
			view.containerEl.querySelectorAll(".hn-video-header").forEach((el) => el.dispatchEvent(new Event(REFRESH_HEADER)));
		}
		this.showEntryPoints();
	}

	/** What adds to a note is in the note it goes to. With no note on screen, the video offers one. */
	private placeButtons(): void {
		const { buttonsPlace } = this.settings;
		const watch = this.getWatchView();
		if (!watch) {
			this.noteControls.hide();
			return;
		}
		const note = this.shownNote();
		const video = watch.playing;
		this.noteControls.show(buttonsPlace === "video" ? null : note, video && { video, aiNotes: this.aiNotes.labelIn(note?.file ?? null), clip: watch.clipLabel });
		watch.arrange(buttonsPlace !== "note", note ? null : (this.aiNotes.elsewhere ?? { text: t("Open note"), hint: t("Open this video's note, or start one"), on: false }));
	}

	private async getMoments(videoKey: string): Promise<TimestampMatch[]> {
		const files = this.notesInUse().flatMap((note) => note.file ?? []);
		const found = await Promise.all(files.map(async (file) => extractTimestampsFromMarkdown(await this.app.vault.cachedRead(file), this.ownVideo(file))));
		return found.flat().filter((item) => parseVideoUrl(item.url)?.videoKey === videoKey);
	}

	/** Insert at the cursor, or at the end when the cursor was never placed in the note's text. */
	private async insertIntoNote(text: string, onOwnLine = false, into: MarkdownView | null = null): Promise<void> {
		const note = into ?? (await this.noteToWriteIn());
		if (!note) return;
		if (note.getMode() === "preview" && note.file) {
			await this.addToEnd(note, note.file, text);
			return;
		}
		const { editor } = note;
		const details = note.file && this.missingDetails(note.file, editor.getValue());
		// Add to what they selected, never replace it.
		if (editor.somethingSelected()) editor.setCursor(editor.getCursor("to"));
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
		} else if (onOwnLine && editor.getLine(line).trim()) {
			// Don't split the sentence they are writing.
			editor.setCursor({ line, ch: editor.getLine(line).length });
			editor.replaceSelection("\n\n");
		}
		editor.replaceSelection(text);
		// Last, because where the text goes depends on what was in the note.
		if (details) editor.replaceRange(details.text, { line: 0, ch: 0 }, editor.offsetToPos(details.length));
		editor.scrollIntoView({ from: editor.getCursor(), to: editor.getCursor() });
		// On a phone this would bring up the keyboard for someone who is only watching.
		if (Platform.isDesktopApp) editor.focus();
		if (this.settings.pauseOnAdd) this.player()?.pause();
	}

	/** Reading view has no cursor, and Obsidian doesn't save what goes into its editor then. */
	private async addToEnd(view: MarkdownView, file: TFile, text: string): Promise<void> {
		if (this.settings.pauseOnAdd) this.player()?.pause();
		// What they typed just before they changed the view.
		await view.save();
		await this.app.vault.process(file, (note) => {
			const details = this.missingDetails(file, note);
			const before = details ? details.text + note.slice(details.length) : note;
			return before + gapAfter(before) + text;
		});
	}

	private detailsOf(source: string, title?: string, author?: string): NoteDetails {
		return { title, author, source, created: today(), tags: videoTags(source) };
	}

	/**
	 * What a note doesn't say yet about the open video, or null when it's to stay as it is. Unless they chose otherwise,
	 * that is every note with writing in it from before the video.
	 */
	private missingDetails(file: TFile, note: string, notes = this.settings.videoDetails): ReturnType<typeof addDetails> {
		const player = this.player();
		const link = player instanceof PhonePlayer ? player.playback()?.url : player?.linkTo(0);
		const key = player?.videoKey;
		if (!player || !link || !key || notes === "off") return null;
		try {
			const own = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(note)?.[1];
			if (saysItsVideo(own ? (parseYaml(own) as Record<string, unknown> | null) : null)) return null;
		} catch {
			return null;
		}
		// A note on a whole course has moments from many videos.
		if (extractTimestampsFromMarkdown(note).some(({ url }) => parseVideoUrl(url)?.videoKey !== key)) return null;
		const startedWithVideo = file.stat.ctime > player.openedAt - NEW_NOTE_MS;
		if (notes === "new" && !startedWithVideo && !isNewNote(note, file.basename, key)) return null;
		const page = player instanceof PhonePlayer ? null : player.ownTitle;
		const local = parseVideoUrl(link)?.localPath?.split("/").pop()?.replace(/\.\w+$/, "");
		const title = local ?? cleanPageTitle(page?.title ?? "");
		return addDetails(note, this.detailsOf(buildTimestampUrl(link, 0), title || undefined, page?.author || undefined));
	}

	private addVideoDetails(file: TFile, notes?: VideoDetails): Promise<void> {
		return this.editStart(file, (note) => this.missingDetails(file, note, notes));
	}

	/** Changes the start of a note. Their cursor stays where it is. */
	private async editStart(file: TFile, change: (note: string) => ReturnType<typeof addDetails>): Promise<void> {
		const open = this.app.workspace
			.getLeavesOfType("markdown")
			.map(({ view }) => view)
			.find((view): view is MarkdownView => view instanceof MarkdownView && view.file === file && view.getMode() === "source");
		if (open) {
			const details = change(open.editor.getValue());
			if (details) open.editor.replaceRange(details.text, { line: 0, ch: 0 }, open.editor.offsetToPos(details.length));
			return;
		}
		await this.app.vault.process(file, (note) => {
			const details = change(note);
			return details ? details.text + note.slice(details.length) : note;
		});
	}

	/** A link to this moment, or to a little before it when they chose that. */
	private timestampText(url: string, seconds: number, title?: string): string {
		const from = this.withLead(seconds);
		return `${writeTimestamp(this.settings.timestampPattern, formatTimestamp(from), buildTimestampUrl(url, from), title)} `;
	}

	private withLead(seconds: number): number {
		return Math.max(0, seconds - this.settings.timestampLead);
	}

	private insertTimestamp(): void {
		const player = this.player();
		const now = player?.playback();
		if (now) void this.insertIntoNote(this.timestampText(now.url, now.seconds, player?.title), false, this.phonePlayer.note);
	}

	private insertClip(seconds: number, end: number): void {
		const view = this.getWatchView();
		const url = view?.linkTo(seconds, end);
		if (url) void this.insertIntoNote(`${writeTimestamp(this.settings.timestampPattern, formatMoment(seconds, end), url, view?.title)} `);
	}

	/** For a chat, a canvas or another app: the ones that show links get one, the others get the Markdown. */
	private async copyTimestamp(): Promise<void> {
		const now = this.player()?.playback();
		if (!now) return;
		const from = this.withLead(now.seconds);
		const label = formatTimestamp(from);
		const url = buildTimestampUrl(now.url, from);
		const copied: Record<string, Blob> = { "text/plain": new Blob([`[${label}](${url})`], { type: "text/plain" }) };
		if (/^https?:/i.test(url)) {
			const href = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
			copied["text/html"] = new Blob([`<a href="${href}">${label}</a>`], { type: "text/html" });
		}
		await this.copy(copied, t("Copied {time}", { time: label }));
	}

	private async copyScreenshot(): Promise<void> {
		const view = this.getWatchView();
		if (!view?.playback()) return;
		// The one format every app takes from the clipboard.
		const frame = await view.frame("png");
		if (frame) await this.copy({ "image/png": new Blob([frame], { type: "image/png" }) }, t("Screenshot copied"));
		else this.noPicture(view);
	}

	private async copy(data: Record<string, Blob>, done: string): Promise<void> {
		// Only the page they are in may use the clipboard, and the video is a page of its own.
		const page = activeDocument;
		const video = page.activeElement?.tagName === "WEBVIEW" ? (page.activeElement as HTMLElement) : null;
		video?.blur();
		for (let i = 0; video && i < 20 && !page.hasFocus(); i++) await sleep(25);
		try {
			await activeWindow.navigator.clipboard.write([new ClipboardItem(data)]);
			new Notice(done);
		} catch {
			new Notice(t("That wasn't copied. Click in your note and try again."));
		}
		video?.focus();
	}

	private insertQuote(text: string, seconds: number): void {
		const url = this.getWatchView()?.linkTo(seconds);
		if (url) void this.insertIntoNote(`> ${escapeMarkdown(text)} [${formatTimestamp(seconds)}](${url})\n\n`, true);
	}

	private async insertScreenshot(): Promise<void> {
		const view = this.getWatchView();
		const now = view?.playback();
		if (!view || !now) return;
		const format = this.settings.pictureFormat;
		const frame = await view.frame(format);
		if (frame) await this.addPicture(frame, format, now.seconds);
		else this.noPicture(view);
	}

	private async cropScreenshot(): Promise<void> {
		const view = this.getWatchView();
		if (view && !(await view.cropScreenshot(this.settings.pictureFormat))) this.noPicture(view);
	}

	private noPicture(view: HoverNotesWatchView): void {
		new Notice(
			view.contentEl.hasClass("is-audio")
				? t("A recording has no picture.")
				: t("This site doesn't allow screenshots here. Open the video in your browser instead."),
		);
	}

	private async addPicture(frame: ArrayBuffer, format: PictureFormat, seconds: number): Promise<void> {
		const view = this.getWatchView();
		const url = view?.linkTo(seconds);
		if (!view || !url) return;
		const note = await this.noteToWriteIn();
		if (!note?.file) return;
		await this.insertIntoNote(`${await this.savePicture(note.file, frame, format, seconds, url)}\n\n`, true, note);
	}

	/** The Markdown that shows the picture with its timestamp. */
	private async savePicture(
		file: TFile,
		frame: ArrayBuffer,
		format: PictureFormat,
		seconds: number,
		url: string,
		caption = "",
	): Promise<string> {
		const label = formatTimestamp(seconds);
		// A "?" or "#" in a picture's name breaks the link to it.
		const path = await this.picturePath(`${sanitizeNoteFilename(file.basename)} ${label.replace(/:/g, "-")}`, format === "png" ? "png" : "jpg", file);
		const image = await this.app.vault.createBinary(path, frame);
		const words = caption.replace(/[[\]|()<>`$\\#]/g, " ").replace(/\s+/g, " ").trim();
		// In our own folder, the link is written the way the HoverNotes browser extension writes and reads it.
		const ours = `${IMAGES_FOLDER}/${image.name}`;
		const link =
			image.parent?.name === IMAGES_FOLDER && this.app.metadataCache.getFirstLinkpathDest(ours, file.path) === image
				? `![${words}](${encodePath(ours)})`
				: this.app.fileManager.generateMarkdownLink(image, file.path, undefined, words || undefined);
		return `${link.startsWith("!") ? link : `!${link}`}\n[${label}](${url})`;
	}

	/**
	 * A folder shared with the HoverNotes browser extension, which keeps it inside the folder of notes it's connected
	 * to: the nearest one at or above the note, or a new one at the top of the vault.
	 */
	private async sharedFolder(name: string, note: TFile): Promise<string> {
		const { vault } = this.app;
		for (let folder = note.parent; folder && !folder.isRoot(); folder = folder.parent) {
			if (vault.getFolderByPath(`${folder.path}/${name}`)) return `${folder.path}/${name}`;
		}
		// Two pictures at once may both make it.
		if (!vault.getFolderByPath(name)) await vault.createFolder(name).catch(() => null);
		return name;
	}

	/** In the attachment folder they chose, or in a folder of our own when Obsidian would leave it at the top of the vault. */
	private async picturePath(name: string, extension: string, note: TFile): Promise<string> {
		const { vault, fileManager, metadataCache } = this.app;
		// Not in the public typings. Without it, the picture goes where Obsidian puts attachments.
		const chosen = (vault as unknown as { getConfig?: (key: string) => unknown }).getConfig?.("attachmentFolderPath");
		if (chosen !== "/") return fileManager.getAvailablePathForAttachment(`${name}.${extension}`, note.path);
		const folder = await this.sharedFolder(IMAGES_FOLDER, note);
		// Also not a name in another folder of ours, or the note's link could show that picture instead.
		const taken = async (file: string): Promise<boolean> =>
			!!metadataCache.getFirstLinkpathDest(`${IMAGES_FOLDER}/${file}`, note.path) || vault.adapter.exists(`${folder}/${file}`);
		let file = `${name}.${extension}`;
		for (let i = 1; await taken(file); i++) file = `${name} ${i}.${extension}`;
		return `${folder}/${file}`;
	}

	/** Obsidian's own address for a file anywhere on this computer. */
	private resourceUrl(path: string): string {
		return Platform.resourcePathPrefix + encodePath(path.replace(/\\/g, "/").replace(/^\//, ""));
	}

	private isAudio(file: TFile): boolean {
		return parseVideoUrl(`[[${file.name}]]`)?.platformLabel === "Local audio";
	}

	private isVideoNote(meta: ActiveNoteMeta, text?: string, progress?: Record<string, WatchProgress>): boolean {
		const parsed = parseVideoUrl(meta.source);
		if (!parsed) return false;
		if (meta.sureVideo || meta.transcriptProp || (progress ?? this.progress())[parsed.videoKey]) return true;
		const tags: unknown = this.app.metadataCache.getFileCache(meta.file)?.frontmatter?.tags;
		if (/\b(?:video|hover)-notes\b/.test(String(tags))) return true;
		return !!text && extractTimestampsFromMarkdown(text).some((item) => parseVideoUrl(item.url)?.videoKey === parsed.videoKey);
	}

	private progress(): Record<string, WatchProgress> {
		return (this.app.loadLocalStorage(PROGRESS_KEY) as Record<string, WatchProgress> | null) ?? {};
	}

	private saveProgress(videoKey: string, seconds: number, duration: number): void {
		const now = Date.now();
		if (duration <= 0 || seconds < 5 || now - this.progressSavedAt < PROGRESS_EVERY_MS) return;
		const known = this.progress();
		// An ad plays in the lesson's place, and must not replace where the learner had got to.
		if ((known[videoKey]?.duration ?? 0) > duration * 2) return;
		this.progressSavedAt = now;
		const all = { ...known, [videoKey]: { seconds: Math.floor(seconds), duration: Math.floor(duration), at: now } };
		const kept = Object.entries(all).sort(([, a], [, b]) => b.at - a.at).slice(0, PROGRESS_LIMIT);
		this.app.saveLocalStorage(PROGRESS_KEY, Object.fromEntries(kept));
	}

	private async getResumePoint(sourcePath: string): Promise<number | null> {
		const file = this.app.vault.getFileByPath(sourcePath);
		const parsed = file ? parseVideoUrl(this.getNoteMetaForFile(file).source) : null;
		const latest = await this.getLatestTimestampForPath(sourcePath);
		return resumePoint(parsed && this.progress()[this.progressKey(parsed, sourcePath)], latest?.seconds ?? null);
	}

	private async watchNote(meta: ActiveNoteMeta, from?: number): Promise<void> {
		if (!meta.source) return;
		const seconds = from ?? (await this.getResumePoint(meta.file.path)) ?? undefined;
		await this.handlePlayback({ url: meta.source, seconds, title: meta.title, author: meta.author, docId: meta.docId });
	}

	private libraryItems(): LibraryItem[] {
		const progress = this.progress();
		const items: LibraryItem[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			const meta = this.getNoteMetaForFile(file);
			const parsed = parseVideoUrl(meta.source);
			if (!parsed || !this.isVideoNote(meta, undefined, progress)) continue;
			const picture = this.app.metadataCache
				.getFileCache(file)
				?.embeds?.map((embed) => this.app.metadataCache.getFirstLinkpathDest(embed.link.split("#")[0], file.path))
				.find((target) => target && /^(?:png|jpe?g|webp|gif|avif)$/i.test(target.extension));
			const watched = progress[this.progressKey(parsed, file.path)] ?? null;
			items.push({
				file,
				title: meta.title || file.basename,
				detail: [siteName(parsed), meta.author].filter((text, i, all) => text && all.indexOf(text) === i).join(" · "),
				cover: picture ? this.app.vault.getResourcePath(picture) : null,
				progress: watched,
				at: Math.max(watched?.at ?? 0, file.stat.mtime),
				icon: parsed.platformLabel === "Local audio" ? "file-audio" : "play-circle",
			});
		}
		return items.sort((a, b) => b.at - a.at);
	}

	private async openLibrary(): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(VIEW_TYPE_HOVERNOTES_LIBRARY)[0] ?? workspace.getLeaf("tab");
		await leaf.setViewState({ type: VIEW_TYPE_HOVERNOTES_LIBRARY, active: true });
		await workspace.revealLeaf(leaf);
	}

	private async openFromLibrary(item: LibraryItem): Promise<void> {
		await this.openNote(item.file);
		const meta = this.getNoteMetaForFile(item.file);
		const parsed = parseVideoUrl(meta.source);
		// A video that opens in the browser waits for the header's own button.
		if (parsed && this.playsBesideNote(parsed)) await this.watchNote(meta);
	}

	private noteTranscript(): { file: TFile; source: string } | null {
		const note = this.getWatchedNote()?.file;
		if (!note) return null;
		const meta = this.getNoteMetaForFile(note);
		const file = this.resolveTranscriptFile(note.path, meta.docId, meta.transcriptProp);
		return file ? { file, source: note.path } : null;
	}

	private createTranscriptSource(): TranscriptSource {
		const stored = (key: string): unknown => this.app.loadLocalStorage(key);
		return {
			tracks: (fromPlayer) => {
				const saved: CaptionTrack[] = this.noteTranscript() ? [{ id: "note", label: t("Saved with this note"), lang: "" }] : [];
				return Promise.resolve([...fromPlayer, ...saved]);
			},
			lines: async (track, video) => {
				if (track.id !== "note") return this.readCaptions(track.id, video);
				const saved = this.noteTranscript();
				if (!saved) return [];
				return parseTranscriptSidecar(await this.app.vault.cachedRead(saved.file)).map((segment) => ({
					start: segment.startSeconds,
					end: segment.endSeconds ?? segment.startSeconds,
					text: segment.text,
				}));
			},
			save: (lines) => this.saveTranscript(lines),
			chosenLanguage: () => stored(TRANSCRIPT_LANGUAGE_KEY) as string | null,
			onLanguage: (lang) => this.app.saveLocalStorage(TRANSCRIPT_LANGUAGE_KEY, lang),
			// Obsidian forgets a value that is false, so these are words.
			isOpen: () => {
				const chosen = stored(TRANSCRIPT_OPEN_KEY);
				return typeof chosen === "string" ? chosen === "open" : null;
			},
			setOpen: (open) => this.app.saveLocalStorage(TRANSCRIPT_OPEN_KEY, open ? "open" : "closed"),
		};
	}

	private async readCaptions(id: string, video: VideoPlayer): Promise<Cue[]> {
		const data = await video.captions(id);
		if (!data) return [];
		if (data.cues) return readableLines(data.cues);
		let text = data.text ?? "";
		if (data.urls) {
			// The page may not read its own caption files, but Obsidian can.
			const files = await Promise.all(data.urls.map((url) => requestUrl({ url, throw: false })));
			text = files.filter((file) => file.status === 200).map((file) => file.text).join("\n\n");
		}
		return readableLines(parseCaptions(text));
	}

	private async saveTranscript(lines: Cue[]): Promise<boolean> {
		const view = this.getWatchedNote();
		const note = view?.file;
		if (!note || this.noteVideoKey(view) !== this.getWatchView()?.videoKey) {
			new Notice(t("Open this video's own note first. The transcript is saved with it."));
			return false;
		}
		if (this.noteTranscript()) {
			new Notice(t("This note already has a transcript."));
			return false;
		}
		const base = `${await this.sharedFolder(TRANSCRIPT_FOLDER, note)}/${note.basename} (transcript)`;
		let path = base;
		for (let i = 2; this.app.vault.getFileByPath(`${path}.md`); i++) path = `${base} ${i}`;
		await this.app.vault.create(`${path}.md`, buildTranscriptSidecar(note.basename, lines));
		await this.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
			fm.transcript = `[[${path}|Transcript]]`;
		});
		new Notice(t("Transcript saved in your vault."));
		return true;
	}

	/** Subtitle files beside a local video, such as "lecture.srt" or "lecture.en.vtt", or one they chose. */
	private async findSubtitles(target: PlayerTarget): Promise<SubtitleFile[]> {
		const found: SubtitleFile[] = [];
		const label = (lang: string): string => {
			try {
				return (lang && new Intl.DisplayNames([getLanguage()], { type: "language" }).of(lang)) || t("Subtitles");
			} catch {
				return lang;
			}
		};
		const readText = async (path: string): Promise<string | null> => {
			try {
				return new TextDecoder().decode(await FileSystemAdapter.readLocalFile(path));
			} catch {
				return null;
			}
		};
		const known = this.app.loadLocalStorage(LOCAL_SUBTITLES_KEY) as Record<string, string> | null;
		const picked = known?.[target.progressKey ?? target.parsed.videoKey];
		const pickedText = picked ? await readText(picked) : null;
		if (picked && pickedText !== null) {
			found.push({
				id: PICKED_SUBTITLES,
				lang: "",
				label: picked.split(/[\\/]/).pop() ?? t("Subtitles"),
				read: () => Promise.resolve(pickedText),
			});
		}

		const vaultPath = target.file?.vaultPath;
		if (vaultPath) {
			const video = this.app.vault.getFileByPath(vaultPath);
			for (const file of video?.parent?.children ?? []) {
				if (!(file instanceof TFile) || !video || !SUBTITLE_EXTENSIONS.includes(file.extension.toLowerCase())) continue;
				if (file.basename !== video.basename && !file.basename.startsWith(`${video.basename}.`)) continue;
				const lang = file.basename.slice(video.basename.length + 1);
				found.push({ id: `file:${file.path}`, lang, label: label(lang), read: () => this.app.vault.cachedRead(file) });
			}
			return found;
		}
		const outside = target.file?.src ? this.pathOf(target.file.src) : null;
		if (!outside) return found;
		// Outside the vault there is no folder listing, so try the usual names.
		const base = outside.replace(/\.[^./\\]+$/, "");
		const names = ["", ...new Set(["en", getLanguage()])].flatMap((lang) =>
			SUBTITLE_EXTENSIONS.map((ext) => ({ lang, path: `${base}${lang && `.${lang}`}.${ext}` })),
		);
		const texts = await Promise.all(names.map(({ path }) => readText(path)));
		names.forEach(({ lang, path }, i) => {
			const text = texts[i];
			if (text !== null) found.push({ id: `file:${path}`, lang, label: label(lang), read: () => Promise.resolve(text) });
		});
		return found;
	}

	private pathOf(resourceUrl: string): string {
		const path = decodeURIComponent(resourceUrl.slice(Platform.resourcePathPrefix.length).split("?")[0]);
		return /^[a-z]:/i.test(path) ? path : `/${path}`;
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
			getResumePoint: (sourcePath) => this.getResumePoint(sourcePath),
			isVideoNote: (sourcePath, text) => {
				const file = this.app.vault.getFileByPath(sourcePath);
				return !!file && this.isVideoNote(this.getNoteMetaForFile(file), text);
			},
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
			if (!meta.source || !this.isVideoNote(meta, view.data)) {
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
