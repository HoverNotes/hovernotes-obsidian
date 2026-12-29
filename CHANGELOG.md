# Changelog

What changed in each version of HoverNotes Video Notes, newest first.

## 2.10.3 - 2026-12-29

- **You can read the Resume button when you point at it.** In the light theme, its words turned white on light grey. Now the button fills with your accent color. The same for **Watch**.

## 2.10.2 - 2026-12-28

- **AI Notes starts when you've signed in**, also when you sign in from the settings, if a video is open. With no video open, you see what to do next. Before, it could look as if nothing had happened.
- If you pressed **AI Notes** just as a video started, the video could stop, and no notes came. Fixed.
- When a video isn't playing yet, can't play in Obsidian, or its site asks you to sign in, AI Notes now says so in your note. It said it was watching, or that you had paused.

## 2.10.1 - 2026-12-28

- **A PDF of your note has only your note in it.** The bar about the video, with its Resume button, was at the top of every PDF. It's gone, also from notes shown inside other notes. Timestamps stay links that open the video at that moment.
- The same for **Slides**, where the bar covered your first slide, and for files that other plugins make from your notes.
- Text you copy in Reading view keeps its sentences in one piece. Every timestamp was on a line of its own.

## 2.10.0 - 2026-12-26

- **More sites play in Obsidian**, such as Google Drive, Reddit, PBS and egghead. The timeline, timestamps and screenshots work there as on YouTube.
- **New video note** has an **All sites** button with every site we've tried. Many others work too.
- When a site such as Bilibili asks you to sign in, you now see its window, so you can sign in or close it. The video covered it and looked stuck.
- When a site stops a video right after it starts, it plays again by itself.
- The transcript no longer shows a list of file names on some sites.

## 2.9.1 - 2026-12-26

- **If you set a hotkey for "Continue in HoverNotes (browser)", please set it again.** The command works as before, but it has a new ID inside Obsidian, so Obsidian forgets the old hotkey. You can set it in **Settings → Hotkeys**.
- Small changes under the hood to follow Obsidian's guidelines for plugins. Nothing looks or works differently.

## 2.9.0 - 2026-12-25

- **See the video before you make its note.** Put a link in **New video note**, and the video's picture and title show right away. It works for YouTube, Vimeo, Bilibili, TED and many other sites. If the site can't find the video, you see that too.
- **New video note** shows which sites work before you paste a link.
- The title fills in for many more sites, not only YouTube and Vimeo.
- The **What's new** window starts at the top. If you were several versions behind, it opened halfway down.

## 2.8.1 - 2026-12-25

- **Open note** is the new name of the **Take notes** button under the video. It looked like it started AI Notes, and it never did: it opens the video's note, or starts one if there is none. AI Notes starts with its own button in the note.

**The video keeps its shape**

- With the transcript hidden, the video no longer stretches to the bottom of the window. The site's title and controls stay on the picture, and our buttons sit right under it.
- Hiding or showing the transcript doesn't move the video. Tall videos still get the full height, and a recording takes one small row.

## 2.8.0 - 2026-12-25

**Video buttons in your note.** Timestamp, Screenshot, Clip and AI Notes now float at the end of the note you're writing in, with play, skip and speed. So you always know which note they add to, and you don't have to go back to the video each time. The transcript stays under the video. To have the buttons there too, or only there, go to **Settings → Playback → Video buttons**.

**From a video to its note, and back.**

- With no note on screen, there is a **Take notes** button under the video. It opens the video's note beside it, or starts one with the video's title and link.
- Adding a timestamp, screenshot, clip or quote with a shortcut does the same first, and then adds it.
- Every note has a video button at the top. It opens the note's video, or asks for one and adds it to the note.
- **New video note** is on Obsidian's New tab page and in the menu of a folder.
- A note you open from the **+** in the video's tabs goes beside the video instead of over it. Notes you put there yourself stay.

**AI Notes**

- "HoverNotes is watching your video" sits just above the buttons instead of inside your note. You can type at the end of the note as usual, and your words go below the newest notes.
- That line also shows when your notes are being made, and you still see the pictures and the seconds until the next ones. Click it to go to the newest notes.
- When AI Notes is writing in another note, the button says which one and takes you there. A long title scrolls by.
- New notes no longer leave extra empty lines when the cursor is waiting at the end.

**Fixed**

- If you clicked a timestamp while the video was still loading, the video sometimes played but the time and the buttons stopped working.

## 2.7.1 - 2026-12-25

- Screenshots show again in notes with a "?" or "#" in their name. In 2.7.0, Obsidian said the picture could not be found.

## 2.7.0 - 2026-12-25

**Notes that remember their video.** Add a timestamp, screenshot, clip or AI Notes to a new note, and it gets the video's title, link and date at the top. Next time, the note opens with its video, also in the HoverNotes browser extension.

