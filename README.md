# HoverNotes Bridge

An Obsidian plugin that lets the [HoverNotes](https://hovernotes.io) browser extension save video notes and screenshots **directly into your vault** through a local, paired connection — no cloud, no file pickers, works in any Chromium browser (including Brave) and, eventually, Firefox.

## How it works

The plugin runs a tiny HTTP server bound to `127.0.0.1` (your machine only — nothing on the network can reach it). The HoverNotes extension connects to it with a per-browser token that **you approve inside Obsidian**:

1. Click **Connect to Obsidian** in the HoverNotes extension.
2. Obsidian shows an *Allow / Deny* dialog naming the browser that's asking.
3. Click **Allow** — done. No API keys to copy, no certificates to trust.

Paired browsers are listed (and revocable) in **Settings → HoverNotes Bridge**.

## Routes (v0.1)

| Route | Auth | Purpose |
|---|---|---|
| `GET /status` | – | Detection ping (service, version, vault name, token validity) |
| `POST /pair` | – | One-click pairing (opens the Allow/Deny dialog) |
| `PUT /notes/<path>` | Bearer | Write a markdown note; parent folders auto-created |
| `GET /notes/<path>` | Bearer | Read a note |
| `PUT /attachments/<path>` | Bearer | Write a binary file (screenshots) |
| `POST /open` | Bearer | Open a note in Obsidian |

Default port: `27130` (configurable). Paths are vault-relative; absolute paths and `..` traversal are rejected.

## Development

```bash
npm install
npm run build   # type-check + bundle to main.js
npm run dev     # watch mode
```

To test locally, copy/symlink `manifest.json` and `main.js` into `<vault>/.obsidian/plugins/hovernotes-bridge/` and enable the plugin.

Smoke test with curl:

```bash
curl http://127.0.0.1:27130/status
TOKEN=$(curl -s -X POST http://127.0.0.1:27130/pair \
  -H 'Content-Type: application/json' \
  -d '{"clientName":"curl smoke test"}' | jq -r .token)   # click Allow in Obsidian
curl -X PUT "http://127.0.0.1:27130/notes/HoverNotes/smoke-test.md" \
  -H "Authorization: Bearer $TOKEN" -d '# It works'
```

## Credits & license

MIT. Portions derived from [obsidian-local-rest-api](https://github.com/coddingtonbear/obsidian-local-rest-api) by Adam Coddington (MIT) — the server composition, auth-middleware shape, and vault write patterns started from that excellent codebase. See [LICENSE](./LICENSE).
