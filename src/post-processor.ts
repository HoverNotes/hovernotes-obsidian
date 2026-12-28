import {
	setIcon,
	type MarkdownPostProcessorContext,
} from "obsidian";
import { buildVideoHeaderElement, type VideoHeaderCallbacks } from "./video-header";
import {
	findMoments,
	findTimestampBlocks,
	isMeaningfulAltText,
	labelFromLink,
	readMoment,
} from "./video-url";
import type { Moment } from "./types";
import { siteName, t } from "./i18n";

interface NoteMeta {
	source?: string;
	title?: string;
	author?: string;
	docId?: string;
	transcriptProp?: unknown;
	/** The video that timestamps with an empty link go to. */
	ownVideo?: string;
}

export interface PostProcessorCallbacks extends VideoHeaderCallbacks {
	getNoteMeta: (sourcePath: string) => NoteMeta;
}

function momentOf(el: Element, meta: NoteMeta): Moment | null {
	if (el.tagName !== "A" || el.closest("code, pre, .hn-shot-play, .hn-video-header")) return null;
	const link = el.getAttribute("href");
	// Obsidian shows [[lecture.mp4#t=252]] as "lecture.mp4 > t=252".
	const label = link && el.textContent === link.replace("#", " > ") ? labelFromLink(link) : el.textContent;
	return readMoment(label, link, meta.ownVideo);
}

/**
 * HoverNotes writes `[04:12](local://My Lecture.mp4)`. Markdown doesn't allow spaces in a link,
 * so Obsidian shows it as plain text: turn it back into a link.
 */
function linkLocalTimestamps(el: HTMLElement): void {
	const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
	const texts: Text[] = [];
	while (walker.nextNode()) {
		const node = walker.currentNode as Text;
		if (node.data.includes("](local://") && !node.parentElement?.closest("code, pre, a")) texts.push(node);
	}
	for (const node of texts) {
		const out = createFragment();
		let done = 0;
		for (const { from, to, label, url } of findMoments(node.data)) {
			out.append(node.data.slice(done, from));
			out.createEl("a", { href: url, text: label });
			done = to;
		}
		out.append(node.data.slice(done));
		node.replaceWith(out);
	}
}

/** Another plugin's `timestamp` and `timestamp-url` code blocks. When that plugin is on, there are none left here. */
function showTimestampBlocks(el: HTMLElement, ctx: MarkdownPostProcessorContext, meta: NoteMeta, callbacks: PostProcessorCallbacks): void {
	const shown = Array.from(el.querySelectorAll<HTMLElement>("pre > code.language-timestamp, pre > code.language-timestamp-url"));
	const section = shown.length > 0 ? ctx.getSectionInfo(el) : null;
	if (!section) return;
	const blocks = findTimestampBlocks(section.text, meta.ownVideo).filter(
		({ line }) => line > section.lineStart && line <= section.lineEnd + 1,
	);
	if (blocks.length !== shown.length) return;
	blocks.forEach(({ moment, video }, i) => {
		const found = moment ?? (video && { label: siteName(video), seconds: video.seconds, end: null, url: video.originalUrl });
		if (!found) return;
		const line = createDiv({ cls: "hn-timestamp-block" });
		decorateTimestampAnchor(line.createEl("a"), found, meta, callbacks, "inline");
		shown[i].parentElement?.replaceWith(line);
	});
}

