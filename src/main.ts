import { Plugin } from "obsidian";
import { BridgeServer } from "./server";
import { PairingManager } from "./pairing";
import {
  BridgeSettings,
  BridgeSettingTab,
  DEFAULT_SETTINGS,
} from "./settings";

export default class HoverNotesBridgePlugin extends Plugin {
  settings: BridgeSettings;
  server: BridgeServer | null = null;
  pairing: PairingManager;

  async onload() {
    await this.loadSettings();
    this.pairing = new PairingManager(this);
    this.server = new BridgeServer(this);
    if (this.settings.enabled) {
      this.server.start();
    }
    this.addSettingTab(new BridgeSettingTab(this.app, this));
  }

  onunload() {
    this.server?.stop();
  }

  restartServer() {
    this.server?.stop();
    if (this.settings.enabled) {
      this.server?.start();
    }
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}
