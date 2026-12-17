# HoverNotes Video Notes

Turn Markdown video study notes into an interactive review workspace inside Obsidian.

HoverNotes Video Notes enhances any Markdown note containing video links, timestamps, and screenshots — whether taken with [HoverNotes](https://hovernotes.io/obsidian-video-notes?utm_source=obsidian-plugin&utm_medium=readme) (the AI note taker that watches your video with you and takes study notes for you) or written by hand.

![HoverNotes Video Notes interactive demo](./assets/demo.gif)

## Features

- **Screenshot cards with play overlay** — Video screenshots paired with a timestamp link (`![caption](shot.png)` followed by `[01:04](https://...)`) render as clean cards with a clickable `▶ 01:04` badge right over the image.
- **Clickable inline timestamps** — Timestamp links (`[04:12](https://...)`, `[01:12:05](https://...)`) render as compact, theme-aware playback chips in both **Reading View** and **Live Preview**.
- **Video source header with resume pill** — Notes with a `source` video URL in YAML frontmatter display a compact header bar with platform indicator, creator, one-click playback from your latest timestamp (`Resume 34:10`), and a **Continue** handoff button to reopen the video and exact note directly in the HoverNotes browser extension.
- **Instant local transcript search** — When a note links to a local HoverNotes transcript sidecar (`hover-notes-transcripts/`), click **Transcript** in the video header or run **Search video transcript** to fuzzy-search every spoken sentence offline and jump straight to that exact second in the video.
- **Built-in side-pane player** — Click any timestamp or screenshot to open and seek YouTube or Vimeo videos directly beside your notes using privacy-enhanced embeds (`youtube-nocookie.com` / `player.vimeo.com`). Platforms that cannot be embedded (such as Udemy, Coursera, or Canvas) open directly in your browser at the exact timestamp.
- **New video note & live timestamp capture** — Run **New video note from URL** to start a video study note with YAML frontmatter and open the side player, then run **Insert timestamp from video player** (bind it to a hotkey!) to drop `[MM:SS](url)` right at your cursor at the current playback second.
- **Jump to timestamp command** — Run **Jump to timestamp in current note** from the Command Palette to fuzzy-search every moment in the active note.
- **Desktop & mobile, zero server** — Runs completely client-side inside Obsidian. No local HTTP server, no background daemon, no API keys, and no telemetry.

## Capture notes automatically with HoverNotes

This plugin works standalone with any Markdown video note. When you want to capture notes **while watching in your browser** — including automatic timestamped screenshots, AI study notes that watch your video with you, and support for Udemy, Coursera, Canvas, Bilibili, and local videos — pair it with the **HoverNotes browser extension**, which saves plain Markdown files and screenshots straight into your vault folder:

- **Website:** [hovernotes.io/obsidian-video-notes](https://hovernotes.io/obsidian-video-notes?utm_source=obsidian-plugin&utm_medium=readme)
- **Chrome / Brave / Arc:** [Install from Chrome Web Store](https://chromewebstore.google.com/detail/obsidian-ai-video-notes-s/fhdmbhgpabjkadpaafomaabbdckofphm)
- **Microsoft Edge:** [Install from Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/hovernotes-ai-video-not/ohmkaidmhppmhmgbpdmhjcdojgfejkhg)

## Supported note format

Works automatically with HoverNotes exports and any Markdown note following standard frontmatter and timestamp conventions:

```markdown
---
title: Lecture 1 — Distributed Systems
source: https://www.youtube.com/watch?v=dQw4w9WgXcQ
author: MIT OpenCourseWare
---

![Consensus diagram](screenshots/consensus.png)
[00:04:12](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=252s)

Key takeaway at [04:12](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=252s) — Raft separates leader election from log replication.
```

## Commands

- **New video note from URL** — Create a new study note with frontmatter from any video URL and open the side player.
- **Insert timestamp from video player** — Insert a clickable `[MM:SS](url)` timestamp link at the current playback time in the side-pane player (great on a custom hotkey).
- **Open video for current note** — Open the current note's frontmatter `source` video.
- **Continue in HoverNotes (browser)** — Reopen the current note's video in your browser at your latest timestamp and auto-resume Video Mode on the exact note when the HoverNotes browser extension is installed.
- **Search video transcript** — Fuzzy-search spoken sentences from the active note's local transcript sidecar and jump directly to that second in the video.
- **Jump to timestamp in current note** — Fuzzy-search all timestamps in the active note and jump directly to one.
- **Open video player pane** — Open or reveal the side-pane video player.

## Settings

Configure behavior in **Settings → HoverNotes Video Notes**:

- **Screenshot playback cards** — Render video screenshots followed by a timestamp as clean cards with an overlaid `▶ MM:SS` play button.
- **Screenshot captions** — Show descriptive alt text beneath screenshot cards (generic placeholders and filenames are hidden automatically).
- **Timestamp playback badges** — Style video timestamp links such as `[04:12](url)` as compact clickable playback badges in Reading View and Live Preview.
- **Video source header** — Show a compact video header bar at the top of Reading View notes that include a `source` URL in frontmatter.
- **When clicking a timestamp** — Open YouTube and Vimeo timestamps in the side-pane player (default) or always open them in your browser.

## Screenshots

![Reading view, screenshot playback card, and side-pane YouTube player](./assets/screenshots/01-side-player-light.png)

![Jump to timestamp picker in dark mode](./assets/screenshots/02-dark-mode-jump-picker.png)

![Plugin settings and live preview timestamp badges](./assets/screenshots/03-settings-and-live-preview.png)

## Privacy & network use

- No accounts, no analytics, and no external API calls inside the plugin.
- When **When clicking a timestamp** is set to **Open in side player (YouTube & Vimeo)** and you click a YouTube or Vimeo timestamp, the player loads an embed from `https://www.youtube-nocookie.com` or `https://player.vimeo.com`. No network requests are made until you click to play.
- If you prefer never to load embedded players, switch **When clicking a timestamp** to **Always open in browser**.

## Installation

### From Community Plugins
Open **Settings → Community plugins → Browse**, search for **HoverNotes Video Notes**, and select **Install** and **Enable**.

### Manual installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub Release.
2. Copy them into the `.obsidian/plugins/hovernotes/` folder inside your vault.
3. Reload Obsidian and enable **HoverNotes Video Notes** in **Settings → Community plugins**.

## Development

```bash
npm install
npm test        # run unit tests
npm run build   # type-check + bundle to main.js
npm run dev     # watch mode
```

To test locally in a vault, copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/hovernotes/` inside your vault folder, then toggle the plugin off and on in Obsidian.

## License

MIT. See [LICENSE](./LICENSE).