function isImageCarrier(node: Node): node is HTMLElement {
	if (!node.instanceOf(HTMLElement)) return false;
	if (node.tagName === "IMG") return true;
	// Obsidian adds "image-embed" only once the picture loads, after this runs.
	return (
		node.matches(".internal-embed") &&
		/\.(?:png|jpe?g|webp|gif|avif|svg|bmp)$/i.test(node.getAttribute("src")?.split(/[#|]/)[0] ?? "")
	);
}

function findAltText(carrier: HTMLElement): string {
	if (carrier.tagName === "IMG") {
		return carrier.getAttribute("alt") ?? "";
	}
	const innerImg = carrier.querySelector("img");
	return innerImg?.getAttribute("alt") ?? carrier.getAttribute("alt") ?? "";
}

function decorateTimestampAnchor(
	a: HTMLElement,
	{ label, seconds, end, url }: Moment,
	meta: NoteMeta,
	callbacks: PostProcessorCallbacks,
	variant: "inline" | "overlay",
): void {
	a.empty();
	a.addClass(variant === "overlay" ? "hn-shot-play" : "hn-timestamp");
	a.dataset.hnSeconds = String(seconds);
	a.setAttribute("href", url);
	a.setAttribute("aria-label", t("Play video at {time}", { time: label }));
	a.setAttribute("title", t("Jump to {time}", { time: label }));

	const iconSpan = a.createSpan({ cls: "hn-play-icon" });
	setIcon(iconSpan, "play");
	a.createSpan({ cls: "hn-time-label", text: label });

	a.addEventListener("click", (evt) => {
		const forceBrowser = evt.metaKey || evt.ctrlKey;
		evt.preventDefault();
		evt.stopPropagation();
		callbacks.onPlay({
			url,
			seconds,
			end,
			label,
			title: meta.title,
			author: meta.author,
			docId: meta.docId,
			forceBrowser,
		});
	});
}

function enhanceScreenshotCards(
	el: HTMLElement,
	meta: NoteMeta,
	callbacks: PostProcessorCallbacks,
	showCaptions: boolean,
): void {
	const paragraphs = Array.from(el.querySelectorAll("p"));

	for (const p of paragraphs) {
		if (p.closest(".hn-shot-card, .hn-video-header")) continue;

		// Pattern A (standard HoverNotes output): `![alt](img)\n[04:12](url)`
		// Obsidian renders both inside the same <p> separated by <br> or whitespace.
		const children = Array.from(p.childNodes).filter((node) => {
			if (node.nodeType === Node.TEXT_NODE) {
				return (node.textContent ?? "").trim().length > 0;
			}
			return true;
		});

		const imgIdx = children.findIndex((node) => isImageCarrier(node));
		if (imgIdx === -1) continue;

		let tsAnchor: HTMLElement | null = null;
		let moment: Moment | null = null;
		let brToRemove: HTMLElement | null = null;

		const next1 = children[imgIdx + 1];
		const next2 = children[imgIdx + 2];

		if (
			next1?.instanceOf(HTMLElement) &&
			next1.tagName === "BR" &&
			next2?.instanceOf(HTMLElement) &&
			(moment = momentOf(next2, meta))
		) {
			brToRemove = next1;
			tsAnchor = next2;
		} else if (next1?.instanceOf(HTMLElement) && (moment = momentOf(next1, meta))) {
			tsAnchor = next1;
		}

		// Pattern B: image alone in <p>, followed immediately by a <p> containing only a timestamp link.
		let siblingParaToRemove: HTMLElement | null = null;
		if (!tsAnchor && children.length === 1) {
			const nextEl = p.nextElementSibling;
			if (nextEl && nextEl.tagName === "P") {
				const sibChildren = Array.from(nextEl.childNodes).filter((node) => {
					if (node.nodeType === Node.TEXT_NODE) {
						return (node.textContent ?? "").trim().length > 0;
					}
					return true;
				});
				const only = sibChildren[0];
				if (sibChildren.length === 1 && only.instanceOf(HTMLElement) && (moment = momentOf(only, meta))) {
					tsAnchor = only;
					siblingParaToRemove = nextEl as HTMLElement;
				}
			}
		}

		if (!tsAnchor || !moment) continue;

		const carrier = children[imgIdx] as HTMLElement;
		const alt = findAltText(carrier);

		const card = createEl("figure", { cls: "hn-shot-card" });

		const mediaWrap = card.createDiv({ cls: "hn-shot-media" });
		carrier.parentNode?.insertBefore(card, carrier);
		mediaWrap.appendChild(carrier);

		if (brToRemove) brToRemove.remove();
		mediaWrap.appendChild(tsAnchor);
		decorateTimestampAnchor(tsAnchor, moment, meta, callbacks, "overlay");

		if (showCaptions && isMeaningfulAltText(alt)) {
			card.createEl("figcaption", {
				cls: "hn-shot-caption",
				text: alt.trim(),
			});
		}

		if (siblingParaToRemove) {
			siblingParaToRemove.remove();
		}

		// If the paragraph now only holds our figure, unwrap it so valid HTML & spacing stay clean.
		const remaining = Array.from(p.childNodes).filter((node) => {
			if (node.nodeType === Node.TEXT_NODE) {
				return (node.textContent ?? "").trim().length > 0;
			}
			return true;
		});
		if (remaining.length === 1 && remaining[0] === card) {
			p.replaceWith(card);
		}
	}
}

/**
 * Where someone reads the note, so that its buttons can be pressed. PDFs, slides and pages that other plugins make are
 * drawn from the same note, but without its sections or away from the tabs. A note inside another has no sections either.
 */
function isRead(el: HTMLElement, hasSections: boolean): boolean {
	if (!hasSections && !el.closest(".markdown-embed")) return false;
	return !el.isConnected || !!el.closest(".workspace-leaf, .hover-popover");
}

function renderVideoHeader(
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext,
	meta: NoteMeta,
	callbacks: PostProcessorCallbacks,
): void {
	// Obsidian renders each cell of a table in Live Preview by itself, without the note's properties.
	if (!meta.source || !ctx.frontmatter) return;

	// Only once, on the properties, which are the note's first section. The sections aren't on the page yet.
	const sectionInfo = ctx.getSectionInfo(el);
	if (sectionInfo && sectionInfo.lineStart > 0) return;
	if (!isRead(el, sectionInfo !== null)) return;
	if (!callbacks.isVideoNote(ctx.sourcePath, sectionInfo?.text)) return;

	const parentContainer = el.closest(".markdown-preview-sizer, .markdown-reading-view");
	if (parentContainer?.querySelector(".hn-video-header")) return;

	const header = buildVideoHeaderElement(
		{
			sourcePath: ctx.sourcePath,
			source: meta.source,
			title: meta.title,
			author: meta.author,
			docId: meta.docId,
			transcriptProp: meta.transcriptProp,
		},
		callbacks,
	);
	if (header) {
		el.prepend(header);
	}
}

export function createHoverNotesPostProcessor(callbacks: PostProcessorCallbacks) {
	return (el: HTMLElement, ctx: MarkdownPostProcessorContext): void => {
		const settings = callbacks.getSettings();
		const meta = callbacks.getNoteMeta(ctx.sourcePath);

		if (settings.showVideoHeader && meta.source) {
			renderVideoHeader(el, ctx, meta, callbacks);
		}

		if (settings.enhanceScreenshots || settings.enhanceTimestamps) linkLocalTimestamps(el);

		if (settings.enhanceScreenshots) {
			enhanceScreenshotCards(el, meta, callbacks, settings.showScreenshotCaptions);
		}

		if (settings.enhanceTimestamps) {
			showTimestampBlocks(el, ctx, meta, callbacks);
			const anchors = Array.from(el.querySelectorAll("a"));
			for (const anchor of anchors) {
				if (anchor.hasClass("hn-timestamp") || anchor.hasClass("hn-shot-play")) continue;
				const moment = momentOf(anchor, meta);
				if (moment) decorateTimestampAnchor(anchor, moment, meta, callbacks, "inline");
			}
		}
	};
}
