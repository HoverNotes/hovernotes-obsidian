import { App, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_PORT } from "./constants";
import type HoverNotesBridgePlugin from "./main";

export interface PairedClient {
  token: string;
  clientName: string;
  pairedAt: string;
}

export interface BridgeSettings {
  enabled: boolean;
  port: number;
  pairedClients: PairedClient[];
}

export const DEFAULT_SETTINGS: BridgeSettings = {
  enabled: true,
  port: DEFAULT_PORT,
  pairedClients: [],
};

export class BridgeSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: HoverNotesBridgePlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Enable bridge")
      .setDesc(
        `Listens on 127.0.0.1 only — nothing outside this computer can reach it. ` +
          `Status: ${this.plugin.server?.running ? "running" : "stopped"}.`
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enabled).onChange(async (value) => {
          this.plugin.settings.enabled = value;
          await this.plugin.saveSettings();
          this.plugin.restartServer();
          this.display();
        })
      );

    new Setting(containerEl)
      .setName("Port")
      .setDesc(`Local port to listen on (default ${DEFAULT_PORT}).`)
      .addText((text) =>
        text
          .setValue(String(this.plugin.settings.port))
          .onChange(async (value) => {
            const port = Number(value);
            if (!Number.isInteger(port) || port < 1024 || port > 65535) return;
            this.plugin.settings.port = port;
            await this.plugin.saveSettings();
            this.plugin.restartServer();
          })
      );

    new Setting(containerEl).setName("Paired browsers").setHeading();

    if (this.plugin.settings.pairedClients.length === 0) {
      containerEl.createEl("p", {
        text: "No browsers are paired yet. Click “Connect” in the HoverNotes extension to pair one.",
        cls: "setting-item-description",
      });
    }

    for (const client of [...this.plugin.settings.pairedClients]) {
      new Setting(containerEl)
        .setName(client.clientName)
        .setDesc(`Paired ${new Date(client.pairedAt).toLocaleString()}`)
        .addButton((button) =>
          button
            .setButtonText("Revoke")
            .setWarning()
            .onClick(async () => {
              this.plugin.settings.pairedClients =
                this.plugin.settings.pairedClients.filter(
                  (c) => c.token !== client.token
                );
              await this.plugin.saveSettings();
              this.display();
            })
        );
    }
  }
}