- A note you had already written in stays as it is. To add the details there, run **Add video details to this note**. In **Settings → Adding to your note** you can choose every note, or turn this off.
- Timestamps, screenshots, clips and quotes added in Reading view are saved now, at the end of the note. Before, they were lost.
- **New video note** uses the same tags as the browser extension now: `hover-notes` and the site, such as `youtube`, instead of `video-notes`. Notes with the old tag work as before.
- Screenshots go in their own folder, `hover-notes-images`, instead of among your notes at the top of the vault. If you chose an attachment folder in Obsidian, they still go there. Screenshots you already have stay where they are.
- New screenshots in that folder also show when you open the note with the HoverNotes browser extension. The two now share their folders for screenshots and transcripts.

## 2.6.2 - 2026-12-24

- The video opens beside your note on laptop-sized windows too, also with Obsidian's sidebar open. Before, it often went above the note. Very narrow windows still put it above.
- The video library has the HoverNotes logo in the sidebar and on its tab, so it's easier to find.

## 2.6.1 - 2026-12-23

- Removed the camera button on phones and tablets for now: on iPhones, screenshots of web videos came out black. The larger video while typing and the buttons above the keyboard stay, and screenshots continue to work on desktop.

## 2.6.0 - 2026-12-23

**Screenshots on your phone.** Tap the camera and the picture is in your note, with its timestamp. It's what the video shows on your screen, so on YouTube wait until its own buttons fade. If you don't see the camera on a YouTube or Vimeo video, update the Obsidian app.

**A large video while you type.** The video no longer shrinks when the keyboard comes up. The buttons for timestamp, screenshot, back, play and forward are in Obsidian's bar above the keyboard, before your own buttons. Close the video and the bar is as it was.

- The plugin's commands have icons, so you can tell them apart in Obsidian's toolbar.

## 2.5.1 - 2026-12-23

- In the video library, the pictures in a row line up again when one title takes two lines.

## 2.5.0 - 2026-12-23

**Watch on your phone.** On phones and tablets, the video now plays at the top of your note, so you can write while you watch. Before, it opened in a side panel that covered the note.

- While you type on a phone, the video gets smaller and its buttons move beside it.
- YouTube plays on iPhone and iPad again. It showed "Error 153" instead of the video.
- Play, skip back and forward, change the speed and add a timestamp with the buttons under the video.
- Videos and recordings in your vault play in the note too.
- Clips stop at their end, on Vimeo too.
- Resume continues where you stopped watching, not only from your last timestamp.
- The commands for play, skip, speed and Copy timestamp work on phones, so you can add them to Obsidian's toolbar.

## 2.4.0 - 2026-12-23

**Open videos from your browser.** Add a bookmark button to any browser. Press it on a video and it opens in Obsidian, at the same moment: in the note you already have about it, or in a new one. Get the button in the settings.

**Chapters.** A YouTube video's chapters show on the timeline and as headings in the transcript. Click a heading to go there. It works on other sites whose player has chapters too.

**Use it your way.** New settings and commands. Nothing changes until you change it.

- Choose where the video opens: left of the note, right of it, above it, or in its own window.
- Choose how timestamps are written, for example as a list item or with the video's title.
- Save screenshots as PNG, for sharper small text.
- Two new commands, **Copy timestamp** and **Copy screenshot**, for a chat, a canvas or another app.
- Timestamps that other plugins write as `timestamp` code blocks show as buttons, play, and count on the timeline.
- Links to Loom videos have the time in them, so they also start at the right moment in a browser.
- Resume no longer starts at a time that was in the note's own link.

## 2.3.0 - 2026-12-23

**Keep up with the lecture.** Two new settings, both off until you turn them on: timestamps can start 3, 5 or 10 seconds earlier, for when you press the button after the good part began, and the video can pause when you add something.

**Your old notes work as they are.** Notes from many other video plugins open with their video and their timestamps, and the plugin doesn't rewrite them.

- The video can be in a property called `source`, `media`, `video`, `audio` or `media_link`.
- `[[Lecture 1.mp4#t=252|04:12]]`, `[[Lecture 1.mp4#t=252]]` and `[04:12]()` are timestamps too. The last one goes to the note's own video.
- Choose how far the skip buttons go, from 3 to 30 seconds.
- New commands you can put on hotkeys: speed up, slow down, normal speed, next frame, previous frame and repeat the clip.
- A button repeats the clip until you turn it off.
- Paste a YouTube or Vimeo link in New video note and the title fills in. Obsidian asks YouTube or Vimeo for it, and nothing goes to HoverNotes.
- In a new video note, what you type goes under the title, not above it.
- On a phone, timestamps in Vimeo videos now have the right time.
- In Reading view, the bar with the video shows only once.
- Jump to timestamp no longer changes a table when the timestamp is in one.
- Timestamps inside code stay code while you're editing.

## 2.2.1 - 2026-12-23

- You can find and install HoverNotes from Obsidian's Community plugins again. Nothing else changes.

## 2.2.0 - 2026-12-22

**See your notes coming.** While AI Notes is on, the end of your note shows that HoverNotes is watching, which pictures it noticed and how long until the next notes. Then it shows that it's writing, and about which part.

