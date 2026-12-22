# HoverNotes Video Notes (Obsidian plugin) — agent context

Obsidian plugin (`id: "hovernotes"`, `isDesktopOnly: false`) that turns Markdown video study notes into an interactive review workspace inside Obsidian.

## Architecture & scope

There is **no localhost HTTP server, no exposed API, and no browser-to-Obsidian pairing** in this plugin. The HoverNotes browser extension already writes directly to local folders / Obsidian vaults via the File System Access API.

> Note: An earlier local HTTP bridge prototype (`v0.3.0`) is preserved on the `archive/bridge-v0.3.0` branch for reference. Do not reintroduce `node:http` or localhost listeners here.

**AI Notes is the one feature with a server** (hovernotes.io, never the AI backend directly). The plugin is open source, so nothing in it can be a limit: the web app checks who is asking and how many minutes are left, starts the job, counts the minutes, then hands over the notes. The server side is `docs/OBSIDIAN-AI-NOTES.md` in `hover-notes-web-app`. Everything else must keep working without an account and without sending anything.

### Source layout

- `src/main.ts` — Plugin entry point (`HoverNotesPlugin`), view registration, post-processor, CodeMirror Live Preview extension, and commands (`open-source-video`, `jump-to-timestamp`, `open-side-player`).
- `src/i18n.ts` and `src/locales/*.json` — `t("English text")` in the language Obsidian is set to. The English text is the key, so a new text goes in all 13 files (the build fails if one is missing) and a changed English text changes the key everywhere. Never hardcode visible text. Text written into notes (tags, the `transcript` property) stays the same in every language.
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
- `src/captions.ts` — Pure caption parsing (YouTube json3, VTT, SRT, ASS) and joining short cues into sentence lines (`readableLines`).
- `src/transcript-panel.ts` — The transcript under the video: search, follow, jump, quote, language, save.
- `src/ai-notes.ts` — AI Notes: the button, sign-in dialog, the queue of pieces (one at a time, in order, with retries) and putting notes into the note without touching the cursor or undo.
- `src/listener.ts` — Decides what a piece is: 45 seconds, a pause, a jump, another lesson, an ad. Also picks the pictures.
- `src/sound-recorder.ts` — Records what a `<video>` plays. Its text also runs inside a site's page, so it can't use anything from outside itself.
- `src/account.ts` — Sign-in through the browser (PKCE, `obsidian://hovernotes-connect`) and requests to hovernotes.io.
- `src/ai-markdown.ts` — Pure clean-up of the AI's Markdown: no code blocks that run, no web images, pictures and timestamps in place.
- `src/crop-overlay.ts` — Drag over the picture to keep part of it.
- `src/library-view.ts` — The video library (`hovernotes-library`).
- `src/player-view.ts` — Mobile player: side-pane iframe for YouTube and Vimeo. Mobile has no webview.
- `scripts/e2e.mjs` — `npm run e2e`: drives a real Obsidian with a throwaway vault and profile against live sites, plus local video files it makes with ffmpeg. Run it before a release. The parts (`core`, `study`, `sites`, `local`, `lessons`, `languages`, `ai`, `ai-trouble`) can run alone: `node scripts/e2e.mjs study`.
- `docs/1.5-failures.md`, `docs/2.0-failures.md` — How the 1.5.0 features and AI Notes could fail, written before the code.
- `src/timestamp-modal.ts` — `FuzzySuggestModal` for `Jump to timestamp`.
- `src/settings.ts` — `PluginSettingTab` (`HoverNotesSettingTab`).
- `styles.css` — All styles scoped with `.hn-*` using Obsidian CSS variables (`--background-*`, `--text-*`, `--interactive-accent`, etc.).

## Obsidian Community Plugins rules to preserve

- **Plugin ID stays `hovernotes`** — never rename `id` in `manifest.json`.
- **Mobile compatible** — keep `isDesktopOnly: false` in `manifest.json` and `platform: "browser"` in `esbuild.config.mjs`. Zero `node:*` imports.
- **No `innerHTML` / `outerHTML` / `insertAdjacentHTML`** — always build DOM with Obsidian helpers (`createEl`, `createDiv`, `createSpan`, `setIcon`, `empty`).
- **No unprompted network requests** — videos load only after an explicit user click, including after a restart (the pane offers **Resume**).
- **Run Obsidian's lint rules before a release** (`eslint-plugin-obsidianmd`, recommended config): the directory reviews against them.
- **Plain words** in every text: what the person gets, no "frontmatter", "pane" or "render". Use Obsidian's own word for vault in each language (보관함, 保管庫, 仓库, Vault, bóveda, coffre).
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
- **YouTube knows a video's length before it has a picture**, accepts a jump, then goes back to the `start` in its link. Until `readyState` reaches 2, load the embed again instead of seeking.
- **An ad is a different, shorter video in the lesson's place.** Don't save progress from it, and wait for the real one before jumping. TED also hides its video behind a poster and styles its ad player by id, so the fill rules need id-level weight.
- **Obsidian saves a pane's state only when the layout changes**, so Resume reads the progress we record (`hovernotes-progress`).
- **`saveLocalStorage(key, false)` deletes the key**, so a saved "no" reads back as "never chosen". Store words.
- **Obsidian takes a closing pane off the page before `onClose`.** Clean-up that checks `isConnected` never runs; a leaked `keydown` listener once swallowed Enter in every note.
- **Course sites change lesson without loading a new page.** `followPage` moves the pane's target, so links, progress and captions belong to the lesson on screen.
- **Captions are untrusted text.** Put them in a note through `escapeMarkdown`.
- **`replaceSelection` replaces what the learner selected.** `insertIntoNote` collapses the selection first.
- **No regex lookbehind**: iPhones before iOS 16.4 can't load a plugin that contains one.
- **Code inside a `run()` template string needs its backslashes doubled**, or the page gets a broken regex and every caption lookup fails silently.
- **Web clippers put `source` on every article they save.** Use `isVideoNote` before showing a video header.
- **Write everything ourselves.** Media Extended is closed source since version 4, and the directory doesn't allow code taken from another plugin without permission.
- **A hidden Obsidian window shows the webview as black** in captures (macOS pauses drawing). Launch with `--disable-backgrounding-occluded-windows` when recording.
- **A muted video, or one at volume 0, records nothing.** Any other volume records at full strength, however low. So AI Notes asks for the sound instead of failing.
- **Stopping one `captureStream` track silences every other capture of that video.** All pieces share one capture, and only the recorders change.
- **After a new `src`, an old capture says it is "live" but stays silent.** Let go on `emptied` and capture again.
- **Between an ad and the lesson the length is 0 for a moment.** Wait for the next length before deciding what the piece was.
- **AI text is untrusted, like captions.** It goes through `cleanNotes`: Obsidian runs some code blocks, and a web image tells its site who opened the note.
- **`{{image:N}}` counts from 0**, and can come right after a nested list item.
- **The row of buttons measures itself** (`fitTools`). Fixed widths can't work with 14 languages, times and clips.
- **An answer with status 200 can be a web page** (a deployment that is still building). Check that it is JSON.
- **A note you come back to resumes where it stopped.** A test that needs a video's beginning needs its own note.
