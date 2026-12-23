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
	) {
		super(app);
		this.folder = defaultFolder;
		this.onSubmit = onSubmit;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("hn-new-note-modal");

		this.setTitle(t("New video note"));

		const statusEl = contentEl.createDiv({ cls: "hn-modal-status" });
		const intro = Platform.isDesktopApp
			? t("Paste a video link, or choose a video on your computer.")
			: t("Paste a video link.");
		statusEl.setText(intro);

		let urlField: TextComponent | null = null;
		const videoSetting = new Setting(contentEl)
			.setName(t("Video"))
			.addText((text) => {
				urlField = text;
				text.setPlaceholder("https://www.youtube.com/watch?v=...");
				text.onChange((value) => {
					this.url = value.trim();
					const parsed = parseVideoUrl(this.url);
					this.onLink(parsed);
					if (!this.url) statusEl.setText(intro);
					else if (!parsed) statusEl.setText(t("That doesn't look like a video link."));
					else {
						statusEl.setText(
							this.playsHere(parsed)
								? t("{site}: opens beside your note.", { site: siteName(parsed) })
								: t("{site}: opens in your browser.", { site: siteName(parsed) }),
						);
					}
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

		new Setting(contentEl)
			.setName(t("Note title"))
			.setDesc(t("Optional"))
			.addText((text) => {
				this.titleField = text;
				text.setPlaceholder(t("Lecture 1: Distributed systems"));
				text.onChange((value) => {
					this.title = value.trim();
					this.filled = "";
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
				});
			});

		new Setting(contentEl).addButton((btn) => {
			this.createButton = btn;
			btn
				.setButtonText(t("Create video note"))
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
			title: this.title || fileName || t("{site} video notes", { site: siteName(parsed) }),
			author: this.lookups.get(parsed.videoKey)?.found?.author,
			folder: this.folder,
		});
	}
}
