import { setIcon } from "obsidian";
import type { HoverNotesSettings, ParsedVideoUrl, PlaybackRequest } from "./types";
import { buildHoverNotesHandoffUrl, formatTimestamp, parseVideoUrl } from "./video-url";

/** Sent to a header when someone has watched more of its video. */
export const REFRESH_HEADER = "hn-refresh-header";

export interface VideoHeaderMeta {
	sourcePath: string;
	source?: string;
	title?: string;
	author?: string;
	docId?: string;
	transcriptProp?: unknown;
}

export interface VideoHeaderCallbacks {
	getSettings: () => HoverNotesSettings;
	canPlayHere: (parsed: ParsedVideoUrl) => boolean;
	onPlay: (req: PlaybackRequest) => void;
	hasTranscript: (sourcePath: string, docId?: string, transcriptProp?: unknown) => boolean;
	/** Where to pick the video up again. */
	getResumePoint: (sourcePath: string) => Promise<number | null>;
	/** `text` is the note, when it's already at hand. */
	isVideoNote: (sourcePath: string, text?: string) => boolean;
	onSearchTranscript: (sourcePath: string) => void;
}

/**
 * Build the compact video header bar (platform badge, title, optional
 * Transcript search button, Resume pill, and Continue in HoverNotes handoff).
 * Used in both Reading View and Live Preview.
 */
