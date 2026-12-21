# HoverNotes Video Notes

Watch a video on the left and write your note on the right, without leaving Obsidian. Add timestamps and screenshots as you go, and click any of them later to return to that moment.

It works with any Markdown note that has video links in it, whether you wrote it by hand or took it with [HoverNotes](https://hovernotes.io/obsidian-video-notes?utm_source=obsidian-plugin&utm_medium=readme), the AI note taker that watches your video with you and takes study notes for you.

![Clicking timestamps, typing and taking a screenshot beside a video](./assets/demo.gif)

## Features

- **Video beside your note.** The video opens in a large pane on the left, with your note on the right. In a narrow window it goes on top.
- **Your own video files.** On desktop, play a video from your vault or anywhere on your computer. Right-click a video in your vault and choose **Take notes on this video**, or run **New video note** and choose a file. MP4 and WebM files work.
- **More than YouTube.** On desktop, YouTube, Vimeo, TED, Khan Academy and many other sites play inside Obsidian. Copy-protected videos can't, so Udemy opens in your browser at the right moment, and other videos that won't play offer to do the same.
- **Screenshots and timestamps while you watch.** One click, or your own hotkey, adds them to your note. Screenshots are saved at the video's full size, in your attachment folder.
- **See where you are.** The timeline marks every moment in your note, and the note highlights the one you're watching.
- **Control the video while you type.** Play, pause and skip are commands you can put on hotkeys.
- **Clickable timestamps.** Links such as `[04:12](https://...)` become small play buttons in Reading view and Live Preview.
- **Screenshot cards.** In Reading view, a screenshot followed by a timestamp shows a play button on the image.
- **Pick up where you stopped.** Notes with a `source` video get a header with a **Resume** button.
- **Transcript search.** If your note has a HoverNotes transcript, search what was said and jump to that second.
- **Mobile.** Timestamps and cards work on mobile too, and YouTube and Vimeo play in a side pane.

## Capture notes automatically with HoverNotes

This plugin works standalone with any Markdown video note. When you want to capture notes **while watching in your browser** — including automatic timestamped screenshots, AI study notes that watch your video with you, and support for Udemy, Coursera, Canvas, Bilibili and your own video files — pair it with the **HoverNotes browser extension**, which saves plain Markdown files and screenshots straight into your vault folder:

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

For a video file, `source` can be a link to a video in your vault, a file name, or a full path:

```markdown
source: "[[Lectures/Lecture 1.mp4]]"

Key takeaway at [04:12](Lectures/Lecture%201.mp4#t=252)
```

If the video isn't in your vault, the plugin asks once where it is and remembers it on that computer. Notes HoverNotes took from a video file work the same way.

## Commands

Set hotkeys for these in **Settings → Hotkeys**.

- **New video note**: start a note from a link or a video file and open the video beside it.
- **Open video for current note**: watch the video in the note's `source` property.
- **Insert timestamp from video player**: add the current moment to your note.
- **Insert screenshot from video**: add the current frame and its timestamp (desktop).
- **Play or pause video**, **Go back 10 seconds**, **Go forward 10 seconds** (desktop).
- **Jump to timestamp in current note**: search every moment in the note.
- **Search video transcript**: search the note's HoverNotes transcript.
- **Continue in HoverNotes (browser)**: reopen the video in your browser at your latest timestamp.
- **Open video player pane**: show the player.

## Settings

- **Screenshot playback cards** and **Screenshot captions**: how screenshots look in Reading view.
- **Timestamp playback badges**: show timestamp links as play buttons.
- **Video source header**: show the header with the Resume button.
- **When clicking a timestamp**: watch beside the note (default), or always open your browser.

## Screenshot

![A lecture playing beside a note, with timestamps and a screenshot](./assets/screenshots/01-video-beside-note.png)

## Privacy & network use

- Your own video files are played from your disk. Nothing is copied or uploaded.
- No accounts, no analytics, and nothing is sent to HoverNotes.
- Nothing loads until you click to watch. After a restart, your last video waits for you to press **Resume**.
- YouTube and Vimeo load their own players (`www.youtube-nocookie.com`, `player.vimeo.com`). For other sites, the plugin opens the page in your note's link, as a browser would. Those sites receive your visit and may set cookies.
- If you sign in to a site in the player, Obsidian keeps that sign-in on your computer, separate from your browser.
- To never load a video in Obsidian, set **When clicking a timestamp** to **Always open in browser**.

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
npm run e2e     # check the player in a real Obsidian, in a throwaway vault (macOS)
npm run dev     # watch mode
```

To test locally in a vault, copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/hovernotes/` inside your vault folder, then toggle the plugin off and on in Obsidian.

## License

MIT. See [LICENSE](./LICENSE).
