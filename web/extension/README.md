# Feeder page helper (Chrome extension)

Lets Feeder's web app show an article's own page in the reader pane (More › Web page, or a feed set
to open articles as "Web page"). Most sites send `X-Frame-Options` or CSP `frame-ancestors`, which
stop browsers from showing them inside another site. This extension removes those two headers, but
only for frames inside Feeder (localhost, 127.0.0.1 and feeder-web-snowy.vercel.app). Every other
site and tab is untouched. The Mac app does the same by itself and doesn't need this.

## Install

1. Download `feeder-page-helper.zip` from Feeder (the Web page pane links to it) and unzip it,
   or use this folder.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder.
4. Reload Feeder.

Another Feeder address? Add it to `matches` in `manifest.json` and to `initiatorDomains` in `rules.json`.
