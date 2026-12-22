import {
	Platform,
	PluginSettingTab,
	Setting,
	type App,
	type SettingDefinitionItem,
} from "obsidian";
import type HoverNotesPlugin from "./main";
import { DEFAULT_SETTINGS, type HoverNotesSettings, type PlaybackMode } from "./types";
import { NOTE_LANGUAGES, noteLanguage } from "./ai-notes";
import { t } from "./i18n";

type SettingKey = keyof HoverNotesSettings;

const HOVERNOTES_SETTINGS_URL =
	"https://hovernotes.io/obsidian-video-notes?utm_source=obsidian-plugin&utm_medium=settings";
const HOVERNOTES_CHROME_URL =
	"https://chromewebstore.google.com/detail/obsidian-ai-video-notes-s/fhdmbhgpabjkadpaafomaabbdckofphm";

export class HoverNotesSettingTab extends PluginSettingTab {
	private readonly plugin: HoverNotesPlugin;

	constructor(app: App, plugin: HoverNotesPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/** The account changed while the settings may be open. */
	refresh(): void {
		if (!this.containerEl.isShown()) return;
		if (typeof this.update === "function") this.update();
		else this.display();
	}

	private showAccount(setting: Setting): void {
		const { account } = this.plugin.aiNotes;
		if (account.email === null) {
			setting.setDesc(t("Study notes written into your note as you watch. New accounts get 20 free minutes."));
			setting.addButton((btn) =>
				btn
					.setButtonText(t("Sign in"))
					.setCta()
					.onClick(() => void account.startSignIn()),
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

	private noteLanguages(): Record<string, string> {
		return {
			"": t("Same as Obsidian ({language})", { language: noteLanguage("").label }),
			...Object.fromEntries(Object.entries(NOTE_LANGUAGES).map(([code, { label }]) => [code, label])),
		};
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
						desc: t("Add the ones that matter, such as a diagram or a formula."),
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
				heading: t("Playback"),
				items: [
					{
						name: t("When clicking a timestamp"),
						desc: t("On phones and tablets, only YouTube and Vimeo can play beside the note."),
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
				],
			},
			{
				type: "group",
				heading: t("HoverNotes for your browser"),
				items: [
					{
						name: t("Study notes taken for you"),
						desc: t("HoverNotes watches your video with you and saves study notes and screenshots to this vault, from YouTube, Udemy, Coursera, Canvas and your own videos."),
						render: (setting) => {
							setting
								.addButton((btn) =>
									btn
										.setButtonText(t("Get Chrome extension"))
										.setCta()
										.onClick(() => {
											window.open(
												HOVERNOTES_CHROME_URL,
												"_blank",
												"noopener,noreferrer",
											);
										}),
								)
								.addButton((btn) =>
									btn.setButtonText(t("Visit hovernotes.io")).onClick(() => {
										window.open(
											HOVERNOTES_SETTINGS_URL,
											"_blank",
											"noopener,noreferrer",
										);
									}),
								);
						},
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as SettingKey];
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
			case "aiNotesLanguage":
				this.plugin.settings.aiNotesLanguage = String(value);
				break;
			case "aiNotesPictures":
				this.plugin.settings.aiNotesPictures = Boolean(value);
				break;
			default:
				return;
		}
		await this.plugin.saveSettings();
	}

	/** Fallback imperative renderer for Obsidian versions prior to 1.13.0. */
	display(): void {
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
				.setDesc(t("Add the ones that matter, such as a diagram or a formula."))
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
			.setName(t("Playback"))
			.setHeading();

		new Setting(containerEl)
			.setName(t("When clicking a timestamp"))
			.setDesc(
				t("On phones and tablets, only YouTube and Vimeo can play beside the note."),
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

		new Setting(containerEl)
			.setName(t("HoverNotes for your browser"))
			.setHeading();

		new Setting(containerEl)
			.setName(t("Study notes taken for you"))
			.setDesc(
				t("HoverNotes watches your video with you and saves study notes and screenshots to this vault, from YouTube, Udemy, Coursera, Canvas and your own videos."),
			)
			.addButton((btn) =>
				btn
					.setButtonText(t("Get Chrome extension"))
					.setCta()
					.onClick(() => {
						window.open(HOVERNOTES_CHROME_URL, "_blank", "noopener,noreferrer");
					}),
			)
			.addButton((btn) =>
				btn.setButtonText(t("Visit hovernotes.io")).onClick(() => {
					window.open(HOVERNOTES_SETTINGS_URL, "_blank", "noopener,noreferrer");
				}),
			);
	}
}
