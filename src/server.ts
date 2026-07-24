import express from "express";
import cors from "cors";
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

/**
 * Localhost-only HTTP server exposing the bridge routes.
 *
 * Server composition (express + permissive cors) and the Bearer-auth
 * middleware shape are derived from obsidian-local-rest-api (MIT, Adam
 * Coddington), stripped down to the HoverNotes route surface.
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
    this.server = http.createServer(this.buildApp());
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

  private requestToken(req: express.Request): string | null {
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

  private authenticate(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) {
    if (this.tokenIsValid(this.requestToken(req))) return next();
    res.status(401).json({
      error: "Unauthorized. Pair the HoverNotes extension with this vault first.",
    });
  }

  /** Wrap an async handler so thrown errors become clean JSON responses. */
  private handle(
    handler: (req: express.Request, res: express.Response) => Promise<void>
  ): express.RequestHandler {
    return (req, res) => {
      handler.call(this, req, res).catch((error: unknown) => {
        if (error instanceof InvalidPathError) {
          res.status(400).json({ error: error.message });
        } else if (error instanceof FileNotFoundError) {
          res.status(404).json({ error: error.message });
        } else if (error instanceof PairingBusyError) {
          res.status(409).json({ error: error.message });
        } else {
          const message = error instanceof Error ? error.message : String(error);
          res.status(500).json({ error: message });
        }
      });
    };
  }

  private buildApp(): express.Express {
    const app = express();
    app.use(cors({ methods: ["GET", "PUT", "POST"] }));

    app.get("/status", (req, res) => {
      res.json({
        service: SERVICE_NAME,
        version: this.plugin.manifest.version,
        vault: this.plugin.app.vault.getName(),
        authenticated: this.tokenIsValid(this.requestToken(req)),
      });
    });

    app.post(
      "/pair",
      express.json({ limit: "16kb" }),
      this.handle(async (req, res) => {
        const clientName = String(
          (req.body as { clientName?: unknown })?.clientName ?? ""
        ).trim();
        if (!clientName || clientName.length > 120) {
          res.status(400).json({ error: "A clientName (≤120 chars) is required." });
          return;
        }
        const token = await this.plugin.pairing.requestPairing(clientName);
        if (token === null) {
          res.status(403).json({ error: "Pairing was denied." });
          return;
        }
        res.json({ token });
      })
    );

    const authed = express.Router();
    authed.use(this.authenticate.bind(this));

    authed.put(
      "/notes/*",
      express.text({ type: "*/*", limit: "10mb" }),
      this.handle(async (req, res) => {
        const filePath = this.ops.sanitizePath(req.params[0]);
        await this.ops.writeText(filePath, String(req.body ?? ""));
        res.json({ ok: true, path: filePath });
      })
    );

    authed.get(
      "/notes/*",
      this.handle(async (req, res) => {
        const filePath = this.ops.sanitizePath(req.params[0]);
        const content = await this.ops.readText(filePath);
        res.type("text/markdown").send(content);
      })
    );

    authed.put(
      "/attachments/*",
      express.raw({ type: "*/*", limit: "100mb" }),
      this.handle(async (req, res) => {
        const filePath = this.ops.sanitizePath(req.params[0]);
        const body = req.body as Buffer;
        if (!Buffer.isBuffer(body) || body.length === 0) {
          res.status(400).json({ error: "A non-empty binary body is required." });
          return;
        }
        const copy = new Uint8Array(body.byteLength);
        copy.set(body);
        await this.ops.writeBinary(filePath, copy.buffer);
        res.json({ ok: true, path: filePath, bytes: body.length });
      })
    );

    authed.post(
      "/open",
      express.json({ limit: "16kb" }),
      this.handle(async (req, res) => {
        const rawPath = (req.body as { path?: unknown })?.path;
        if (typeof rawPath !== "string") {
          res.status(400).json({ error: "A path is required." });
          return;
        }
        const filePath = this.ops.sanitizePath(rawPath);
        await this.ops.openNote(filePath);
        res.json({ ok: true, path: filePath });
      })
    );

    app.use(authed);
    app.use((req, res) => {
      res.status(404).json({ error: `No such route: ${req.method} ${req.path}` });
    });

    return app;
  }
}
