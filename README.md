# HoverNotes Video Notes

Turn Markdown video study notes into an interactive review workspace inside Obsidian.

HoverNotes Video Notes enhances any Markdown note that contains video links, timestamps, and screenshots — whether taken with [HoverNotes](https://hovernotes.io) (the AI note taker that watches your video with you and takes study notes for you) or written by hand.

![HoverNotes Video Notes reading view, screenshot playback card, and side-pane YouTube player](./assets/screenshots/01-side-player-light.png)

## Features

- **Screenshot cards with play overlay** — Video screenshots paired with a timestamp link (`![caption](shot.png)` followed by `[01:04](https://...)`) render as clean cards with a clickable `▶ 01:04` badge right over the image.
- **Clickable inline timestamps** — Timestamp links (`[04:12](https://...)`, `[01:12:05](https://...)`) render as compact, theme-aware playback chips in both **Reading View** and **Live Preview**.
- **Video source header** — Notes with a `source` video URL in YAML frontmatter display a compact header bar with platform indicator, creator, and one-click playback.
- **Built-in side-pane player** — Click any timestamp or screenshot to open and seek YouTube or Vimeo videos directly beside your notes using privacy-enhanced embeds (`youtube-nocookie.com` / `player.vimeo.com`). Platforms that cannot be embedded (such as Udemy, Coursera, or local files) open directly in your browser at the exact timestamp.
- **Jump to timestamp command** — Run `HoverNotes: Jump to timestamp` from the Command Palette to search and jump straight to any timestamp in the active note.
- **Desktop & mobile, zero server** — Runs completely client-side inside Obsidian. No local HTTP server, no background daemon, no API keys, and no telemetry.

## Supported note format

Works automatically with standard HoverNotes exports and any Markdown note following these conventions:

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

## Settings

Configure behavior in **Settings → HoverNotes Video Notes**:

- **Screenshot playback cards** — Render video screenshots followed by a timestamp as clean cards with an overlaid `▶ MM:SS` play button.
- **Screenshot captions** — Show descriptive alt text beneath screenshot cards (generic placeholders and filenames are hidden automatically).
- **Timestamp playback badges** — Style video timestamp links such as `[04:12](url)` as compact clickable playback badges in Reading View and Live Preview.
- **Video source header** — Show a compact video header bar at the top of Reading View notes that include a `source` URL in frontmatter.
- **When clicking a timestamp** — Open YouTube and Vimeo timestamps in the side-pane player (default) or always open them in your browser.

## Commands

- **Open video for current note** — Open the current note's frontmatter `source` video.
- **Jump to timestamp in current note** — Search all timestamps in the active note and jump directly to one.
- **Open video player pane** — Open or reveal the side-pane video player.

![Jump to timestamp picker in dark mode](./assets/screenshots/02-dark-mode-jump-picker.png)

![Plugin settings and live preview timestamp badges](./assets/screenshots/03-settings-and-live-preview.png)

## Privacy & network use

- No accounts, no analytics, and no external API calls.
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
