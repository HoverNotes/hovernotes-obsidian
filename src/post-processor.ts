import {
	setIcon,
	type MarkdownPostProcessorContext,
} from "obsidian";
import { buildVideoHeaderElement, type VideoHeaderCallbacks } from "./video-header";
import {
	formatMoment,
	isMeaningfulAltText,
	isTimestampLabel,
	MOMENT_LINK_SOURCE,
	parseMoment,
	parseVideoUrl,
} from "./video-url";
import { t } from "./i18n";

export type PostProcessorCallbacks = VideoHeaderCallbacks;

interface NoteMeta {
	source?: string;
	title?: string;
	author?: string;
	docId?: string;
	transcriptProp?: unknown;
}

function getNoteMeta(ctx: MarkdownPostProcessorContext): NoteMeta {
	const fm = ctx.frontmatter as Record<string, unknown> | undefined;
	if (!fm) return {};
	const source = typeof fm.source === "string" ? fm.source.trim() : undefined;
	const title = typeof fm.title === "string" ? fm.title.trim() : undefined;
	const author = typeof fm.author === "string" ? fm.author.trim() : undefined;
	const rawDocId = fm["hovernotes-id"];
	const docId = typeof rawDocId === "string" ? rawDocId.trim() : undefined;
	return { source, title, author, docId, transcriptProp: fm.transcript };
}

function isTimestampAnchor(el: Element): el is HTMLAnchorElement {
	if (el.tagName !== "A") return false;
	const a = el as HTMLAnchorElement;
	if (a.closest("code, pre, .hn-shot-play, .hn-video-header")) return false;
	return isTimestampLabel(a.textContent) && parseVideoUrl(a.getAttribute("href")) !== null;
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
		const parts = node.data.split(new RegExp(MOMENT_LINK_SOURCE));
		const out = createFragment();
		for (let i = 0; i < parts.length; i += 3) {
			out.append(parts[i]);
			if (parts[i + 1]) out.createEl("a", { href: parts[i + 2], text: parts[i + 1] });
		}
		node.replaceWith(out);
	}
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
	a: HTMLAnchorElement,
	meta: NoteMeta,
	callbacks: PostProcessorCallbacks,
	variant: "inline" | "overlay",
): void {
	const href = a.getAttribute("href") ?? "";
	const rawLabel = (a.textContent ?? "").trim();
	const moment = parseMoment(rawLabel);
	const seconds = moment?.seconds ?? null;
	const displayLabel = moment ? formatMoment(moment.seconds, moment.end) : rawLabel;

	a.empty();
	a.addClass(variant === "overlay" ? "hn-shot-play" : "hn-timestamp");
	if (seconds !== null) a.dataset.hnSeconds = String(seconds);
	a.setAttribute("aria-label", t("Play video at {time}", { time: displayLabel }));
	a.setAttribute("title", t("Jump to {time}", { time: displayLabel }));

	const iconSpan = a.createSpan({ cls: "hn-play-icon" });
	setIcon(iconSpan, "play");
	a.createSpan({ cls: "hn-time-label", text: displayLabel });

	a.addEventListener("click", (evt) => {
		const parsed = parseVideoUrl(href, seconds);
		const targetSeconds = seconds ?? parsed?.seconds ?? 0;
		const forceBrowser = evt.metaKey || evt.ctrlKey;
		evt.preventDefault();
		evt.stopPropagation();
		callbacks.onPlay({
			url: href,
			seconds: targetSeconds,
			end: moment?.end,
			label: displayLabel,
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

		let tsAnchor: HTMLAnchorElement | null = null;
		let brToRemove: HTMLElement | null = null;

		const next1 = children[imgIdx + 1];
		const next2 = children[imgIdx + 2];

		if (
			next1?.instanceOf(HTMLElement) &&
			next1.tagName === "BR" &&
			next2?.instanceOf(Element) &&
			isTimestampAnchor(next2)
		) {
			brToRemove = next1;
			tsAnchor = next2;
		} else if (next1?.instanceOf(Element) && isTimestampAnchor(next1)) {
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
				if (
					sibChildren.length === 1 &&
					sibChildren[0].instanceOf(Element) &&
					isTimestampAnchor(sibChildren[0])
				) {
					tsAnchor = sibChildren[0];
					siblingParaToRemove = nextEl as HTMLElement;
				}
			}
		}

		if (!tsAnchor) continue;

		const carrier = children[imgIdx] as HTMLElement;
		const alt = findAltText(carrier);

		const card = createEl("figure", { cls: "hn-shot-card" });

		const mediaWrap = card.createDiv({ cls: "hn-shot-media" });
		carrier.parentNode?.insertBefore(card, carrier);
		mediaWrap.appendChild(carrier);

		if (brToRemove) brToRemove.remove();
		mediaWrap.appendChild(tsAnchor);
		decorateTimestampAnchor(tsAnchor, meta, callbacks, "overlay");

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

function renderVideoHeader(
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext,
	meta: NoteMeta,
	callbacks: PostProcessorCallbacks,
): void {
	if (!meta.source) return;

	// Only inject once on the first content section of the rendered note.
	const sectionInfo = ctx.getSectionInfo(el);
	if (sectionInfo && sectionInfo.lineStart > 30) return;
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
		const meta = getNoteMeta(ctx);

		if (settings.showVideoHeader && meta.source) {
			renderVideoHeader(el, ctx, meta, callbacks);
		}

		if (settings.enhanceScreenshots || settings.enhanceTimestamps) linkLocalTimestamps(el);

		if (settings.enhanceScreenshots) {
			enhanceScreenshotCards(el, meta, callbacks, settings.showScreenshotCaptions);
		}

		if (settings.enhanceTimestamps) {
			const anchors = Array.from(el.querySelectorAll("a"));
			for (const anchor of anchors) {
				if (anchor.hasClass("hn-timestamp") || anchor.hasClass("hn-shot-play")) continue;
				if (!isTimestampAnchor(anchor)) continue;
				decorateTimestampAnchor(anchor, meta, callbacks, "inline");
			}
		}
	};
}
