export type PlaybackMode = "side-player" | "browser";

export interface HoverNotesSettings {
	enhanceScreenshots: boolean;
	enhanceTimestamps: boolean;
	showVideoHeader: boolean;
	showScreenshotCaptions: boolean;
	playbackMode: PlaybackMode;
	/** The language AI Notes writes in, or "" for Obsidian's own. */
	aiNotesLanguage: string;
	aiNotesPictures: boolean;
	showWhatsNew: boolean;
	/** The newest version of the plugin this vault has had, or null when nothing was kept yet. */
	seenVersion: string | null;
}

export const DEFAULT_SETTINGS: HoverNotesSettings = {
	enhanceScreenshots: true,
	enhanceTimestamps: true,
	showVideoHeader: true,
	showScreenshotCaptions: true,
	playbackMode: "side-player",
	aiNotesLanguage: "",
	aiNotesPictures: true,
	showWhatsNew: true,
	seenVersion: null,
};

export type VideoPlatform =
	| "youtube"
	| "vimeo"
	| "udemy"
	| "coursera"
	| "linkedin"
	| "skillshare"
	| "edx"
	| "canvas"
	| "panopto"
	| "local"
	| "web";

export interface ParsedVideoUrl {
	platform: VideoPlatform;
	platformLabel: string;
	originalUrl: string;
	/** Exact seconds parsed from the URL or fallback label. */
	seconds: number;
	/** Privacy-friendly embed URL for YouTube/Vimeo side-pane playback, or null. */
	embedUrl: string | null;
	/** Canonical video identifier (YouTube/Vimeo id or origin+pathname) for detecting same-video seeks. */
	videoKey: string;
	/** Local videos only: the file as the note names it (a vault link, a bare name or a full path). */
	localPath?: string;
}

export interface TimestampMatch {
	label: string;
	seconds: number;
	/** Where a clip ends, or null for a single moment. */
	end: number | null;
	url: string;
	lineNumber: number;
	context: string;
	heading: string | null;
}

export interface PlaybackRequest {
	url: string;
	seconds?: number;
	/** Play a clip: stop here. */
	end?: number | null;
	label?: string;
	title?: string;
	author?: string;
	docId?: string;
	/** What its progress is kept under, when that isn't the link. */
	progressKey?: string;
	resume?: boolean;
	forceBrowser?: boolean;
}

export interface HoverNotesHandoffOptions {
	seconds?: number | null;
	docId?: string | null;
	resume?: boolean;
}

export interface TranscriptSegment {
	startSeconds: number;
	endSeconds: number | null;
	label: string;
	text: string;
}

/** Where someone stopped in a video, on this computer. */
export interface WatchProgress {
	seconds: number;
	duration: number;
	at: number;
}
