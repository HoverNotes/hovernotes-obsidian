import { debounce, Modal, Notice, Platform, Setting, type App, type ButtonComponent, type TextComponent } from "obsidian";
import { pickVideoFile } from "./local-video";
import type { ParsedVideoUrl } from "./types";
import { canLookUpTitle, lookUpTitle, type VideoTitle } from "./video-title";
import { parseVideoUrl } from "./video-url";
import { siteName, t } from "./i18n";
import { siteUrl } from "./links";

export interface NewVideoNoteResult {
	url: string;
	title: string;
	author?: string;
	folder: string;
	/** Start playing here. */
	seconds?: number;
}

/** What a link from another app or a web page fills in. */
export interface NewVideoNoteStart {
	url: string;
	title: string;
	seconds: number;
}

/** A page's title without what the site puts around it: "(3) Lecture 1 - YouTube". */
export function cleanPageTitle(title: string): string {
	return title
		.replace(/[\s\p{Cc}]+/gu, " ")
		.trim()
		.slice(0, 300)
		.replace(/^\(\d+\+?\) /, "")
		.replace(/ (?:- YouTube|on Vimeo|\| (?:Udemy|Coursera|Loom))$/, "")
		.replace(/^(?:YouTube|Vimeo)$/, "");
}

/** Someone may still be typing the link. */
const TYPING_MS = 400;
/** How long Create waits for the title. */
const TITLE_WAIT_MS = 2000;

export class NewVideoNoteModal extends Modal {
	private url = "";
	private title = "";
	/** What the title was filled in with, until they change it. */
	private filled = "";
	private titleField: TextComponent | null = null;
	private createButton: ButtonComponent | null = null;
	private closed = false;
	private edited = false;
	/** Each video is asked about once. */
	private readonly lookups = new Map<string, { answer: Promise<VideoTitle | null>; found?: VideoTitle | null }>();
	private readonly fillTitleSoon = debounce(() => void this.fillTitle(), TYPING_MS, true);
	private folder: string;
	private readonly onSubmit: (result: NewVideoNoteResult) => void | Promise<void>;

	constructor(
		app: App,
		defaultFolder: string,
		private readonly playsHere: (parsed: ParsedVideoUrl) => boolean,
		private readonly sourceForFile: (path: string) => string,
		onSubmit: (result: NewVideoNoteResult) => void | Promise<void>,
		private readonly start?: NewVideoNoteStart,
		/** The video is for a note they have, so there is no name or folder to choose. */
		private readonly forNote = false,
	) {
		super(app);
		this.folder = defaultFolder;
		this.onSubmit = onSubmit;
	}

	/** They are filling it in themselves. */
	get inUse(): boolean {
		return !this.closed && (!this.start || this.edited);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("hn-new-note-modal");

		this.setTitle(this.forNote ? t("Add a video to this note") : t("New video note"));

		const statusEl = contentEl.createDiv({ cls: "hn-modal-status" });
		const intro = Platform.isDesktopApp
			? t("Paste a video link, or choose a video on your computer.")
			: t("Paste a video link.");
		statusEl.setText(intro);

		const showSite = (parsed: ParsedVideoUrl): void => {
			statusEl.setText(
				this.playsHere(parsed)
					? t("{site}: opens beside your note.", { site: siteName(parsed) })
					: t("{site}: opens in your browser.", { site: siteName(parsed) }),
			);
		};

		let urlField: TextComponent | null = null;
		const videoSetting = new Setting(contentEl)
			.setName(t("Video"))
			.addText((text) => {
				urlField = text;
				text.setPlaceholder("https://www.youtube.com/watch?v=...");
				text.onChange((value) => {
					this.url = value.trim();
					this.edited = true;
					const parsed = parseVideoUrl(this.url);
					this.onLink(parsed);
					if (!this.url) statusEl.setText(intro);
					else if (!parsed) statusEl.setText(t("That doesn't look like a video link."));
					else showSite(parsed);
				});
				text.inputEl.addEventListener("keydown", (evt) => {
					if (evt.key === "Enter") {
						evt.preventDefault();
						void this.submit();
					}
				});
			});

		if (Platform.isDesktopApp) {
			videoSetting.addButton((btn) =>
				btn.setButtonText(t("Choose file")).onClick(() =>
					pickVideoFile((path) => {
						this.url = this.sourceForFile(path);
						urlField?.setValue(this.url);
						urlField?.onChanged();
					}),
				),
			);
		}

		if (!this.forNote) this.addNameAndFolder(contentEl);

		new Setting(contentEl).addButton((btn) => {
			this.createButton = btn;
			btn
				.setButtonText(this.forNote ? t("Watch") : t("Create video note"))
				.setCta()
				.onClick(() => void this.submit());
		});

		const tip = contentEl.createDiv({ cls: "hn-modal-tip" });
		tip.createSpan({ text: `${t("Want study notes and screenshots taken for you, on Udemy and Coursera too?")} ` });
		tip.createEl("a", {
			text: t("Try HoverNotes for Chrome"),
			href: siteUrl("new-note-modal"),
			attr: { target: "_external", rel: "noopener noreferrer" },
		});

		const parsed = parseVideoUrl(this.start?.url);
		if (this.start && parsed) {
			// Any page can send a link here, so nobody is asked about it before they press Create.
			this.url = this.start.url;
			(urlField as TextComponent | null)?.setValue(this.url);
			showSite(parsed);
			this.setTitleField(this.start.title);
		}
	}

