# Feeder page helper (Chrome extension)

Three jobs:

1. **Highlights, comments and summaries on any web page**, saved to your Feeder. Select text on
   a page: the same toolbar as in Feeder (four colours, Comment, ⋯) highlights it. Comments are
   numbered and show beside their words, under the paragraph or in the right margin when there is
   room, exactly as on Feeder's ZIM pages (the same code paints them: `src/lib/zim/marks.ts`). The
   toolbar button opens a side panel with **This page** (a Claude summary) and the page's
   highlights. Everything goes into Feeder's own sync as one more device: highlights show on
   Feeder's Highlights page on every device (opening one opens the page), and come back when you
   visit the page again. A page you already have as a Feeder article shares that article's
   highlights. Right-click a page for **Summarise this page with Feeder**.

   The toolbar button shows how many highlights the page has. In the side panel, the list switches
   between **This page**, **This site** and **All sites** (grouped by page, newest first; clicking
   another page's highlight opens it scrolled to the words), with search across quotes, notes,
   titles and addresses. Beside the search: **Note on this page** (a comment on the whole page, kept
   as a highlight with `start: -1` whose text is the page title), **Hide comments on this site**
   (nothing is painted there and selecting text opens no toolbar, until shown again), and **Copy or
   download as Markdown** for whichever of the three lists is showing. No keyboard shortcuts, so
   nothing clashes with other extensions or the page's own keys.
2. **Feeder's Web page pane.** Most sites send `X-Frame-Options` or CSP `frame-ancestors`, which
   stop browsers from showing them inside another site. The helper removes those two headers, but
   only for frames inside Feeder (localhost, 127.0.0.1 and feeder-web-snowy.vercel.app). The Mac
   app does this by itself.

3. **Read aloud, speed read and fast read** (this was the separate ashish-speechify extension).
   The side panel has **Listen**, **Speed read** and **Fast read** under the page title, and the
   right-click menu has **Read this page aloud**, **Read selection aloud**, **Speed read this
   page / selection** and **Fast read this page**. Listen reads the selection if there is one,
   else the article (Readability), and pauses or resumes when pressed again. The voice is Kokoro
   running on this computer (downloaded once from Hugging Face, about 90 MB, or 310 MB with the
   graphics card), or a browser voice. A dark player along the bottom does read aloud and speed
   reading together (mute the voice to speed read at 100–1000 wpm); click a word on the page to
   jump there. Its gear button opens the settings page (voice, speed, graphics card, click to read,
   follow along). It skips footnotes, reference numbers, URLs, citations, captions and credits,
   the same rules as the Feeder apps. The commands have no keys, like the rest of the helper; give
   them some at `chrome://extensions/shortcuts` if wanted.

## Install

1. Download `feeder-page-helper.zip` from Feeder (the Web page pane links to it) and unzip it,
   or use this folder.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the folder.
4. Click the Feeder button in Chrome's toolbar (pin it from the puzzle-piece menu) and paste the
   add-device link from Feeder › Settings › Sync. If Feeder's web app is open in Chrome with sync
   on, the helper joins that sync by itself.

## Building

`page.js`, `panel.js`, `sync.js` and read aloud's `speech-bg.js`, `speech.js`, `offscreen.js` and
`options.js` are built from `web/src/extension` by `npm run build:extension` (in `web/`); commit
them with the change. The voice itself (`tts.worker.js`, about 2 MB, and `ort/`, ONNX Runtime's
WebAssembly, about 32 MB) is not committed: the same command makes it, and so does the zip
script. Run `npm run build:extension` before loading this folder unpacked.

Read aloud's test (from `web/`): `node scripts/build-extension.mjs --test && node
src/extension/speech/test/e2e.cjs` (needs Playwright and Chromium; see the top of the file). Summaries use Claude cloud
through Feeder's backend (`/api/v2/summarise`), with the article prompt Feeder uses.

Another Feeder address? Add it to the Feeder `matches` in `manifest.json`, to `exclude_matches`,
to `initiatorDomains` in `rules.json` and to `FEEDER_ORIGINS` in `background.js` and
`src/extension/sync.ts`.
