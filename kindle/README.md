# Feeder on Kindle (KOReader plugin)

`feeder.koplugin` brings your Feeder ebooks to a Kindle (or any device) running
[KOReader](https://koreader.rocks):

- **Books from Feeder**: lists the ebooks in Feeder's Dropbox folder (Apps/Feeder/Ebooks), with
  their Feeder titles and how far you are, and downloads the one you pick.
- **Reading position**: where you are goes to Feeder (sync kind `bookpos`), and when you open a
  book that another device read further in, KOReader jumps there (or asks first, or never: Tools →
  Feeder → When another device read further).
- **Highlights and notes**: both ways (sync kind `highlight`). KOReader's colors map to Feeder's
  four (yellow, green, blue, pink). Ink and sketches made in Feeder are kept when you edit a
  highlight's note on the Kindle; they just don't show there.
- **Shelf**: Feeder's Books tab shows the book as on this Kindle (sync kind `shelf`).

It is a Feeder sync device like the phone and the web: it uses Feeder's own end-to-end encrypted
sync, so there is no KOReader account to make. Nothing leaves the Kindle unencrypted except the
Dropbox download itself.

## Install

Works on any KOReader: Kindle, Kobo, PocketBook, Android (phones, tablets, e-ink readers), Linux.
Without a Kindle at hand, KOReader for Android (F-Droid or KOReader's GitHub releases) is the
quickest way to try it: copy the folder to `koreader/plugins/` on the device's storage.

1. Jailbreak the Kindle and install KOReader: follow <https://kindlemodding.org>.
2. Download `feeder.koplugin.zip` from Feeder's GitHub releases and unzip it.
3. Connect the Kindle by USB and copy the `feeder.koplugin` folder into `koreader/plugins/`.
4. Restart KOReader.

## Join your Feeder sync

1. On your phone or the web: Settings → Sync → **Add a Kindle**. It shows a code like
   `K7Q4-MX29-PB` for 10 minutes.
2. On the Kindle, in KOReader: open the top menu → Tools (the wrench) → **Feeder** →
   **Join Feeder sync…**, and type the code. It works once.
3. Choose **Books** when it asks, and pick a book.

No phone handy? Save Feeder's add-device link (Settings → Sync → Add another device → Copy link) in
a file named `feeder-sync.txt` in the Kindle's `koreader` folder; the plugin joins with it at the
next start and deletes the file.

Sync runs when you open and close a book, when the Kindle wakes or connects to Wi-Fi, and a few
seconds after you turn pages or change highlights while Wi-Fi is on. Tools → Feeder → Sync now runs
it by hand. Books are downloaded to the `Feeder` folder in KOReader's home folder (changeable in the
menu).

## Limits

- Positions sync for EPUB and PDF (and CBZ, by page); highlights sync for EPUB. MOBI, AZW3 and
  FB2 can be downloaded and read, but their positions and highlights stay on the Kindle.
- KOReader's own Kindle-store books (KFX/AZW with DRM) aren't readable by KOReader at all.
- Highlights made on the Kindle are plain text highlights. Feeder's ink and sketches are kept but
  not drawn.
- If KOReader loses a book's highlights (its `.sdr` folder is deleted, or it crashed before
  saving), the plugin puts Feeder's back instead of deleting them in Feeder. Only highlights you
  remove while the book is open are deleted everywhere.
- The add-a-Kindle code needs Feeder's sync server to have the `/api/v2/pair` endpoint (it ships
  with this plugin).

## How it works

| File | What |
|---|---|
| `main.lua` | KOReader side: menu, book list, events, position jumps, highlight placement |
| `feeder_sync.lua` | Feeder sync v2 client (`/api/v2/sync`), add-a-Kindle codes (`/api/v2/pair`) |
| `feeder_crypto.lua` | AES-128-CBC + HMAC-SHA256, the same format as `web/src/lib/crypto.ts`, via KOReader's libcrypto |
| `feeder_aes.lua` | Plain-Lua AES-128 for KOReader on Android, whose single native library doesn't expose AES-CBC (SHA-256 then comes from KOReader's `ffi/sha2.lua`) |
| `feeder_cfi.lua` | EPUB CFI (Feeder's foliate-js readers) ↔ KOReader xpointer, from the EPUB itself |
| `feeder_highlights.lua` | Two-way highlight reconciliation (pure logic) |
| `feeder_dropbox.lua` | Dropbox list + download with the refresh token Feeder already syncs (kind `dropbox`) |
| `feeder_json.lua`, `feeder_http.lua` | JSON and HTTP helpers |

KOReader nightlies after October 2026 can convert CFIs natively; the plugin uses that when it's
there and its own converter otherwise (stable v2026.07.1).

## Tests

From `kindle/`:

```sh
sh test/run_lua.sh test/test_crypto.lua         # byte-for-byte against the web's WebCrypto
FEEDER_CRYPTO_FALLBACK=1 sh test/run_lua.sh test/test_crypto.lua  # same, with the Android fallback
sh test/run_lua.sh test/test_cfi_roundtrip.lua  # 618 CFIs from foliate-js, both directions
sh test/run_lua.sh test/test_highlights.lua     # reconcile rules
```

Against real KOReader (Linux build of v2026.07.1, headless in Docker):

```sh
# CFI ↔ xpointer checked against what crengine itself shows
docker run --rm -e SDL_VIDEODRIVER=dummy -e HOME=/tmp -v <koreader>/lib/koreader:/ko -v $PWD:/plugin -w /ko \
  debian:bookworm-slim ./luajit /plugin/test/koreader_check.lua /plugin/test/fixtures/test.epub /plugin/test/fixtures/cfis.json
# Whole plugin end to end: Feeder's sync server code + a stand-in Dropbox on this machine, a "web"
# device, KOReader joining with a code, downloading, syncing positions and highlights both ways
node --experimental-transform-types test/e2e.mjs <koreader>/lib/koreader
FEEDER_CRYPTO_FALLBACK=1 node --experimental-transform-types test/e2e.mjs <koreader>/lib/koreader  # Android crypto path
```

`test/make_epub.py` and `test/foliate_cfis.mjs` rebuild the fixtures.
