import { App, TFile, normalizePath } from "obsidian";

export class InvalidPathError extends Error {}
export class FileNotFoundError extends Error {}

/**
 * Vault read/write operations for the bridge.
 *
 * The best-effort createFolder + adapter.write/writeBinary pattern is derived
 * from obsidian-local-rest-api's vaultOperations (MIT, Adam Coddington).
 */
export class BridgeVaultOperations {
  constructor(private app: App) {}

  /**
   * Normalize a client-supplied vault path and refuse anything that could
   * escape the vault (absolute paths, drive letters, `..` traversal).
   */
  sanitizePath(raw: string): string {
    const decoded = decodeURIComponent(raw).replace(/\\/g, "/");
    if (
      decoded.startsWith("/") ||
      /^[a-zA-Z]:/.test(decoded) ||
      decoded.split("/").includes("..")
    ) {
      throw new InvalidPathError(`Path is not vault-relative: ${raw}`);
    }
    const normalized = normalizePath(decoded);
    if (!normalized || normalized === "/" || normalized === ".") {
      throw new InvalidPathError(`Empty path: ${raw}`);
    }
    return normalized;
  }

  private async ensureParentFolder(filePath: string): Promise<void> {
    const lastSlash = filePath.lastIndexOf("/");
    if (lastSlash <= 0) return;
    try {
      await this.app.vault.createFolder(filePath.slice(0, lastSlash));
    } catch {
      // folder already exists
    }
  }

  async writeText(filePath: string, content: string): Promise<void> {
    await this.ensureParentFolder(filePath);
    await this.app.vault.adapter.write(filePath, content);
  }

  async writeBinary(filePath: string, content: ArrayBuffer): Promise<void> {
    await this.ensureParentFolder(filePath);
    await this.app.vault.adapter.writeBinary(filePath, content);
  }

  async readText(filePath: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof TFile)) {
      throw new FileNotFoundError(`File not found: ${filePath}`);
    }
    return this.app.vault.read(file);
  }

  async openNote(filePath: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!(file instanceof TFile)) {
      throw new FileNotFoundError(`File not found: ${filePath}`);
    }
    await this.app.workspace.getLeaf(false).openFile(file);
  }
}
