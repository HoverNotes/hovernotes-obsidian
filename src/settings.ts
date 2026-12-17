import {
	PluginSettingTab,
	Setting,
	type App,
	type SettingDefinitionItem,
} from "obsidian";
import type HoverNotesPlugin from "./main";
import { DEFAULT_SETTINGS, type HoverNotesSettings, type PlaybackMode } from "./types";

type SettingKey = keyof HoverNotesSettings;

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

		const footer = containerEl.createDiv({ cls: "hn-settings-footer" });
		footer.createSpan({
			text: "Works with any Markdown video note. Capturing live study notes and screenshots? Try the ",
		});
		footer.createEl("a", {
			text: "HoverNotes browser extension",
			href: "https://hovernotes.io",
			attr: { target: "_blank", rel: "noopener noreferrer" },
		});
		footer.createSpan({ text: "." });
	}
}
