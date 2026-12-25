import { Platform, setIcon } from "obsidian";
import { siteName, t } from "./i18n";
import { SITES } from "./sites";
import type { ParsedVideoUrl } from "./types";
import type { VideoAnswer } from "./video-lookup";

const SHOWN = 9;
/** Phones have no way to open a whole page, only a player that takes orders. */
const PHONE_SITES = ["YouTube", "Vimeo"];

/** The box at the top of New video note: which links work, or the video their link goes to. */
export class VideoPreview {
	private readonly el: HTMLElement;
	private showsAll = false;
	private shown: { key: string; answer: VideoAnswer | undefined } | null = null;

	constructor(parent: HTMLElement) {
		this.el = parent.createDiv({ cls: "hn-modal-status", attr: { role: "status" } });
	}

	showText(text: string): void {
		this.shown = null;
		this.el.removeClass("is-video");
		this.el.setText(text);
	}

	/** Before there is a video: what to do, and the sites that work. */
	showSites(text: string): void {
		this.showText("");
		this.el.createDiv({ text });
		const sites = this.el.createDiv({ cls: "hn-preview-sites" });
		const names = Platform.isDesktopApp ? SITES.map(({ name }) => name) : PHONE_SITES;
		const show = (some: string[]): void => some.forEach((name) => sites.createSpan({ text: name }));
		show(this.showsAll ? names : names.slice(0, SHOWN));
		if (names.length > SHOWN && !this.showsAll) {
			const more = sites.createEl("button", { text: t("All sites"), attr: { type: "button" } });
			more.addEventListener("click", () => {
				this.showsAll = true;
				more.remove();
				show(names.slice(SHOWN));
			});
		}
		this.el.createDiv({
			text: Platform.isDesktopApp
				? t("Many other sites with videos work too. Udemy opens in your browser.")
				: t("Videos from other sites open in your browser."),
		});
	}

	/** `answer` is undefined while the site is being asked. The box keeps its height whatever the answer is. */
	showVideo(parsed: ParsedVideoUrl, where: string, answer: VideoAnswer | undefined): void {
		// The same video, with another time in its link.
		if (this.shown?.key === parsed.videoKey && this.shown.answer === answer) return;
		this.shown = { key: parsed.videoKey, answer };
		this.el.empty();
		this.el.addClass("is-video");
		const picture = this.el.createDiv({ cls: "hn-preview-picture" });
		const words = this.el.createDiv({ cls: "hn-preview-words" });
		if (answer === "missing") {
			setIcon(picture, "video-off");
			words.createDiv({ text: t("{site} can't find this video. It may be private, or the link may be wrong.", { site: siteName(parsed) }) });
			return;
		}
		if (answer) {
			words.createDiv({ cls: "hn-preview-title", text: answer.title });
			if (answer.author) words.createDiv({ cls: "hn-preview-author", text: answer.author });
		}
		words.createDiv({ text: where });
		if (answer === null || (answer && !answer.picture)) {
			setIcon(picture, "video");
			return;
		}
		picture.addClass("is-asking");
		if (!answer?.picture) return;
		const img = picture.createEl("img", { attr: { alt: "", referrerpolicy: "no-referrer" } });
		img.addEventListener("load", () => picture.removeClass("is-asking"));
		img.addEventListener("error", () => {
			picture.removeClass("is-asking");
			picture.empty();
			setIcon(picture, "video");
		});
		img.src = answer.picture;
	}
}
