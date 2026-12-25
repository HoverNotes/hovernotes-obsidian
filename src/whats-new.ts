import { Modal, setIcon, Setting, type App } from "obsidian";
import { t, type Text } from "./i18n";
import { openInBrowser, RELEASES_URL } from "./links";

interface Highlight {
	version: string;
	icon: string;
	title: Text;
	text: Text;
}

/** What people should hear about, newest first. Everything else is in CHANGELOG.md only. */
const HIGHLIGHTS: Highlight[] = [
	{ version: "2.10.0", icon: "globe", title: "More sites play in Obsidian", text: "Google Drive, Reddit, PBS, egghead and more. New video note has the whole list, under All sites." },
	{ version: "2.9.0", icon: "image", title: "See the video before you make its note", text: "Paste a link in New video note and its picture and title show right away, for YouTube, Bilibili, TED and many other sites." },
	{ version: "2.8.0", icon: "clock", title: "Video buttons in your note", text: "AI Notes, Timestamp, Screenshot and Clip are now in your note, so you always know which note they add to. You can change this in the settings." },
	{ version: "2.8.0", icon: "arrow-left-right", title: "From a video to its note, and back", text: "Press Open note under a video and its note opens beside it. The button at the top of any note opens its video, or adds one." },
	{ version: "2.7.0", icon: "file-video", title: "Notes that remember their video", text: "When you add to a new note, it gets the video's title, link and date. Your other notes stay as they are. You can change this in the settings." },
	{ version: "2.6.0", icon: "smartphone", title: "Larger video on your phone", text: "While you type, the video stays large and the buttons sit in Obsidian's bar above the keyboard." },
	{ version: "2.5.0", icon: "smartphone", title: "Watch on your phone", text: "The video plays at the top of your note, so you can write while you watch." },
	{ version: "2.4.0", icon: "bookmark", title: "Open videos from your browser", text: "A bookmark button opens the video you're watching in Obsidian, at the same moment. Get it in the settings." },
	{ version: "2.4.0", icon: "list-video", title: "Chapters", text: "A YouTube video's chapters show on the timeline and in the transcript." },
	{ version: "2.4.0", icon: "sliders-horizontal", title: "Use it your way", text: "Choose where the video opens and how timestamps are written. You can also copy a timestamp or a screenshot to use anywhere." },
	{ version: "2.3.0", icon: "timer", title: "Keep up with the lecture", text: "Timestamps can start a few seconds earlier, and the video can pause while you write. Turn them on in the settings." },
	{ version: "2.3.0", icon: "history", title: "Your old notes play here", text: "Notes from many other video plugins open with their video and timestamps, just as they are." },
	{ version: "2.2.0", icon: "eye", title: "See your notes coming", text: "While AI Notes is on, your note shows that HoverNotes is watching, when the next notes come and where they'll go." },
	{ version: "2.1.0", icon: "keyboard", title: "Shortcuts", text: "Hover over a button under the video to see its shortcut. Right-click it to set one." },
	{ version: "2.0.0", icon: "notebook-pen", title: "AI Notes", text: "Study notes written into your note as you watch. New accounts get 20 free minutes." },
	{ version: "1.5.0", icon: "captions", title: "Transcript", text: "Read along under the video, search, and click a line to jump there." },
	{ version: "1.5.0", icon: "scissors", title: "Clip", text: "Mark where a part starts and ends. The link in your note plays only that part." },
];

const isNewer = (version: string, than: string): boolean => version.localeCompare(than, "en", { numeric: true }) > 0;

/** `seen` is the version they had before, or null when they had one from before we kept track. */
export function newSince(seen: string | null, now: string): Highlight[] {
	return HIGHLIGHTS.filter(({ version }) => !isNewer(version, now) && (seen === null || isNewer(version, seen)));
}

/** The newest version they've had, so going back to an older one and updating again shows nothing twice. */
export function newestOf(seen: string | null, now: string): string {
	return seen !== null && isNewer(seen, now) ? seen : now;
}

export class WhatsNewModal extends Modal {
	constructor(
		app: App,
		private readonly highlights = HIGHLIGHTS,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(t("What's new"));
		const list = this.contentEl.createDiv({ cls: "hn-news" });
		for (const { icon, title, text } of this.highlights) {
			const item = list.createDiv({ cls: "hn-news-item" });
			setIcon(item.createSpan({ cls: "hn-news-icon" }), icon);
			const words = item.createDiv();
			words.createDiv({ cls: "hn-news-title", text: t(title) });
			words.createDiv({ cls: "hn-news-text", text: t(text) });
		}
		new Setting(this.contentEl)
			.addButton((btn) => btn.setButtonText(t("All changes")).onClick(() => openInBrowser(RELEASES_URL)))
			.addButton((btn) => {
				btn.setButtonText(t("Got it"))
					.setCta()
					.onClick(() => this.close());
				// Obsidian focuses the first button once the window is open; Enter should close it instead.
				window.setTimeout(() => {
					btn.buttonEl.focus({ preventScroll: true });
					// A long list starts at the top.
					list.firstElementChild?.scrollIntoView({ block: "end" });
				});
			});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
