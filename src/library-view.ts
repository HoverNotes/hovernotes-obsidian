import { ItemView, setIcon, type TFile, type WorkspaceLeaf } from "obsidian";
import type { WatchProgress } from "./types";
import { formatTimestamp } from "./video-url";
import { t } from "./i18n";
import { LOGO_ICON } from "./logo";

export const VIEW_TYPE_HOVERNOTES_LIBRARY = "hovernotes-library";

export interface LibraryItem {
	file: TFile;
	title: string;
	/** The site and the author. */
	detail: string;
	/** The note's first picture. */
	cover: string | null;
	progress: WatchProgress | null;
	/** Last watched or last edited, whichever is later. */
	at: number;
	icon: string;
}

export interface LibraryCallbacks {
	items: () => LibraryItem[];
	onOpen: (item: LibraryItem) => void;
	onNew: () => void;
}

/** How many cards to draw at a time. */
const PAGE = 60;

/** Every note with a video, the most recent first. */
export class HoverNotesLibraryView extends ItemView {
	navigation = true;
	private query = "";
	private items: LibraryItem[] = [];
	private shown = PAGE;
	/** Notes changed while this tab was in the background. */
	private stale = false;
	private listEl!: HTMLElement;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly callbacks: LibraryCallbacks,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_HOVERNOTES_LIBRARY;
	}

	getDisplayText(): string {
		return t("Video library");
	}

	getIcon(): string {
		return LOGO_ICON;
	}

	async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass("hn-library");
		const bar = root.createDiv({ cls: "hn-library-bar" });
		const search = bar.createEl("input", {
			attr: { type: "search", placeholder: t("Search your videos"), "aria-label": t("Search your videos") },
		});
		search.addEventListener("input", () => {
			this.query = search.value.trim().toLowerCase();
			this.shown = PAGE;
			this.draw();
		});
		bar.createEl("button", { cls: "mod-cta", text: t("New video note") }).addEventListener("click", () => this.callbacks.onNew());
		this.listEl = root.createDiv({ cls: "hn-library-list" });
		this.items = this.callbacks.items();
		this.draw();
		await Promise.resolve();
	}

	/** Read the notes again. In the background, that waits until someone looks. */
	refresh(): void {
		if (!this.listEl) return;
		this.stale = !this.containerEl.isShown();
		if (this.stale) return;
		this.items = this.callbacks.items();
		this.draw();
	}

	refreshIfStale(): void {
		if (this.stale) this.refresh();
	}

	private draw(): void {
		const words = this.query.split(/\s+/).filter(Boolean);
		const items = this.items.filter((item) => {
			const text = `${item.title} ${item.detail} ${item.file.path}`.toLowerCase();
			return words.every((word) => text.includes(word));
		});
		this.listEl.empty();
		if (items.length === 0) {
			this.listEl.createDiv({
				cls: "hn-library-empty",
				text: this.items.length ? t("No videos match.") : t("Notes you take on videos show up here."),
			});
		}
		for (const item of items.slice(0, this.shown)) this.renderCard(item);
		if (items.length <= this.shown) return;
		const more = this.listEl.createEl("button", { cls: "hn-library-more", text: t("Show more") });
		more.addEventListener("click", () => {
			this.shown += PAGE;
			this.draw();
		});
	}

	private renderCard(item: LibraryItem): void {
		const card = this.listEl.createEl("button", { cls: "hn-library-card", attr: { type: "button" } });
		const cover = card.createDiv({ cls: "hn-library-cover" });
		if (item.cover) cover.createEl("img", { attr: { src: item.cover, alt: "", loading: "lazy" } });
		else setIcon(cover, item.icon);
		const { progress } = item;
		if (progress && progress.duration > 0) {
			const done = Math.min(1, progress.seconds / progress.duration);
			cover.createDiv({ cls: "hn-library-progress" }).setCssProps({ "--hn-at": `${done * 100}%` });
			cover.createSpan({
				cls: "hn-library-time",
				text: `${formatTimestamp(progress.seconds)} / ${formatTimestamp(progress.duration)}`,
			});
		}
		card.createDiv({ cls: "hn-library-title", text: item.title });
		card.createDiv({ cls: "hn-library-detail", text: item.detail });
		card.addEventListener("click", () => this.callbacks.onOpen(item));
	}
}
