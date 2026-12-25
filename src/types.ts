export type PlaybackMode = "side-player" | "browser";
export type PictureFormat = "jpeg" | "png";
export type VideoPlace = "left" | "right" | "above" | "window";
/** Where the buttons are that add to the note: under the video, in the note, or both. */
export type ButtonsPlace = "video" | "note" | "both";
/** What a button says now, and whether it's on. */
export interface ButtonLabel {
	text: string;
	hint: string;
	on: boolean;
}

export type VideoDetails = "new" | "all" | "off";

export interface HoverNotesSettings {
	enhanceScreenshots: boolean;
	enhanceTimestamps: boolean;
	showVideoHeader: boolean;
	showScreenshotCaptions: boolean;
	playbackMode: PlaybackMode;
	/** A timestamp starts this many seconds before the moment they added it. */
	timestampLead: number;
	/** Pause the video whenever they add something to the note. */
	pauseOnAdd: boolean;
	/** How a timestamp or clip they add is written, with {time}, {link} and {title}. */
	timestampPattern: string;
	pictureFormat: PictureFormat;
	/** Which notes get the video's title, link and date when they add something. */
	videoDetails: VideoDetails;
	/** Where a video opens when there's no player yet. */
	videoPlace: VideoPlace;
	buttonsPlace: ButtonsPlace;
	/** How far the skip buttons and commands go. */
	skipSeconds: number;
	/** The language AI Notes writes in, or "" for Obsidian's own. */
	aiNotesLanguage: string;
	aiNotesPictures: boolean;
	showWhatsNew: boolean;
	/** The newest version of the plugin this vault has had, or null when nothing was kept yet. */
	seenVersion: string | null;
}

export const TIMESTAMP_LEADS = [0, 3, 5, 10];
export const SKIP_SECONDS = [3, 5, 10, 15, 30];

export const DEFAULT_SETTINGS: HoverNotesSettings = {
	enhanceScreenshots: true,
	enhanceTimestamps: true,
	showVideoHeader: true,
	showScreenshotCaptions: true,
	playbackMode: "side-player",
	timestampLead: 0,
	pauseOnAdd: false,
	timestampPattern: "[{time}]({link})",
	pictureFormat: "jpeg",
	videoDetails: "new",
	videoPlace: "left",
	buttonsPlace: "note",
	skipSeconds: 10,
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

export interface Moment {
	label: string;
	seconds: number;
	/** Where a clip ends, or null for a single moment. */
	end: number | null;
	url: string;
}

export interface TimestampMatch extends Moment {
	lineNumber: number;
	/** Where it is in that line. */
	from: number;
	to: number;
	context: string;
	heading: string | null;
	/** A code block, not a link in a line. */
	inBlock?: boolean;
}

/** Another plugin's code block with a time in it, or with the video for the times under it. */
export interface TimestampBlock {
	/** Its first and last line, counted from 1. */
	line: number;
	lastLine: number;
	moment: Moment | null;
	/** The video, for a block that holds a link. */
	video: ParsedVideoUrl | null;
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

export interface PlayerTarget {
	parsed: ParsedVideoUrl;
	title?: string;
	author?: string;
	/** Playing a clip: where it ends. */
	end?: number | null;
	/** Local videos: Obsidian's address for the file, or null when we don't know where it is. */
	file?: { src: string | null; vaultPath: string | null };
	/** Local videos: two folders can each have a "lecture 1.mp4", so progress goes by the whole path. */
	progressKey?: string;
}
