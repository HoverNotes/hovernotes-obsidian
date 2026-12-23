export const CHROME_URL =
	"https://chromewebstore.google.com/detail/obsidian-ai-video-notes-s/fhdmbhgpabjkadpaafomaabbdckofphm";

/** hovernotes.io, saying which part of the plugin the link was in. */
export const siteUrl = (from: "settings" | "new-note-modal" | "player-empty") =>
	`https://hovernotes.io/?utm_source=obsidian-plugin&utm_medium=${from}`;

/**
 * Always the person's own browser: Obsidian would open the page in a tab of its own, where a
 * browser extension can't be added.
 */
export const openInBrowser = (url: string) => window.open(url, "_external");

/** How to open a video here from any browser. */
export const BOOKMARK_URL =
	"https://hovernotes.io/obsidian-plugin/open-from-browser?utm_source=obsidian-plugin&utm_medium=settings";

/** Holds YouTube's player for iPhones and iPads. The video and time come after a #, which isn't sent to us. */
export const PHONE_PLAYER_URL = "https://hovernotes.io/obsidian-plugin/player";

export const RELEASES_URL = "https://github.com/HoverNotes/hovernotes-obsidian/releases";
