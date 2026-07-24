import { App, Modal } from "obsidian";
import { randomBytes } from "crypto";
import { PAIRING_TIMEOUT_MS } from "./constants";
import type HoverNotesBridgePlugin from "./main";

export class PairingBusyError extends Error {}

class PairRequestModal extends Modal {
  private decided = false;

  constructor(
    app: App,
    private clientName: string,
    private onDecision: (approved: boolean) => void
  ) {
    super(app);
  }

  onOpen() {
    this.titleEl.setText("HoverNotes connection request");
    this.contentEl.createEl("p", {
      text: `"${this.clientName}" is asking for permission to save notes and screenshots into this vault.`,
    });
    this.contentEl.createEl("p", {
      text: "Only allow this if you just clicked “Connect” in the HoverNotes browser extension.",
      cls: "setting-item-description",
    });

    const buttonRow = this.contentEl.createDiv({ cls: "modal-button-container" });
    const allow = buttonRow.createEl("button", { text: "Allow", cls: "mod-cta" });
    allow.addEventListener("click", () => this.decide(true));
    const deny = buttonRow.createEl("button", { text: "Deny" });
    deny.addEventListener("click", () => this.decide(false));
  }

  onClose() {
    // Closing without choosing (Esc, timeout, click-away) counts as a denial.
    this.decide(false);
  }

  private decide(approved: boolean) {
    if (this.decided) return;
    this.decided = true;
    this.onDecision(approved);
    this.close();
  }
}

export class PairingManager {
  private pending = false;

  constructor(private plugin: HoverNotesBridgePlugin) {}

  /**
   * Show the Allow/Deny modal and, on approval, mint and persist a token for
   * the client. Returns null when denied or timed out. Only one pairing
   * request may be in flight at a time so a page can't spam modals.
   */
  async requestPairing(clientName: string): Promise<string | null> {
    if (this.pending) {
      throw new PairingBusyError("A pairing request is already in progress.");
    }
    this.pending = true;

    let approved: boolean;
    try {
      approved = await new Promise<boolean>((resolve) => {
        const modal = new PairRequestModal(this.plugin.app, clientName, (result) => {
          clearTimeout(timeout);
          resolve(result);
        });
        const timeout = setTimeout(() => modal.close(), PAIRING_TIMEOUT_MS);
        modal.open();
      });
    } finally {
      this.pending = false;
    }

    if (!approved) return null;

    const token = randomBytes(32).toString("hex");
    this.plugin.settings.pairedClients.push({
      token,
      clientName,
      pairedAt: new Date().toISOString(),
    });
    await this.plugin.saveSettings();
    return token;
  }
}