export function buildVideoHeaderElement(
	meta: VideoHeaderMeta,
	callbacks: VideoHeaderCallbacks,
	extraClass?: string,
): HTMLElement | null {
	if (!meta.source) return null;
	const parsed = parseVideoUrl(meta.source);
	if (!parsed) return null;

	const header = createDiv({
		cls: extraClass ? `hn-video-header ${extraClass}` : "hn-video-header",
	});

	const left = header.createDiv({ cls: "hn-video-header-info" });
	left.createSpan({ cls: "hn-platform-badge", text: parsed.platformLabel });

	const textWrap = left.createDiv({ cls: "hn-video-header-text" });
	textWrap.createDiv({
		cls: "hn-video-header-title",
		text: meta.title || "Video study notes",
	});
	if (
		meta.author &&
		meta.author.trim().toLowerCase() !== parsed.platformLabel.trim().toLowerCase()
	) {
		textWrap.createDiv({ cls: "hn-video-header-author", text: meta.author });
	}

	const actions = header.createDiv({ cls: "hn-video-header-actions" });
	const settings = callbacks.getSettings();
	const isLocal = parsed.platform === "local";
	const canEmbed = isLocal || (settings.playbackMode === "side-player" && callbacks.canPlayHere(parsed));
	const isHoverNotesNote = Boolean(meta.docId);

	let latestSeconds = parsed.seconds;

	if (callbacks.hasTranscript(meta.sourcePath, meta.docId, meta.transcriptProp)) {
		const transcriptBtn = actions.createEl("button", {
			cls: "hn-video-header-secondary",
			attr: {
				type: "button",
				"aria-label": "Search video transcript",
				title: "Search spoken words in local transcript",
			},
		});
		const iconEl = transcriptBtn.createSpan({ cls: "hn-play-icon" });
		setIcon(iconEl, "file-text");
		transcriptBtn.createSpan({ text: "Transcript" });
		transcriptBtn.addEventListener("click", () => {
			callbacks.onSearchTranscript(meta.sourcePath);
		});
	}

	let primaryLabelEl: HTMLElement | null = null;
	let browserLinkEl: HTMLAnchorElement | null = null;

	if (canEmbed) {
		const playBtn = actions.createEl("button", {
			cls: "hn-video-header-btn",
			attr: { type: "button" },
		});
		const iconEl = playBtn.createSpan({ cls: "hn-play-icon" });
		setIcon(iconEl, "play");
		primaryLabelEl = playBtn.createSpan({ text: "Watch" });
		playBtn.addEventListener("click", () => {
			// They may have watched more since this header was drawn.
			void callbacks.getResumePoint(meta.sourcePath).then((seconds) =>
				callbacks.onPlay({
					url: parsed.originalUrl,
					seconds: seconds ?? latestSeconds,
					title: meta.title,
					author: meta.author,
					docId: meta.docId,
				}),
			);
		});

		// A file on this computer has no page to open in the browser.
		if (isLocal) {
			browserLinkEl = null;
		} else if (isHoverNotesNote) {
			const continueHref = buildHoverNotesHandoffUrl(parsed.originalUrl, {
				seconds: latestSeconds,
				docId: meta.docId,
				resume: true,
			});
			browserLinkEl = actions.createEl("a", {
				cls: "hn-video-header-secondary",
				href: continueHref,
				attr: {
					target: "_external",
					rel: "noopener noreferrer",
					"aria-label": "Continue in HoverNotes browser extension",
					title: "Continue in HoverNotes (opens in your browser)",
				},
			});
			const extIcon = browserLinkEl.createSpan({ cls: "hn-play-icon" });
			setIcon(extIcon, "external-link");
			browserLinkEl.createSpan({ text: "Continue" });
		} else {
			browserLinkEl = actions.createEl("a", {
				cls: "hn-video-header-ext",
				href: buildHoverNotesHandoffUrl(parsed.originalUrl, { seconds: latestSeconds }),
				attr: {
					target: "_external",
					rel: "noopener noreferrer",
					"aria-label": "Open video in browser",
					title: "Open video in browser",
				},
			});
			setIcon(browserLinkEl, "external-link");
		}
	} else {
		const initialHref = buildHoverNotesHandoffUrl(parsed.originalUrl, {
			seconds: latestSeconds,
			docId: meta.docId,
			resume: isHoverNotesNote,
		});
		browserLinkEl = actions.createEl("a", {
			cls: "hn-video-header-btn",
			href: initialHref,
			attr: {
				target: "_external",
				rel: "noopener noreferrer",
			},
		});
		const iconEl = browserLinkEl.createSpan({ cls: "hn-play-icon" });
		setIcon(iconEl, "external-link");
		primaryLabelEl = browserLinkEl.createSpan({
			text: isHoverNotesNote ? "Continue in HoverNotes" : "Open video",
		});
	}

	if (browserLinkEl) {
		const linkEl = browserLinkEl;
		linkEl.addEventListener("click", (evt) => {
			const href = linkEl.getAttribute("href");
			if (!href) return;
			evt.preventDefault();
			evt.stopPropagation();
			window.open(href, "_external");
		});
	}

	// Hydrate the resume pill (e.g. "Resume 34:10" / "Continue at 34:10").
	const showResumePoint = (seconds: number | null): void => {
		if (seconds === null) return;
		const latest = { seconds, label: formatTimestamp(seconds) };
		latestSeconds = latest.seconds;

		if (canEmbed) {
			if (primaryLabelEl) {
				primaryLabelEl.setText(`Resume ${latest.label}`);
			}
			if (browserLinkEl) {
				browserLinkEl.setAttribute(
					"href",
					buildHoverNotesHandoffUrl(parsed.originalUrl, {
						seconds: latest.seconds,
						docId: meta.docId,
						resume: isHoverNotesNote,
					}),
				);
				if (isHoverNotesNote) {
					browserLinkEl.setAttribute(
						"title",
						`Continue in HoverNotes at ${latest.label}`,
					);
				}
			}
		} else {
			if (primaryLabelEl) {
				primaryLabelEl.setText(
					isHoverNotesNote ? `Continue at ${latest.label}` : `Open at ${latest.label}`,
				);
			}
			if (browserLinkEl) {
				browserLinkEl.setAttribute(
					"href",
					buildHoverNotesHandoffUrl(parsed.originalUrl, {
						seconds: latest.seconds,
						docId: meta.docId,
						resume: isHoverNotesNote,
					}),
				);
			}
		}
	};
	const hydrate = (): void => void callbacks.getResumePoint(meta.sourcePath).then(showResumePoint);
	header.addEventListener(REFRESH_HEADER, hydrate);
	hydrate();

	return header;
}
