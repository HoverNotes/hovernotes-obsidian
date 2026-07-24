import * as http from "http";
import { createHash, timingSafeEqual } from "crypto";
import { Notice } from "obsidian";
import { BINDING_HOST, SERVICE_NAME } from "./constants";
import {
  BridgeVaultOperations,
  FileNotFoundError,
  InvalidPathError,
} from "./vault";
import { PairingBusyError } from "./pairing";
import type HoverNotesBridgePlugin from "./main";

const JSON_LIMIT = 16 * 1024;
const NOTE_LIMIT = 10 * 1024 * 1024;
const ATTACHMENT_LIMIT = 100 * 1024 * 1024;

class RequestTooLargeError extends Error {}
class BadRequestError extends Error {}

/**
 * Localhost-only HTTP server exposing the bridge routes.
 *
 * Deliberately built on node:http with no web framework — the route surface is
 * small, and bundling express into an Obsidian plugin drags in iconv-lite,
 * which esbuild cannot bundle correctly.
 *
 * The Bearer-auth approach and vault write patterns are derived from
 * obsidian-local-rest-api (MIT, Adam Coddington).
 */
export class BridgeServer {
  private server: http.Server | null = null;
  private ops: BridgeVaultOperations;

  constructor(private plugin: HoverNotesBridgePlugin) {
    this.ops = new BridgeVaultOperations(plugin.app);
  }

  get running(): boolean {
    return this.server !== null;
  }

  start() {
    if (this.server) return;
    this.server = http.createServer((req, res) => {
      this.route(req, res).catch((error: unknown) => this.fail(req, res, error));
    });
    this.server.on("error", (error: NodeJS.ErrnoException) => {
      const detail =
        error.code === "EADDRINUSE"
          ? `port ${this.plugin.settings.port} is already in use`
          : error.message;
      new Notice(`HoverNotes Bridge could not start: ${detail}`);
      this.server = null;
    });
    this.server.listen(this.plugin.settings.port, BINDING_HOST);
  }

  stop() {
    this.server?.close();
    this.server = null;
  }

  private send(res: http.ServerResponse, status: number, body: unknown) {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(payload),
    });
    res.end(payload);
  }

  private fail(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    error: unknown
  ) {
    // A rejected upload leaves the request body half-read; abandon the rest
    // once the error response has flushed so the client gets the status code
    // instead of a connection reset.
    if (!req.readableEnded) {
      res.on("finish", () => req.destroy());
    }

    if (error instanceof InvalidPathError || error instanceof BadRequestError) {
      this.send(res, 400, { error: error.message });
    } else if (error instanceof FileNotFoundError) {
      this.send(res, 404, { error: error.message });
    } else if (error instanceof PairingBusyError) {
      this.send(res, 409, { error: error.message });
    } else if (error instanceof RequestTooLargeError) {
      this.send(res, 413, { error: error.message });
    } else {
      const message = error instanceof Error ? error.message : String(error);
      this.send(res, 500, { error: message });
    }
  }

  private readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > limit) {
          req.pause();
          reject(new RequestTooLargeError(`Body exceeds ${limit} bytes.`));
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }

  private async readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    const raw = (await this.readBody(req, JSON_LIMIT)).toString("utf8");
    if (!raw.trim()) return {};
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") {
        throw new BadRequestError("Body must be a JSON object.");
      }
      return parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof BadRequestError) throw error;
      throw new BadRequestError("Body is not valid JSON.");
    }
  }

  private requestToken(req: http.IncomingMessage): string | null {
    const header = req.headers.authorization ?? "";
    return header.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  }

  private tokenIsValid(token: string | null): boolean {
    if (!token) return false;
    const candidate = createHash("sha256").update(token).digest();
    return this.plugin.settings.pairedClients.some((client) =>
      timingSafeEqual(candidate, createHash("sha256").update(client.token).digest())
    );
  }

  private async route(req: http.IncomingMessage, res: http.ServerResponse) {
    // Permissive CORS: the API is bound to loopback and gated by a paired
    // Bearer token, so the browser origin isn't the security boundary.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");

    const method = req.method ?? "GET";
    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;

    if (method === "GET" && pathname === "/status") {
      this.send(res, 200, {
        service: SERVICE_NAME,
        version: this.plugin.manifest.version,
        vault: this.plugin.app.vault.getName(),
        authenticated: this.tokenIsValid(this.requestToken(req)),
      });
      return;
    }

    if (method === "POST" && pathname === "/pair") {
      const body = await this.readJson(req);
      const clientName = String(body.clientName ?? "").trim();
      if (!clientName || clientName.length > 120) {
        throw new BadRequestError("A clientName (1–120 chars) is required.");
      }
      const token = await this.plugin.pairing.requestPairing(clientName);
      if (token === null) {
        this.send(res, 403, { error: "Pairing was denied." });
        return;
      }
      this.send(res, 200, { token });
      return;
    }

    // Everything below requires a paired token.
    if (!this.tokenIsValid(this.requestToken(req))) {
      this.send(res, 401, {
        error: "Unauthorized. Pair the HoverNotes extension with this vault first.",
      });
      return;
    }

    const notePath = this.subPath(pathname, "/notes/");
    if (notePath !== null) {
      const filePath = this.ops.sanitizePath(notePath);
      if (method === "PUT") {
        const body = await this.readBody(req, NOTE_LIMIT);
        await this.ops.writeText(filePath, body.toString("utf8"));
        this.send(res, 200, { ok: true, path: filePath });
        return;
      }
      if (method === "GET") {
        const content = await this.ops.readText(filePath);
        const payload = Buffer.from(content, "utf8");
        res.writeHead(200, {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Length": payload.length,
        });
        res.end(payload);
        return;
      }
    }

    const attachmentPath = this.subPath(pathname, "/attachments/");
    if (attachmentPath !== null && method === "PUT") {
      const filePath = this.ops.sanitizePath(attachmentPath);
      const body = await this.readBody(req, ATTACHMENT_LIMIT);
      if (body.length === 0) {
        throw new BadRequestError("A non-empty binary body is required.");
      }
      const copy = new Uint8Array(body.byteLength);
      copy.set(body);
      await this.ops.writeBinary(filePath, copy.buffer);
      this.send(res, 200, { ok: true, path: filePath, bytes: body.length });
      return;
    }

    if (method === "POST" && pathname === "/open") {
      const body = await this.readJson(req);
      if (typeof body.path !== "string") {
        throw new BadRequestError("A path is required.");
      }
      const filePath = this.ops.sanitizePath(body.path);
      await this.ops.openNote(filePath);
      this.send(res, 200, { ok: true, path: filePath });
      return;
    }

    this.send(res, 404, { error: `No such route: ${method} ${pathname}` });
  }

  /** Returns the remainder after `prefix`, or null when the path doesn't match. */
  private subPath(pathname: string, prefix: string): string | null {
    if (!pathname.startsWith(prefix)) return null;
    const rest = pathname.slice(prefix.length);
    return rest.length > 0 ? rest : null;
  }
}
