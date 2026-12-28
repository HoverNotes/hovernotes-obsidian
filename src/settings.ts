import {
	Platform,
	PluginSettingTab,
	Setting,
	requireApiVersion,
	type App,
	type SettingDefinitionItem,
} from "obsidian";
import type HoverNotesPlugin from "./main";
import {
	DEFAULT_SETTINGS,
	SKIP_SECONDS,
	TIMESTAMP_LEADS,
	type ButtonsPlace,
	type HoverNotesSettings,
	type PictureFormat,
	type PlaybackMode,
	type VideoDetails,
	type VideoPlace,
} from "./types";
import { isTimestampPattern } from "./video-url";
import { NOTE_LANGUAGES, noteLanguage } from "./ai-notes";
import { t } from "./i18n";
import { WhatsNewModal } from "./whats-new";
import { BOOKMARK_URL, CHROME_URL, openInBrowser, siteUrl } from "./links";

type SettingKey = keyof HoverNotesSettings;

const PICTURE_FORMATS: Record<PictureFormat, string> = { jpeg: "JPEG", png: "PNG" };

export class HoverNotesSettingTab extends PluginSettingTab {
	private readonly plugin: HoverNotesPlugin;

	constructor(app: App, plugin: HoverNotesPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/** The account changed while the settings may be open. */
	refresh(): void {
		if (!this.containerEl.isShown()) return;
		if (requireApiVersion("1.13.0")) this.update();
		else this.draw();
	}

	private showAccount(setting: Setting): void {
		const { account } = this.plugin.aiNotes;
		if (account.email === null) {
			setting.setDesc(t("Study notes written into your note as you watch. New accounts get 20 free minutes."));
			setting.addButton((btn) =>
				btn
					.setButtonText(t("Sign in"))
					.setCta()
					.onClick(() => this.plugin.aiNotes.offerSignIn(true)),
			);
			return;
		}
		const { allowance } = account;
		const left =
			allowance && !allowance.unlimited
				? t("{minutes} AI minutes left", { minutes: String(Math.max(0, Math.floor(allowance.secondsLeft / 60))) })
				: "";
		setting.setDesc([account.email, left].filter(Boolean).join(" · "));
		setting.addButton((btn) => btn.setButtonText(t("Sign out")).onClick(() => void account.signOut()));
	}

	private showNews(setting: Setting): void {
		setting
			.setDesc(t("Opens after an update that brings something new."))
			.addButton((btn) => btn.setButtonText(t("Show")).onClick(() => new WhatsNewModal(this.app).open()))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.showWhatsNew).onChange((value) => this.setControlValue("showWhatsNew", value)),
			);
	}

	private showBookmark(setting: Setting): void {
		setting
			.setDesc(t("Add a bookmark button to any browser. Press it on a video to open it in Obsidian."))
			.addButton((btn) => btn.setButtonText(t("Get the button")).onClick(() => openInBrowser(BOOKMARK_URL)));
	}

	private noteLanguages(): Record<string, string> {
		return {
			"": t("Same as Obsidian ({language})", { language: noteLanguage("").label }),
			...Object.fromEntries(Object.entries(NOTE_LANGUAGES).map(([code, { label }]) => [code, label])),
		};
	}

	private secondsOptions(choices: number[]): Record<string, string> {
		return Object.fromEntries(choices.map((n) => [n, n ? t("{seconds} seconds", { seconds: String(n) }) : t("Off")]));
	}

	private videoPlaces(): Record<VideoPlace, string> {
		return {
			left: t("Left of the note"),
			right: t("Right of the note"),
			above: t("Above the note"),
			window: t("In its own window"),
		};
	}

	private buttonPlaces(): Record<ButtonsPlace, string> {
		return { note: t("In the note"), video: t("Under the video"), both: t("In the note and under the video") };
	}

	private detailChoices(): Record<VideoDetails, string> {
		return { new: t("To new notes"), all: t("To every note"), off: t("Off") };
	}

	/** What's wrong with it, if anything. Nothing at all means the usual way. */
	private checkPattern(value: string): string | undefined {
		return !value.trim() || isTimestampPattern(value.trim()) ? undefined : t("Without [{time}]({link}) you couldn't click it, so this isn't saved.");
	}

	getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		return [
			{
				type: "group",
				heading: t("AI Notes"),
				visible: Platform.isDesktopApp,
				items: [
					{ name: t("HoverNotes account"), render: (setting) => this.showAccount(setting) },
					{
						name: t("Language of the notes"),
						control: {
							type: "dropdown",
							key: "aiNotesLanguage",
							defaultValue: DEFAULT_SETTINGS.aiNotesLanguage,
							options: this.noteLanguages(),
						},
					},
					{
						name: t("Pictures in the notes"),
						desc: t("Add important pictures, such as a diagram or a formula."),
						control: {
							type: "toggle",
							key: "aiNotesPictures",
							defaultValue: DEFAULT_SETTINGS.aiNotesPictures,
						},
					},
				],
			},
			{
				type: "group",
				heading: t("How video notes look"),
				items: [
					{
						name: t("Play button on screenshots"),
						desc: t("Click a screenshot to watch that moment."),
						control: {
							type: "toggle",
							key: "enhanceScreenshots",
							defaultValue: DEFAULT_SETTINGS.enhanceScreenshots,
						},
					},
					{
						name: t("Screenshot captions"),
						desc: t("Show the description under each screenshot."),
						control: {
							type: "toggle",
							key: "showScreenshotCaptions",
							defaultValue: DEFAULT_SETTINGS.showScreenshotCaptions,
						},
					},
					{
						name: t("Timestamp buttons"),
						desc: t("Show timestamps such as 04:12 as small buttons."),
						control: {
							type: "toggle",
							key: "enhanceTimestamps",
							defaultValue: DEFAULT_SETTINGS.enhanceTimestamps,
						},
					},
					{
						name: t("Video bar"),
						desc: t("Show the video and a Watch button at the top of its note."),
						control: {
							type: "toggle",
							key: "showVideoHeader",
							defaultValue: DEFAULT_SETTINGS.showVideoHeader,
						},
					},
				],
			},
			{
				type: "group",
				heading: t("Adding to your note"),
				items: [
					{
						name: t("Add video details"),
						desc: t("Put the video's title, link and date at the top of the note, so it opens with its video next time."),
						control: {
							type: "dropdown",
							key: "videoDetails",
							defaultValue: DEFAULT_SETTINGS.videoDetails,
							options: this.detailChoices(),
						},
					},
					{
						name: t("Start timestamps earlier"),
						desc: t("You often press the button a few seconds after the good part began."),
						control: {
							type: "dropdown",
							key: "timestampLead",
							defaultValue: String(DEFAULT_SETTINGS.timestampLead),
							options: this.secondsOptions(TIMESTAMP_LEADS),
						},
					},
					{
						name: t("Pause when you add something"),
						desc: t("The video waits while you write."),
						control: {
							type: "toggle",
							key: "pauseOnAdd",
							defaultValue: DEFAULT_SETTINGS.pauseOnAdd,
						},
					},
					{
						name: t("How timestamps are written"),
						desc: t("Keep [{time}]({link}). You can put words and {title} around it."),
						control: {
							type: "text",
							key: "timestampPattern",
							defaultValue: DEFAULT_SETTINGS.timestampPattern,
							placeholder: DEFAULT_SETTINGS.timestampPattern,
							validate: (value) => this.checkPattern(value),
						},
					},
					{
						name: t("Save screenshots as"),
						desc: t("Small text is sharper in a PNG, and the file is bigger."),
						visible: Platform.isDesktopApp,
						control: {
							type: "dropdown",
							key: "pictureFormat",
							defaultValue: DEFAULT_SETTINGS.pictureFormat,
							options: PICTURE_FORMATS,
						},
					},
				],
			},
			{
				type: "group",
				heading: t("Playback"),
				items: [
					{
						name: t("When clicking a timestamp"),
						desc: t("On phones and tablets, YouTube, Vimeo and the videos in your vault can play in the note."),
						control: {
							type: "dropdown",
							key: "playbackMode",
							defaultValue: DEFAULT_SETTINGS.playbackMode,
							options: {
								"side-player": t("Watch beside the note"),
								browser: t("Always open in browser"),
							},
						},
					},
					{
						name: t("Where the video opens"),
						desc: t("In a narrow window, left and right become above."),
						visible: Platform.isDesktopApp,
						control: {
							type: "dropdown",
							key: "videoPlace",
							defaultValue: DEFAULT_SETTINGS.videoPlace,
							options: this.videoPlaces(),
						},
					},
					{
						name: t("Video buttons"),
						desc: t("Where the buttons are that add to your note. Play and skip are always under the video."),
						visible: Platform.isDesktopApp,
						control: {
							type: "dropdown",
							key: "buttonsPlace",
							defaultValue: DEFAULT_SETTINGS.buttonsPlace,
							options: this.buttonPlaces(),
						},
					},
					{
						name: t("Skip back and forward by"),
						control: {
							type: "dropdown",
							key: "skipSeconds",
							defaultValue: String(DEFAULT_SETTINGS.skipSeconds),
							options: this.secondsOptions(SKIP_SECONDS),
						},
					},
				],
			},
			{
				type: "group",
				visible: Platform.isDesktopApp,
				items: [{ name: t("What's new"), render: (setting) => this.showNews(setting) }],
			},
			{
				type: "group",
				heading: t("HoverNotes for your browser"),
				items: [
					{
						name: t("Open videos from your browser"),
						desc: t("Add a bookmark button to any browser. Press it on a video to open it in Obsidian."),
						render: (setting) => this.showBookmark(setting),
					},
					{
						name: t("Study notes taken for you"),
						desc: t("HoverNotes watches your video with you and saves study notes and screenshots to this vault, from YouTube, Udemy, Coursera, Canvas and your own videos."),
						render: (setting) => {
							setting
								.addButton((btn) =>
									btn
										.setButtonText(t("Get Chrome extension"))
										.setCta()
										.onClick(() => openInBrowser(CHROME_URL)),
								)
								.addButton((btn) =>
									btn.setButtonText(t("Visit hovernotes.io")).onClick(() => openInBrowser(siteUrl("settings"))),
								);
						},
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		const value = this.plugin.settings[key as SettingKey];
		// A dropdown's choices are texts.
		return typeof value === "number" ? String(value) : value;
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		switch (key as SettingKey) {
			case "enhanceScreenshots":
				this.plugin.settings.enhanceScreenshots = Boolean(value);
				break;
			case "showScreenshotCaptions":
				this.plugin.settings.showScreenshotCaptions = Boolean(value);
				break;
			case "enhanceTimestamps":
				this.plugin.settings.enhanceTimestamps = Boolean(value);
				break;
			case "showVideoHeader":
				this.plugin.settings.showVideoHeader = Boolean(value);
				break;
			case "playbackMode":
				if (value === "side-player" || value === "browser") {
					this.plugin.settings.playbackMode = value;
				}
				break;
			case "timestampLead":
				if (TIMESTAMP_LEADS.includes(Number(value))) this.plugin.settings.timestampLead = Number(value);
				break;
			case "pauseOnAdd":
				this.plugin.settings.pauseOnAdd = Boolean(value);
				break;
			case "timestampPattern": {
				const pattern = String(value).trim();
				if (this.checkPattern(pattern)) return;
				this.plugin.settings.timestampPattern = pattern || DEFAULT_SETTINGS.timestampPattern;
				break;
			}
			case "pictureFormat":
				if (value === "jpeg" || value === "png") this.plugin.settings.pictureFormat = value;
				break;
			case "videoPlace":
				if (String(value) in this.videoPlaces()) this.plugin.settings.videoPlace = value as VideoPlace;
				break;
			case "buttonsPlace":
				if (String(value) in this.buttonPlaces()) this.plugin.settings.buttonsPlace = value as ButtonsPlace;
				break;
			case "videoDetails":
				if (String(value) in this.detailChoices()) this.plugin.settings.videoDetails = value as VideoDetails;
				break;
			case "skipSeconds":
				if (SKIP_SECONDS.includes(Number(value))) this.plugin.settings.skipSeconds = Number(value);
				break;
			case "aiNotesLanguage":
				this.plugin.settings.aiNotesLanguage = String(value);
				break;
			case "aiNotesPictures":
				this.plugin.settings.aiNotesPictures = Boolean(value);
				break;
			case "showWhatsNew":
				this.plugin.settings.showWhatsNew = Boolean(value);
				break;
			default:
				return;
		}
		await this.plugin.saveSettings();
	}

	/** Obsidian before 1.13.0 asks for the settings this way. */
	display(): void {
		this.draw();
	}

	private draw(): void {
		const { containerEl } = this;
		containerEl.empty();

		if (Platform.isDesktopApp) {
			new Setting(containerEl).setName(t("AI Notes")).setHeading();
			this.showAccount(new Setting(containerEl).setName(t("HoverNotes account")));
			new Setting(containerEl).setName(t("Language of the notes")).addDropdown((dropdown) =>
				dropdown
					.addOptions(this.noteLanguages())
					.setValue(this.plugin.settings.aiNotesLanguage)
					.onChange((value) => this.setControlValue("aiNotesLanguage", value)),
			);
			new Setting(containerEl)
				.setName(t("Pictures in the notes"))
				.setDesc(t("Add important pictures, such as a diagram or a formula."))
				.addToggle((toggle) =>
					toggle.setValue(this.plugin.settings.aiNotesPictures).onChange((value) => this.setControlValue("aiNotesPictures", value)),
				);
		}

		new Setting(containerEl)
			.setName(t("How video notes look"))
			.setHeading();

		new Setting(containerEl)
			.setName(t("Play button on screenshots"))
			.setDesc(
				t("Click a screenshot to watch that moment."),
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enhanceScreenshots)
					.onChange(async (value) => {
						this.plugin.settings.enhanceScreenshots = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName(t("Screenshot captions"))
			.setDesc(
				t("Show the description under each screenshot."),
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showScreenshotCaptions)
					.onChange(async (value) => {
						this.plugin.settings.showScreenshotCaptions = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName(t("Timestamp buttons"))
			.setDesc(
				t("Show timestamps such as 04:12 as small buttons."),
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enhanceTimestamps)
					.onChange(async (value) => {
						this.plugin.settings.enhanceTimestamps = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName(t("Video bar"))
			.setDesc(
				t("Show the video and a Watch button at the top of its note."),
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showVideoHeader)
					.onChange(async (value) => {
						this.plugin.settings.showVideoHeader = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName(t("Adding to your note"))
			.setHeading();

		new Setting(containerEl)
			.setName(t("Add video details"))
			.setDesc(t("Put the video's title, link and date at the top of the note, so it opens with its video next time."))
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(this.detailChoices())
					.setValue(this.plugin.settings.videoDetails)
					.onChange((value) => this.setControlValue("videoDetails", value)),
			);

		new Setting(containerEl)
			.setName(t("Start timestamps earlier"))
			.setDesc(t("You often press the button a few seconds after the good part began."))
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(this.secondsOptions(TIMESTAMP_LEADS))
					.setValue(String(this.plugin.settings.timestampLead))
					.onChange((value) => this.setControlValue("timestampLead", value)),
			);

		new Setting(containerEl)
			.setName(t("Pause when you add something"))
			.setDesc(t("The video waits while you write."))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.pauseOnAdd).onChange((value) => this.setControlValue("pauseOnAdd", value)),
			);

		const patternDesc = t("Keep [{time}]({link}). You can put words and {title} around it.");
		const pattern = new Setting(containerEl).setName(t("How timestamps are written")).setDesc(patternDesc);
		pattern.addText((text) =>
			text
				.setPlaceholder(DEFAULT_SETTINGS.timestampPattern)
				.setValue(this.plugin.settings.timestampPattern)
				.onChange((value) => {
					pattern.setDesc(this.checkPattern(value) ?? patternDesc);
					void this.setControlValue("timestampPattern", value);
				}),
		);

		if (Platform.isDesktopApp) {
			new Setting(containerEl)
				.setName(t("Save screenshots as"))
				.setDesc(t("Small text is sharper in a PNG, and the file is bigger."))
				.addDropdown((dropdown) =>
					dropdown
						.addOptions(PICTURE_FORMATS)
						.setValue(this.plugin.settings.pictureFormat)
						.onChange((value) => this.setControlValue("pictureFormat", value)),
				);
		}

		new Setting(containerEl)
			.setName(t("Playback"))
			.setHeading();

		new Setting(containerEl)
			.setName(t("When clicking a timestamp"))
			.setDesc(
				t("On phones and tablets, YouTube, Vimeo and the videos in your vault can play in the note."),
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption("side-player", t("Watch beside the note"))
					.addOption("browser", t("Always open in browser"))
					.setValue(this.plugin.settings.playbackMode)
					.onChange(async (value) => {
						this.plugin.settings.playbackMode = value as PlaybackMode;
						await this.plugin.saveSettings();
					}),
			);

		if (Platform.isDesktopApp) {
			new Setting(containerEl)
				.setName(t("Where the video opens"))
				.setDesc(t("In a narrow window, left and right become above."))
				.addDropdown((dropdown) =>
					dropdown
						.addOptions(this.videoPlaces())
						.setValue(this.plugin.settings.videoPlace)
						.onChange((value) => this.setControlValue("videoPlace", value)),
				);
		}
		if (Platform.isDesktopApp) {
			new Setting(containerEl)
				.setName(t("Video buttons"))
				.setDesc(t("Where the buttons are that add to your note. Play and skip are always under the video."))
				.addDropdown((dropdown) =>
					dropdown
						.addOptions(this.buttonPlaces())
						.setValue(this.plugin.settings.buttonsPlace)
						.onChange((value) => this.setControlValue("buttonsPlace", value)),
				);
		}
		new Setting(containerEl).setName(t("Skip back and forward by")).addDropdown((dropdown) =>
			dropdown
				.addOptions(this.secondsOptions(SKIP_SECONDS))
				.setValue(String(this.plugin.settings.skipSeconds))
				.onChange((value) => this.setControlValue("skipSeconds", value)),
		);
		if (Platform.isDesktopApp) this.showNews(new Setting(containerEl).setName(t("What's new")));

		new Setting(containerEl)
			.setName(t("HoverNotes for your browser"))
			.setHeading();
		this.showBookmark(new Setting(containerEl).setName(t("Open videos from your browser")));

		new Setting(containerEl)
			.setName(t("Study notes taken for you"))
			.setDesc(
				t("HoverNotes watches your video with you and saves study notes and screenshots to this vault, from YouTube, Udemy, Coursera, Canvas and your own videos."),
			)
			.addButton((btn) =>
				btn
					.setButtonText(t("Get Chrome extension"))
					.setCta()
					.onClick(() => openInBrowser(CHROME_URL)),
			)
			.addButton((btn) =>
				btn.setButtonText(t("Visit hovernotes.io")).onClick(() => openInBrowser(siteUrl("settings"))),
			);
	}
}
