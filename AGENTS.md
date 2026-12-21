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
- `src/watch-view.ts` — Desktop player (`hovernotes-watch`): a main-area split with the video left and the note right, timeline with the note's moments, screenshot and timestamp buttons.
- `src/webview-video.ts` — Drives the `<video>` inside an Electron `<webview>`. YouTube and Vimeo load their embed (YouTube needs an HTTP referrer, or it fails with error 153); other sites load the page and the video is made to fill the pane; a YouTube/Vimeo iframe inside a page (Khan Academy) is loaded directly.
- `src/local-video.ts` — Plays a video file from disk in Obsidian's own `<video>`, behind the same `VideoPlayer` interface, and opens the file dialog. `locateLocalVideo` in `main.ts` finds the file: in the vault, where this computer last had it (`saveLocalStorage`, per note and by name), or by its full path.
- `src/player-view.ts` — Mobile player: side-pane iframe for YouTube and Vimeo. Mobile has no webview.
- `scripts/e2e.mjs` — `npm run e2e`: drives a real Obsidian with a throwaway vault and profile against live sites, plus local video files it makes with ffmpeg. Run it before a release.
- `src/timestamp-modal.ts` — `FuzzySuggestModal` for `Jump to timestamp`.
- `src/settings.ts` — `PluginSettingTab` (`HoverNotesSettingTab`).
- `styles.css` — All styles scoped with `.hn-*` using Obsidian CSS variables (`--background-*`, `--text-*`, `--interactive-accent`, etc.).

## Obsidian Community Plugins rules to preserve

- **Plugin ID stays `hovernotes`** — never rename `id` in `manifest.json`.
- **Mobile compatible** — keep `isDesktopOnly: false` in `manifest.json` and `platform: "browser"` in `esbuild.config.mjs`. Zero `node:*` imports.
- **No `innerHTML` / `outerHTML` / `insertAdjacentHTML`** — always build DOM with Obsidian helpers (`createEl`, `createDiv`, `createSpan`, `setIcon`, `empty`).
- **No unprompted network requests** — videos load only after an explicit user click, including after a restart (the pane offers **Resume**).
- **Run Obsidian's lint rules before a release** (`eslint-plugin-obsidianmd`, recommended config): the directory reviews against them.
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

## Learned the hard way

- **Obsidian has no Widevine**, so copy-protected video can't play. Udemy goes to the browser (`canPlayHere`), and anything that downloads but never decodes shows a message.
- **Live Preview decorations need `Prec.highest`.** Otherwise timestamps vanish when the plugin is enabled while a note is open (every new install before 1.3.0).
- **Commands used while watching must be `checkCallback`, not `editorCallback`**: clicking the video moves focus out of the note.
- **HoverNotes writes local timestamps as `[04:12](local://My Lecture.mp4)`**, spaces included and with no time in the link. Markdown doesn't treat that as a link, so the post-processor turns it back into one. The seconds come from the label.
- **Obsidian adds `image-embed` after post-processors run**, so recognise a `![[shot.jpg]]` by its `src`, not that class.
- **A `<video>` keeps playing sound after it leaves the page.** Close it (`LocalVideo.close`) before replacing it.
- **A hidden Obsidian window shows the webview as black** in captures (macOS pauses drawing). Launch with `--disable-backgrounding-occluded-windows` when recording.
