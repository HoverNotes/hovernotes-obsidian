import {
	PluginSettingTab,
	Setting,
	type App,
	type SettingDefinitionItem,
} from "obsidian";
import type HoverNotesPlugin from "./main";
import { DEFAULT_SETTINGS, type HoverNotesSettings, type PlaybackMode } from "./types";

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

	getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		return [
			{
				type: "group",
				heading: "Video notes display",
				items: [
					{
						name: "Screenshot playback cards",
						desc: "Render video screenshots followed by a timestamp as clean cards with an overlaid play button.",
						control: {
							type: "toggle",
							key: "enhanceScreenshots",
							defaultValue: DEFAULT_SETTINGS.enhanceScreenshots,
						},
					},
					{
						name: "Screenshot captions",
						desc: "Show descriptive alt text beneath screenshot cards (generic placeholders and filenames are hidden automatically).",
						control: {
							type: "toggle",
							key: "showScreenshotCaptions",
							defaultValue: DEFAULT_SETTINGS.showScreenshotCaptions,
						},
					},
					{
						name: "Timestamp playback badges",
						desc: "Style video timestamp links such as [04:12](url) as compact clickable playback badges.",
						control: {
							type: "toggle",
							key: "enhanceTimestamps",
							defaultValue: DEFAULT_SETTINGS.enhanceTimestamps,
						},
					},
					{
						name: "Video source header",
						desc: "Show a compact video header bar at the top of notes that include a source URL in frontmatter.",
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
				heading: "Playback",
				items: [
					{
						name: "When clicking a timestamp",
						desc: "Open YouTube and Vimeo timestamps in a side pane beside your note, or always open them in your browser. Other platforms always open in your browser.",
						control: {
							type: "dropdown",
							key: "playbackMode",
							defaultValue: DEFAULT_SETTINGS.playbackMode,
							options: {
								"side-player": "Open in side player (YouTube & Vimeo)",
								browser: "Always open in browser",
							},
						},
					},
				],
			},
			{
				type: "group",
				heading: "Companion browser extension",
				items: [
					{
						name: "Capture video study notes automatically",
						desc: "HoverNotes watches your video with you and saves timestamped study notes and screenshots straight into your vault from YouTube, Udemy, Coursera, Canvas, and local videos.",
						render: (setting) => {
							setting
								.addButton((btn) =>
									btn
										.setButtonText("Get Chrome extension")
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
									btn.setButtonText("Visit hovernotes.io").onClick(() => {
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
			default:
				return;
		}
		await this.plugin.saveSettings();
	}

	/** Fallback imperative renderer for Obsidian versions prior to 1.13.0. */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Video notes display")
			.setHeading();

		new Setting(containerEl)
			.setName("Screenshot playback cards")
			.setDesc(
				"Render video screenshots followed by a timestamp as clean cards with an overlaid play button.",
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
			.setName("Screenshot captions")
			.setDesc(
				"Show descriptive alt text beneath screenshot cards (generic placeholders and filenames are hidden automatically).",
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
			.setName("Timestamp playback badges")
			.setDesc(
				"Style video timestamp links such as [04:12](url) as compact clickable playback badges.",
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
			.setName("Video source header")
			.setDesc(
				"Show a compact video header bar at the top of notes that include a source URL in frontmatter.",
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
			.setName("Playback")
			.setHeading();

		new Setting(containerEl)
			.setName("When clicking a timestamp")
			.setDesc(
				"Open YouTube and Vimeo timestamps in a side pane beside your note, or always open them in your browser. Other platforms always open in your browser.",
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption("side-player", "Open in side player (YouTube & Vimeo)")
					.addOption("browser", "Always open in browser")
					.setValue(this.plugin.settings.playbackMode)
					.onChange(async (value) => {
						this.plugin.settings.playbackMode = value as PlaybackMode;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Companion browser extension")
			.setHeading();

		new Setting(containerEl)
			.setName("Capture video study notes automatically")
			.setDesc(
				"HoverNotes watches your video with you and saves timestamped study notes and screenshots straight into your vault from YouTube, Udemy, Coursera, Canvas, and local videos.",
			)
			.addButton((btn) =>
				btn
					.setButtonText("Get Chrome extension")
					.setCta()
					.onClick(() => {
						window.open(HOVERNOTES_CHROME_URL, "_blank", "noopener,noreferrer");
					}),
			)
			.addButton((btn) =>
				btn.setButtonText("Visit hovernotes.io").onClick(() => {
					window.open(HOVERNOTES_SETTINGS_URL, "_blank", "noopener,noreferrer");
				}),
			);
	}
}
