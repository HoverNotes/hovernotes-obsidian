import { Modal, Notice, Platform, Setting, type App, type TextComponent } from "obsidian";
import { pickVideoFile } from "./local-video";
import type { ParsedVideoUrl } from "./types";
import { parseVideoUrl, sanitizeNoteFilename } from "./video-url";
import { siteName, t } from "./i18n";

export interface NewVideoNoteResult {
	url: string;
	title: string;
	folder: string;
}

const HOVERNOTES_MODAL_URL =
	"https://hovernotes.io/obsidian-video-notes?utm_source=obsidian-plugin&utm_medium=new-note-modal";

export class NewVideoNoteModal extends Modal {
	private url = "";
	private title = "";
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
						this.submit();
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
				text.setPlaceholder(t("Lecture 1: Distributed systems"));
				text.onChange((value) => {
					this.title = value.trim();
				});
				text.inputEl.addEventListener("keydown", (evt) => {
					if (evt.key === "Enter") {
						evt.preventDefault();
						this.submit();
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

		new Setting(contentEl).addButton((btn) =>
			btn
				.setButtonText(t("Create video note"))
				.setCta()
				.onClick(() => {
					this.submit();
				}),
		);

		const tip = contentEl.createDiv({ cls: "hn-modal-tip" });
		tip.createSpan({ text: `${t("Want study notes and screenshots taken for you, on Udemy and Coursera too?")} ` });
		tip.createEl("a", {
			text: t("Try HoverNotes for Chrome"),
			href: HOVERNOTES_MODAL_URL,
			attr: { target: "_blank", rel: "noopener noreferrer" },
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private submit(): void {
		const parsed = parseVideoUrl(this.url);
		if (!parsed) {
			new Notice(t("Add a video link first."));
			return;
		}
		const fileName = parsed.localPath?.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "");
		const title = sanitizeNoteFilename(
			this.title || fileName || t("{site} video notes", { site: siteName(parsed) }),
		);
		this.close();
		void this.onSubmit({
			url: parsed.localPath ? this.url : parsed.originalUrl,
			title,
			folder: this.folder,
		});
	}
}
