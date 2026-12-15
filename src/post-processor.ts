import {
	setIcon,
	type MarkdownPostProcessorContext,
} from "obsidian";
import type { HoverNotesSettings, PlaybackRequest } from "./types";
import {
	formatTimestamp,
	isMeaningfulAltText,
	isTimestampLabel,
	parseTimestampSeconds,
	parseVideoUrl,
} from "./video-url";

export interface PostProcessorCallbacks {
	getSettings: () => HoverNotesSettings;
	onPlay: (req: PlaybackRequest) => void;
}

function getNoteMeta(ctx: MarkdownPostProcessorContext): {
	source?: string;
	title?: string;
	author?: string;
} {
	const fm = ctx.frontmatter as Record<string, unknown> | undefined;
	if (!fm) return {};
	const source = typeof fm.source === "string" ? fm.source.trim() : undefined;
	const title = typeof fm.title === "string" ? fm.title.trim() : undefined;
	const author = typeof fm.author === "string" ? fm.author.trim() : undefined;
	return { source, title, author };
}

function isTimestampAnchor(el: Element): el is HTMLAnchorElement {
	if (el.tagName !== "A") return false;
	const a = el as HTMLAnchorElement;
	if (a.closest("code, pre, .hn-shot-play, .hn-video-header")) return false;
	const href = a.getAttribute("href") ?? "";
	if (!/^https?:\/\//i.test(href)) return false;
	return isTimestampLabel(a.textContent);
}

function isImageCarrier(node: Node): node is HTMLElement {
	if (!(node instanceof HTMLElement)) return false;
	if (node.tagName === "IMG") return true;
	if (node.matches(".internal-embed.image-embed")) return true;
	return false;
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
	meta: { title?: string; author?: string },
	callbacks: PostProcessorCallbacks,
	variant: "inline" | "overlay",
): void {
	const href = a.getAttribute("href") ?? "";
	const rawLabel = (a.textContent ?? "").trim();
	const seconds = parseTimestampSeconds(rawLabel);
	const displayLabel = seconds !== null ? formatTimestamp(seconds) : rawLabel;

	a.empty();
	a.addClass(variant === "overlay" ? "hn-shot-play" : "hn-timestamp");
	a.setAttribute("aria-label", `Play video at ${displayLabel}`);
	a.setAttribute("title", `Jump to ${displayLabel}`);

	const iconSpan = a.createSpan({ cls: "hn-play-icon" });
	setIcon(iconSpan, "play");
	a.createSpan({ cls: "hn-time-label", text: displayLabel });

	a.addEventListener("click", (evt) => {
		const settings = callbacks.getSettings();
		const parsed = parseVideoUrl(href, seconds);
		if (settings.playbackMode === "side-player" && parsed?.embedUrl) {
			evt.preventDefault();
			evt.stopPropagation();
			callbacks.onPlay({
				url: href,
				seconds: seconds ?? parsed.seconds,
				label: displayLabel,
				title: meta.title,
				author: meta.author,
			});
		}
	});
}

function enhanceScreenshotCards(
	el: HTMLElement,
	meta: { title?: string; author?: string },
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

		if (next1 instanceof HTMLElement && next1.tagName === "BR" && next2 instanceof Element && isTimestampAnchor(next2)) {
			brToRemove = next1;
			tsAnchor = next2;
		} else if (next1 instanceof Element && isTimestampAnchor(next1)) {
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
				if (sibChildren.length === 1 && sibChildren[0] instanceof Element && isTimestampAnchor(sibChildren[0])) {
					tsAnchor = sibChildren[0];
					siblingParaToRemove = nextEl as HTMLElement;
				}
			}
		}

		if (!tsAnchor) continue;

		const carrier = children[imgIdx] as HTMLElement;
		const alt = findAltText(carrier);

		const card = document.createElement("figure");
		card.addClass("hn-shot-card");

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
	meta: { source?: string; title?: string; author?: string },
	callbacks: PostProcessorCallbacks,
): void {
	if (!meta.source) return;
	const parsed = parseVideoUrl(meta.source);
	if (!parsed) return;

	// Only inject once on the first content section of the rendered note.
	const sectionInfo = ctx.getSectionInfo(el);
	if (sectionInfo && sectionInfo.lineStart > 30) return;

	const parentContainer = el.closest(".markdown-preview-sizer, .markdown-reading-view");
	if (parentContainer?.querySelector(".hn-video-header")) return;

	const header = document.createElement("div");
	header.addClass("hn-video-header");

	const left = header.createDiv({ cls: "hn-video-header-info" });
	left.createSpan({ cls: "hn-platform-badge", text: parsed.platformLabel });

	const textWrap = left.createDiv({ cls: "hn-video-header-text" });
	textWrap.createDiv({
		cls: "hn-video-header-title",
		text: meta.title || "Video study notes",
	});
	if (meta.author) {
		textWrap.createDiv({ cls: "hn-video-header-author", text: meta.author });
	}

	const actions = header.createDiv({ cls: "hn-video-header-actions" });
	const settings = callbacks.getSettings();
	const canEmbed = settings.playbackMode === "side-player" && Boolean(parsed.embedUrl);

	if (canEmbed) {
		const playBtn = actions.createEl("button", {
			cls: "hn-video-header-btn",
			attr: { type: "button" },
		});
		const iconEl = playBtn.createSpan({ cls: "hn-play-icon" });
		setIcon(iconEl, "play");
		playBtn.createSpan({ text: "Watch in pane" });
		playBtn.addEventListener("click", () => {
			callbacks.onPlay({
				url: parsed.originalUrl,
				seconds: parsed.seconds,
				title: meta.title,
				author: meta.author,
			});
		});

		const extLink = actions.createEl("a", {
			cls: "hn-video-header-ext",
			href: parsed.originalUrl,
			attr: {
				target: "_blank",
				rel: "noopener noreferrer",
				"aria-label": "Open video in browser",
				title: "Open video in browser",
			},
		});
		setIcon(extLink, "external-link");
	} else {
		const openLink = actions.createEl("a", {
			cls: "hn-video-header-btn",
			href: parsed.originalUrl,
			attr: {
				target: "_blank",
				rel: "noopener noreferrer",
			},
		});
		const iconEl = openLink.createSpan({ cls: "hn-play-icon" });
		setIcon(iconEl, "external-link");
		openLink.createSpan({ text: "Open video" });
	}

	el.prepend(header);
}

export function createHoverNotesPostProcessor(callbacks: PostProcessorCallbacks) {
	return (el: HTMLElement, ctx: MarkdownPostProcessorContext): void => {
		const settings = callbacks.getSettings();
		const meta = getNoteMeta(ctx);

		if (settings.showVideoHeader && meta.source) {
			renderVideoHeader(el, ctx, meta, callbacks);
		}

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