- New notes stand out for a few seconds, so you can tell them from your own.
- Your page moves on to each new part by itself. Once you type or scroll in the note it stays where it is, and a "New notes" button takes you down.
- When the end of the note is off screen, a small line at the bottom still says what's happening. Press it to go there.
- The first notes come sooner.
- Pressing AI Notes starts the video if it was paused, and brings your note beside it if it was hidden.
- The video and its note no longer cover each other when they're tabs in the same place.
- Closing the note, or moving the video to another place in the window, no longer breaks a YouTube video.
- Obsidian's status bar no longer covers the buttons under the video.
- The transcript of a video that was dubbed in other languages opens in the language that's spoken, not in the first one on the list.

## 2.1.0 - 2026-12-22

- Hover over a button under the video to see the shortcut you set for it.
- Right-click a button to set its shortcut.
- After an update that brings something new, a short window tells you what it is. You can turn that off in the settings.

## 2.0.3 - 2026-12-22

- We can now improve how AI Notes listens and looks without you having to update the plugin.

## 2.0.2 - 2026-12-22

- Timestamps, screenshots, clips and quotes go into the note you're looking at, so you can start a new note while a video plays.
- A screenshot always gets a line of its own.
- Resume shows the video again when its sidebar is closed or it's behind another tab.

## 2.0.1 - 2026-12-22

- When your note is in a sidebar, the video now opens in the middle of the window, instead of squeezing in above the note.
- After an update, the old video player in the sidebar closes by itself.
- Links to HoverNotes open in your browser, not in a tab inside Obsidian.

## 2.0.0 - 2026-12-22

**AI Notes.** Press AI Notes under the video and study notes are written into your open note as you watch, with timestamps and the pictures that matter. You can keep typing in the same note.

- Notes in 24 languages.
- Works with YouTube, many other sites and your own video files, on desktop.
- Needs a HoverNotes account: 20 minutes free, then part of the paid plan. Everything else in the plugin stays free and works without an account.
- While it's on, it sends the video's sound, a few small pictures, its title and address, and the note you're writing in. The README has the details.

Also: the buttons under the video fit any pane width.

## 1.6.0 - 2026-12-22

- The plugin follows the language Obsidian is set to, in 13 more languages: Bengali, Chinese (simplified and traditional), French, German, Hindi, Italian, Japanese, Korean, Portuguese, Russian, Spanish and Vietnamese.
- Clearer wording in the settings and messages.

## 1.5.0 - 2026-12-22

**New**

- **Transcript under the video.** Read along, search it, click a line to jump there, and add a line to your note as a quote with its timestamp. Works with YouTube (automatic captions too), Vimeo, TED, other sites that have captions, and SRT, VTT or ASS files beside your own videos.
- **Clips.** Mark where a part starts and ends. The link in your note plays only that part.
- **Crop a screenshot** to keep only the diagram or the formula.
- **Audio files** such as MP3 and M4A.
- **Video library.** Every video you have notes on, and how far you got.

**Fixed**

- A timestamp clicked while a YouTube video was loading could be ignored.
- Resume could offer an old place after restarting Obsidian.
- Articles saved with a web clipper no longer get a video header.
- Adding a timestamp or screenshot no longer replaces text you have selected.
- When a course site moves to its next lesson, new timestamps link to that lesson.

On mobile, timestamps, YouTube clips and the library work. The rest needs the desktop app.

## 1.4.0 - 2026-12-21

- **Your own video files.** Play a video from your vault or anywhere on your computer beside the note, with timestamps and screenshots.
- Right-click a video file and choose **Take notes on this video**, or choose a file in **New video note**.
- Fixed: screenshots taken with the plugin had no play button in Reading view.

Needs Obsidian 1.8.7 or later. Older versions of Obsidian stay on 1.3.0.

## 1.3.0 - 2026-12-21

- **A large video beside your note** on desktop, instead of a small one in the sidebar.
- **More sites play inside Obsidian:** Vimeo, TED, Khan Academy and many others, besides YouTube.
- **Screenshot and Timestamp buttons**, and commands to play, pause and skip 10 seconds while you type.
- **A timeline** with a mark for every moment in your note.
- After a restart, **Resume** picks up where you stopped.
- Fixed: timestamps could disappear when the plugin was turned on with a note already open.
- Fixed: adding a timestamp stopped working after you clicked the video.

## 1.2.0 - 2026-12-17

- A video bar at the top of the note, while editing too, with **Resume**.
- Search the transcript saved with a HoverNotes note, and jump to the moment something was said.
- **Continue in HoverNotes** opens the video in your browser at the same moment.

## 1.1.0 - 2026-12-17

- **New video note** starts a note from a video link.
- **Insert timestamp** adds the moment that's playing to your note.

## 1.0.2 - 2026-12-17

- The settings use Obsidian's newer settings layout.

## 1.0.1 - 2026-12-16

- Small fixes from Obsidian's plugin review.

## 1.0.0 - 2026-12-15

- Click a timestamp or a screenshot in your notes to play that moment beside the note, for YouTube and Vimeo.
- Search the timestamps in a note and jump to one.
