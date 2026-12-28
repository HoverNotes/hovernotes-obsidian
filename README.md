# HoverNotes Video Notes

Watch a video beside your note, without leaving Obsidian. Read along with the transcript, add timestamps, clips and screenshots as you go, and click any of them later to return to that moment. Or press **AI Notes** and have study notes written into your note while you watch.

It works with any Markdown note that has video links in it, whether you wrote it by hand or took it with [HoverNotes](https://hovernotes.io/obsidian-video-notes?utm_source=obsidian-plugin&utm_medium=readme), the AI note taker that watches your video with you and takes study notes for you.

![Following the transcript, typing and taking a screenshot beside a video](./assets/demo.gif)

## Features

- **Video beside your note.** The video opens in a large pane on the left, with your note on the right. In a narrow window it goes on top. You can have it on the right, above the note or in its own window instead.
- **AI Notes.** Study notes written into your note as you watch, with timestamps and the pictures that matter, in any of 24 languages. You can keep typing in the same note. It works on YouTube, on most sites that play inside Obsidian, and with your own files. It needs a free HoverNotes account, which has 20 AI minutes. After that it needs a [paid plan](https://hovernotes.io/pricing?utm_source=obsidian-plugin&utm_medium=readme) (desktop).
- **Transcript under the video.** Read along, search it, and click a line to jump there. Select some words, or point at a line, to add them to your note as a quote with its timestamp. It works on YouTube (automatic captions too), Vimeo, TED and other sites that have captions, and with SRT, VTT and ASS files beside your own videos. You can save a transcript in your vault (desktop).
- **Chapters.** A YouTube video's chapters show on the timeline and as headings in the transcript (desktop).
- **Clips.** Press **Clip** where a part starts and again where it ends. `[02:15–04:30](https://...)` plays only that part, and stays an ordinary link without the plugin. Press **Repeat the clip** to hear it again and again (desktop). On phones and tablets, a clip plays and stops at its end.
- **Your own video and audio files.** On desktop, play a file from your vault or anywhere on your computer. Right-click one in your vault and choose **Take notes on this video**, or run **New video note** and choose a file. MP4, WebM, MP3 and M4A files work.
- **More than YouTube.** On desktop, YouTube, Vimeo, Bilibili, Google Drive, TED, Khan Academy and many other sites play inside Obsidian. **New video note** has a list, under **All sites**. Copy-protected videos can't, so Udemy opens in your browser at the right moment, and other videos that won't play offer to do the same.
- **Screenshots and timestamps while you watch.** One click, or your own hotkey, adds them to your note. Screenshots are saved at the video's full size, in the attachment folder you chose in Obsidian, or in `hover-notes-images` if you haven't chosen one. Crop one to keep only the diagram or the formula.
- **Take a moment anywhere.** Copy a timestamp, or on desktop a screenshot, for a chat, a canvas or another app.
- **Timestamps your way.** Write them as a list item, in bold or with the video's title.
- **See where you are.** The timeline marks every moment in your note, and the note highlights the one you're watching.
- **Control the video while you type.** Play, pause, skip, speed and, on desktop, moving one frame at a time are commands you can put on hotkeys.
- **Keep up with the lecture.** Timestamps can start a few seconds earlier, for when you press the button late, and the video can pause when you add something. Both are off until you turn them on.
- **Clickable timestamps.** Links such as `[04:12](https://...)` become small play buttons in Reading view and Live Preview.
- **Your old notes work as they are.** Notes from many other video plugins open with their video and their timestamps, and the plugin doesn't rewrite them. See [Supported note format](#supported-note-format).
- **Open videos from your browser.** A [bookmark button](https://hovernotes.io/obsidian-plugin/open-from-browser?utm_source=obsidian-plugin&utm_medium=readme) opens the video you're watching in Obsidian, at the same moment.
- **New notes name themselves.** Paste a link in **New video note** and you see the video's picture and title right away, on YouTube, Vimeo, Bilibili, TED and many other sites. The title fills in, and you can change it.
- **Screenshot cards.** In Reading view, a screenshot followed by a timestamp shows a play button on the image.
- **Pick up where you stopped.** Notes with a video get a header with a **Resume** button.
- **Video library.** Every video you have notes on, with a picture and how far you got. Open it from the ribbon.
- **Your language.** The plugin follows Obsidian's language: English, German, Spanish, French, Italian, Portuguese, Russian, Vietnamese, Hindi, Bengali, Japanese, Korean, and simplified and traditional Chinese.
- **Phones and tablets.** The video plays at the top of your note, so you can write while you watch. While you type on a phone it stays large, and its buttons are above the keyboard. YouTube, Vimeo and the videos in your vault work. AI Notes, the transcript, screenshots and making clips need a computer.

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

The video can also be in a property called `media`, `video`, `audio` or `media_link`, as text, a link or a list. If a note has several, the plugin uses the first one that is a video, starting with `source`. When `source` may only be an article, a video in another property is used instead.

Timestamps can be written in any of these ways, for a moment or for a part such as `04:12–05:30`:

```markdown
[04:12](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=252s)
[[Lecture 1.mp4#t=252|04:12]]
[[Lecture 1.mp4#t=252]]
[04:12]()
```

The last one, with nothing between the brackets, goes to the note's own video.

Code blocks from the Timestamp Notes plugin work too. A `timestamp-url` block holds a video link, and a `timestamp` block a time in it. When that plugin is on, it shows them itself.

## Open a video from another app

`obsidian://hovernotes-open?url=…&t=…&title=…` opens a web video here. `url` is its link. `t` is where to start, in seconds or as `4m12s`, and you can leave out `t` and `title`. If you have a note about that video, the note opens and the video plays. Otherwise **New video note** opens with the link and title filled in, and nothing is loaded or saved until you press **Create video note**. Encode the values, as in any link.

If the video isn't in your vault, the plugin asks once where it is and remembers it on that computer. Notes HoverNotes took from a video file work the same way.

## Commands

Set hotkeys for these in **Settings → Hotkeys**, or right-click a video button. Hover over a button to see its shortcut.

- **New video note**: start a note from a link or a video file and open the video beside it. It's also on the New tab page and in the menu of a folder.
- **Open this video's note, or start one**: for the video you're watching (desktop).
- **Open video for current note**: watch the video in the note's properties. The video button at the top of a note does the same.
- **Insert timestamp from video player**: add the current moment to your note.
- **Insert screenshot from video**: add the current frame and its timestamp (desktop).
- **Insert part of the picture from video**: drag over the part you want (desktop).
- **Copy timestamp**, **Copy screenshot**: put the current moment on the clipboard (desktop).
- **Start or end a clip** (desktop).
- **Add what was just said**: quote the transcript line you just heard (desktop).
- **Show or hide the transcript** (desktop).
- **Start or stop AI Notes** (desktop).
- **Play or pause video**, **Go back**, **Go forward** (desktop).
- **Speed up**, **Slow down**, **Normal speed** (desktop).
- **Next frame**, **Previous frame**: pause and move one picture at a time (desktop).
- **Add video details to this note**: put the open video's title, link and date at the top of a note that has none (desktop).
- **Repeat the clip**: play the open clip again and again until you turn it off (desktop).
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
- **Where the video opens**: left of the note (default), right of it, above it, or in its own window (desktop).
- **Video buttons**: in your note (default), under the video, or both (desktop).
- **Skip back and forward by**: 3 to 30 seconds, for the buttons and the commands (desktop).
- **Add video details**: when you add something, put the video's title, link and date at the top of new notes (default), of every note, or of none.
- **Start timestamps earlier**: 3, 5 or 10 seconds before the moment you press the button.
- **Pause when you add something**: the video waits while you write.
- **How timestamps are written**: put words, Markdown or the video's `{title}` around `[{time}]({link})`.
- **Save screenshots as**: JPEG (default) or PNG (desktop).
- **Open videos from your browser**: get the bookmark button.
- **HoverNotes account**: sign in or out, and see how many AI minutes are left (desktop).
- **Language of the notes** and **Pictures in the notes**: how AI Notes writes (desktop).

## Screenshots

![Study notes from AI Notes appearing under a sentence typed by hand, beside the video](./assets/screenshots/03-ai-notes.png)

![A lecture playing beside a note, with timestamps and a screenshot](./assets/screenshots/01-video-beside-note.png)

![The transcript under a lecture, with a clip and a quote in the note](./assets/screenshots/02-transcript-and-clip.png)

![The video library: every video with notes, a picture and how far you got](./assets/screenshots/04-video-library.png)

## Privacy & network use

- Your own files are played from your disk. Nothing is copied or uploaded, unless you turn on AI Notes for one (see below). A video or subtitle file outside your vault is read only after you choose it, or when it sits beside a video you chose.
- Captions come from the site playing the video, when you watch it.
- How far you got in each video is kept in Obsidian on that device, not in your vault.
- No analytics. Everything except AI Notes works without an account, and tells HoverNotes nothing about your videos or notes.
- On an iPhone or iPad, YouTube only plays inside a web page, so the plugin opens one on `hovernotes.io` that holds YouTube's player. HoverNotes sees that the page was opened, but not which video you watch. If YouTube asks for a web page on another device, the plugin does the same there.
- **AI Notes** is a HoverNotes service, off until you press its button. The first time, it asks you to sign in, and starts on the video you have open once you have. Signing in from the settings starts it too if a video is open, and says so first. While it's on, and only then, it sends these to HoverNotes every 45 seconds or less: the sound of the video you're watching, up to 12 small pictures of it (none if you turn pictures off), the video's title and web address, and the text of the note you're writing in, so the AI doesn't repeat it. Press the button again to stop. The [privacy policy](https://hovernotes.io/privacy) says how it is handled.
- Your HoverNotes sign-in is kept in Obsidian on that computer, not in your vault. Signing out removes it.
- No video loads until you open it: when you click to watch, or when you create a note in **New video note**. After a restart, your last video waits for you to press **Resume**.
- A link from your browser or another app never loads a video for a new note until you press **Create video note**.
- When you put a video link in **New video note**, Obsidian asks the site it goes to for the video's title, channel and picture, once for each video. YouTube and Vimeo are asked at `www.youtube.com` and `vimeo.com`. For another site, Obsidian reads the page in your link, without signing you in. The picture comes from wherever the site keeps it, such as `i.ytimg.com`. Nothing goes to HoverNotes.
- YouTube and Vimeo load their own players (`www.youtube-nocookie.com`, `player.vimeo.com`). For other sites, the plugin opens the page in your note's link, as a browser would. Those sites receive your visit and may set cookies.
- If you sign in to a site in the player, Obsidian keeps that sign-in on your computer, separate from your browser.
- To never load a web video in Obsidian, set **When clicking a timestamp** to **Always open in browser**. Titles and pictures are still looked up in **New video note**.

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
npm run build   # type-check + bundle to main.js
npm run dev     # watch mode
```

To test locally in a vault, copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/hovernotes/` inside your vault folder, then toggle the plugin off and on in Obsidian.

## What's new

Every version is in the [changelog](./CHANGELOG.md).

## License

[AGPL-3.0](./LICENSE), copyright © 2026 HoverNotes LLC. You can use, read and change the code. If you share a version of it, share its source under the same licence. Versions up to 2.0.0 were released under the MIT licence.
