# HoverNotes Video Notes (Obsidian plugin) — agent context

Pure client-side Obsidian plugin (`id: "hovernotes"`, `isDesktopOnly: false`) that turns Markdown video study notes into an interactive review workspace inside Obsidian.

## Architecture & scope

There is **no localhost HTTP server, no exposed API, and no browser-to-Obsidian pairing** in this plugin. The HoverNotes browser extension already writes directly to local folders / Obsidian vaults via the File System Access API.

> Note: An earlier local HTTP bridge prototype (`v0.3.0`) is preserved on the `archive/bridge-v0.3.0` branch for reference. Do not reintroduce `node:http` or localhost listeners here.

### Source layout

- `src/main.ts` — Plugin entry point (`HoverNotesPlugin`), view registration, post-processor, CodeMirror Live Preview extension, and commands (`open-source-video`, `jump-to-timestamp`, `open-side-player`).
- `src/types.ts` — Settings schema (`HoverNotesSettings`), `DEFAULT_SETTINGS`, `VideoTarget`, `NoteTimestampEntry`.
- `src/video-url.ts` — Pure URL/timestamp utilities: `parseTimestampToSeconds`, `formatSeconds`, `extractSecondsFromUrl`, `detectPlatform`, `buildEmbedUrl` (`youtube-nocookie.com` / `player.vimeo.com`), `isMeaningfulAlt`, `extractTimestampsFromMarkdown`.
- `src/video-url.test.ts` — Unit tests (`node --experimental-strip-types --test`).
- `src/post-processor.ts` — Reading View `MarkdownPostProcessor`:
  - Video source header bar (`.hn-video-header`) from frontmatter `source`/`title`/`author`
  - Screenshot + timestamp overlay cards (`.hn-shot-card` / `.hn-shot-play`)
  - Styled inline timestamp pills (`.hn-timestamp`)
- `src/live-preview.ts` — CodeMirror 6 `ViewPlugin` decorating `[MM:SS](https://...)` links in Live Preview when the cursor is not inside the link range.
- `src/player-view.ts` — Side-pane `ItemView` (`hovernotes-video-player`) for privacy-enhanced YouTube/Vimeo playback + browser fallback.
- `src/timestamp-modal.ts` — `FuzzySuggestModal` for `Jump to timestamp`.
- `src/settings.ts` — `PluginSettingTab` (`HoverNotesSettingTab`).
- `styles.css` — All styles scoped with `.hn-*` using Obsidian CSS variables (`--background-*`, `--text-*`, `--interactive-accent`, etc.).

## Obsidian Community Plugins rules to preserve

- **Plugin ID stays `hovernotes`** — never rename `id` in `manifest.json`.
- **Mobile compatible** — keep `isDesktopOnly: false` in `manifest.json` and `platform: "browser"` in `esbuild.config.mjs`. Zero `node:*` imports.
- **No `innerHTML` / `outerHTML` / `insertAdjacentHTML`** — always build DOM with Obsidian helpers (`createEl`, `createDiv`, `createSpan`, `setIcon`, `empty`).
- **No unprompted network requests** — embeds load only after an explicit user click.
- **Sentence case** in settings headings/labels and commands; use `new Setting(el).setHeading()` for section headers.
- **`manifest.json` description** must not contain the word "Obsidian".

## Dev loop

```bash
npm install
npm test        # unit tests
npm run build   # tsc -noEmit + esbuild → main.js
npm run dev     # watch

# Install into a local test vault, then toggle plugin off/on in Obsidian:
mkdir -p "<your-vault>/.obsidian/plugins/hovernotes"
cp main.js manifest.json styles.css "<your-vault>/.obsidian/plugins/hovernotes/"
```
