# HoverNotes Video Notes

Watch a video on the left and write your note on the right, without leaving Obsidian. Read along with the transcript, add timestamps, clips and screenshots as you go, and click any of them later to return to that moment. Or press **AI Notes** and have study notes written into your note while you watch.

It works with any Markdown note that has video links in it, whether you wrote it by hand or took it with [HoverNotes](https://hovernotes.io/obsidian-video-notes?utm_source=obsidian-plugin&utm_medium=readme), the AI note taker that watches your video with you and takes study notes for you.

![Following the transcript, typing and taking a screenshot beside a video](./assets/demo.gif)

## Features

- **Video beside your note.** The video opens in a large pane on the left, with your note on the right. In a narrow window it goes on top.
- **AI Notes.** Study notes written into your note as you watch, with timestamps and the pictures that matter, in any of 24 languages. You can keep typing in the same note. It works on YouTube, on most sites that play inside Obsidian, and with your own files. It needs a free HoverNotes account, which has 20 AI minutes. After that it needs a [paid plan](https://hovernotes.io/pricing?utm_source=obsidian-plugin&utm_medium=readme) (desktop).
- **Transcript under the video.** Read along, search it, and click a line to jump there. Select some words, or point at a line, to add them to your note as a quote with its timestamp. It works on YouTube (automatic captions too), Vimeo, TED and other sites that have captions, and with SRT, VTT and ASS files beside your own videos. You can save a transcript in your vault (desktop).
- **Clips.** Press **Clip** where a part starts and again where it ends. `[02:15–04:30](https://...)` plays only that part, and stays an ordinary link without the plugin. On mobile, YouTube clips stop at their end and Vimeo clips play on.
- **Your own video and audio files.** On desktop, play a file from your vault or anywhere on your computer. Right-click one in your vault and choose **Take notes on this video**, or run **New video note** and choose a file. MP4, WebM, MP3 and M4A files work.
- **More than YouTube.** On desktop, YouTube, Vimeo, TED, Khan Academy and many other sites play inside Obsidian. Copy-protected videos can't, so Udemy opens in your browser at the right moment, and other videos that won't play offer to do the same.
- **Screenshots and timestamps while you watch.** One click, or your own hotkey, adds them to your note. Screenshots are saved at the video's full size, in your attachment folder. Crop one to keep only the diagram or the formula.
- **See where you are.** The timeline marks every moment in your note, and the note highlights the one you're watching.
- **Control the video while you type.** Play, pause and skip are commands you can put on hotkeys.
- **Clickable timestamps.** Links such as `[04:12](https://...)` become small play buttons in Reading view and Live Preview.
- **Screenshot cards.** In Reading view, a screenshot followed by a timestamp shows a play button on the image.
- **Pick up where you stopped.** Notes with a video get a header with a **Resume** button. On mobile it continues from the last timestamp in your note.
- **Video library.** Every video you have notes on, with a picture and, on desktop, how far you got. Open it from the ribbon.
- **Your language.** The plugin follows Obsidian's language: English, German, Spanish, French, Italian, Portuguese, Russian, Vietnamese, Hindi, Bengali, Japanese, Korean, and simplified and traditional Chinese.
- **Mobile.** Timestamps and cards work on mobile too, and YouTube and Vimeo play in a side pane.

## Take notes in your browser with HoverNotes

This plugin works on its own with any Markdown video note. When you want to capture notes **while watching in your browser** — including automatic timestamped screenshots, AI study notes that watch your video with you, and support for Udemy, Coursera, Canvas, Bilibili and your own video files — pair it with the **HoverNotes browser extension**, which saves plain Markdown files and screenshots straight into your vault folder:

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

Set hotkeys for these in **Settings → Hotkeys**, or right-click a button under the video. Hover over a button to see its shortcut.

- **New video note**: start a note from a link or a video file and open the video beside it.
- **Open video for current note**: watch the video in the note's `source` property.
- **Insert timestamp from video player**: add the current moment to your note.
- **Insert screenshot from video**: add the current frame and its timestamp (desktop).
- **Insert part of the picture from video**: drag over the part you want (desktop).
- **Start or end a clip** (desktop).
- **Add what was just said**: quote the transcript line you just heard (desktop).
- **Show or hide the transcript** (desktop).
- **Start or stop AI Notes** (desktop).
- **Play or pause video**, **Go back 10 seconds**, **Go forward 10 seconds** (desktop).
- **Jump to timestamp in current note**: search every moment in the note.
- **Search video transcript**: search what was said.
- **Open video library**: see every video you have notes on.
- **Continue in HoverNotes (browser)**: reopen the video in your browser at your latest timestamp.
- **Open video player**: show the player.

## Settings

- **Play button on screenshots** and **Screenshot captions**: how screenshots look in Reading view.
- **Timestamp buttons**: show timestamp links as play buttons.
- **Video bar**: show the video and its Resume button at the top of the note.
- **When clicking a timestamp**: watch beside the note (default), or always open your browser.
- **HoverNotes account**: sign in or out, and see how many AI minutes are left (desktop).
- **Language of the notes** and **Pictures in the notes**: how AI Notes writes (desktop).

## Screenshots

![Study notes from AI Notes appearing under a sentence typed by hand, beside the video](./assets/screenshots/03-ai-notes.png)

![A lecture playing beside a note, with timestamps and a screenshot](./assets/screenshots/01-video-beside-note.png)

![The transcript under a lecture, with a clip and a quote in the note](./assets/screenshots/02-transcript-and-clip.png)

## Privacy & network use

- Your own files are played from your disk. Nothing is copied or uploaded, unless you turn on AI Notes for one (see below). A video or subtitle file outside your vault is read only after you choose it, or when it sits beside a video you chose.
- Captions come from the site playing the video, when you watch it.
- How far you got in each video is kept in Obsidian on that computer, not in your vault.
- No analytics. Everything except AI Notes works without an account, and sends nothing to HoverNotes.
- **AI Notes** is a HoverNotes service, off until you sign in and press its button. While it's on, and only then, it sends these to HoverNotes about every 45 seconds: the sound of the video you're watching, up to 8 small pictures of it (none if you turn pictures off), the video's title and web address, and the text of the note you're writing in, so the AI doesn't repeat it. Press the button again to stop. The [privacy policy](https://hovernotes.io/privacy) says how it is handled.
- Your HoverNotes sign-in is kept in Obsidian on that computer, not in your vault. Signing out removes it.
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

## What's new

Every version is in the [changelog](./CHANGELOG.md).

## License

[AGPL-3.0](./LICENSE), copyright © 2026 HoverNotes (Jenga Code Labs). You can use, read and change the code. If you share a version of it, share its source under the same licence. Versions up to 2.0.0 were released under the MIT licence.