	private addNameAndFolder(contentEl: HTMLElement): void {
		new Setting(contentEl)
			.setName(t("Note title"))
			.setDesc(t("Optional"))
			.addText((text) => {
				this.titleField = text;
				text.setPlaceholder(t("Lecture 1: Distributed systems"));
				text.onChange((value) => {
					this.title = value.trim();
					this.filled = "";
					this.edited = true;
				});
				text.inputEl.addEventListener("keydown", (evt) => {
					if (evt.key === "Enter") {
						evt.preventDefault();
						void this.submit();
					}
				});
			});

		new Setting(contentEl)
			.setName(t("Folder"))
			.setDesc(t("Leave empty to save the note at the top of your vault."))
			.addText((text) => {
				text.setPlaceholder(t("Video Notes"));
				text.setValue(this.folder);
				text.onChange((value) => {
					this.folder = value.trim();
					this.edited = true;
				});
			});
	}

	onClose(): void {
		this.closed = true;
		this.fillTitleSoon.cancel();
		this.contentEl.empty();
	}

	private setTitleField(title: string): void {
		this.title = title;
		this.filled = title;
		this.titleField?.setValue(title);
	}

	private onLink(parsed: ParsedVideoUrl | null): void {
		const found = parsed ? this.lookups.get(parsed.videoKey)?.found : null;
		// The title of another video.
		if (this.filled && this.filled !== found?.title) this.setTitleField("");
		if (canLookUpTitle(parsed)) this.fillTitleSoon();
		else this.fillTitleSoon.cancel();
	}

	private lookUp(parsed: ParsedVideoUrl): Promise<VideoTitle | null> {
		const known = this.lookups.get(parsed.videoKey);
		if (known) return known.answer;
		const lookup: { answer: Promise<VideoTitle | null>; found?: VideoTitle | null } = { answer: lookUpTitle(parsed) };
		this.lookups.set(parsed.videoKey, lookup);
		void lookup.answer.then((found) => (lookup.found = found));
		return lookup.answer;
	}

	private async fillTitle(): Promise<void> {
		const parsed = parseVideoUrl(this.url);
		if (!canLookUpTitle(parsed)) return;
		const found = await this.lookUp(parsed);
		// By now they may have changed the link or typed a title.
		if (found && !this.title && parseVideoUrl(this.url)?.videoKey === parsed.videoKey) this.setTitleField(found.title);
	}

	private async submit(): Promise<void> {
		const parsed = parseVideoUrl(this.url);
		if (!parsed) {
			new Notice(t("Add a video link first."));
			return;
		}
		if (this.createButton?.disabled) return;
		if (!this.title && canLookUpTitle(parsed)) {
			this.createButton?.setDisabled(true);
			this.fillTitleSoon.cancel();
			await Promise.race([this.fillTitle(), sleep(TITLE_WAIT_MS)]);
			if (this.closed) return;
		}
		const fileName = parsed.localPath?.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "");
		this.close();
		void this.onSubmit({
			url: parsed.localPath ? this.url : parsed.originalUrl,
			title: this.title || fileName || (this.forNote ? "" : t("{site} video notes", { site: siteName(parsed) })),
			author: this.lookups.get(parsed.videoKey)?.found?.author,
			folder: this.folder,
			seconds: this.start && parseVideoUrl(this.start.url)?.videoKey === parsed.videoKey ? this.start.seconds || undefined : undefined,
		});
	}
}
