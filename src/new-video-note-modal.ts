import { Modal, Notice, Setting, type App } from "obsidian";
import { parseVideoUrl, sanitizeNoteFilename } from "./video-url";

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

		this.setTitle("New video note");

		const statusEl = contentEl.createDiv({ cls: "hn-modal-status" });
		statusEl.setText("Paste a YouTube, Vimeo, or course video URL.");

		new Setting(contentEl)
			.setName("Video URL")
			.setDesc("Supports YouTube, Vimeo, Udemy, Coursera, and other web videos.")
			.addText((text) => {
				text.setPlaceholder("https://www.youtube.com/watch?v=...");
				text.onChange((value) => {
					this.url = value.trim();
					const parsed = parseVideoUrl(this.url);
					if (!this.url) {
						statusEl.setText("Paste a YouTube, Vimeo, or course video URL.");
					} else if (parsed) {
						statusEl.setText(
							parsed.embedUrl
								? `Detected ${parsed.platformLabel} — opens in the side-pane player.`
								: `Detected ${parsed.platformLabel} — timestamps open in your browser.`,
						);
					} else {
						statusEl.setText("Enter a valid http:// or https:// video URL.");
					}
				});
				text.inputEl.addEventListener("keydown", (evt) => {
					if (evt.key === "Enter") {
						evt.preventDefault();
						this.submit();
					}
				});
			});

		new Setting(contentEl)
			.setName("Note title")
			.setDesc("Optional. Used for the filename and frontmatter title.")
			.addText((text) => {
				text.setPlaceholder("Lecture 1 — Distributed Systems");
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
			.setName("Folder")
			.setDesc("Vault-relative folder path (leave blank for vault root).")
			.addText((text) => {
				text.setPlaceholder("Video Notes");
				text.setValue(this.folder);
				text.onChange((value) => {
					this.folder = value.trim();
				});
			});

		new Setting(contentEl).addButton((btn) =>
			btn
				.setButtonText("Create video note")
				.setCta()
				.onClick(() => {
					this.submit();
				}),
		);

		const tip = contentEl.createDiv({ cls: "hn-modal-tip" });
		tip.createSpan({
			text: "Want automatic screenshots, AI study notes, and Udemy/Coursera capture? ",
		});
		tip.createEl("a", {
			text: "Try HoverNotes for Chrome",
			href: HOVERNOTES_MODAL_URL,
			attr: { target: "_blank", rel: "noopener noreferrer" },
		});
		tip.createSpan({ text: "." });
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private submit(): void {
		const parsed = parseVideoUrl(this.url);
		if (!parsed) {
			new Notice("Please enter a valid video URL.");
			return;
		}
		const title = sanitizeNoteFilename(
			this.title || `${parsed.platformLabel} Video Notes`,
		);
		this.close();
		void this.onSubmit({
			url: parsed.originalUrl,
			title,
			folder: this.folder,
		});
	}
}
