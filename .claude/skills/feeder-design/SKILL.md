---
name: feeder-design
description: Feeder's design system for the web app (web/src) and Android app (ui/compose). Use for any UI change, new screen, button, chip, dialog, colour, spacing or typography work in Feeder, and before opening a PR that touches styles.css or Compose UI.
---

# Feeder design system

Feeder is one product on two platforms. Web and Android share the same green palette, type scale,
corner sizes and control shapes. The frontend-design plugin is enabled for this repo; use its
self-critique habits, but these rules win where they differ.

## Ashish's rules (revised Nov 2026, PR after #96)

Feeder follows Material 3 (and Material 3 Expressive on Android). These rules replace the old
"every action visible and labeled everywhere" rule, which crowded list rows with six buttons.

1. **Lists are for scanning.** A list row shows the thumbnail, a two-line title, one meta line and
   at most **one** action: the main one (Play/Resume for episodes and videos, as a round tonal icon
   button with a tooltip and content description). Articles have no row button: tapping the row reads.
2. **Secondary row actions are gestures, not buttons**: swipe toward the end = Save, toward the start
   = Mark read; long press = multi-select, whose bar has labeled bulk actions (Delete lives there).
   Every gesture action is also a TalkBack custom action. Never put Delete on every row.
3. **Detail screens (article, episode) follow the M3 top app bar pattern** (revised Nov 2026 after
   Ashish found 7 buttons + a 6-item bottom bar too busy): the top bar holds Back, **Save** and **Share**
   as icon buttons (tooltip + content description), then **⋮**. Everything else (mark read, playlist,
   full text, web page, open in browser, summarize, translate, bold word starts, speed read, transcript,
   delete last in red) goes in the ⋮ menu, toggles with a check mark. The one primary action is a
   **Listen** extended FAB (shrinks to the icon while scrolling down). No rows of labeled buttons under titles.
   Web reader: Prev/Next, Listen (tonal pill), Highlights, Save, Share, More (`MoreMenu.tsx`); keyboard
   shortcuts shown in the menu.
4. **Filters fit one line**: the Feeds list uses an "N Unread | All articles" segmented switch, then
   Today and a View chip (sheet: Layout tiles, Sort, Group). Saved and Downloaded are in ⋮ ("Show
   saved only") and show a removable chip while on; modes like Offline also live in ⋮ with a chip.
   Playlist pages: Play all (filled) + Shuffle icon, top bar Catch up + ⋮ (Edit rules, Download, Delete),
   and one chip row: the rules summed up in one chip (tap to edit) and a Sort chip with a menu.
5. **One primary (filled/tonal) action per view.** Everything else is an icon button or menu entry.
   Web list rows: quick Save (List layout), one round Play for media, then ⋯/⋮ (`MoreMenu`). The item
   menu (⋯ and right-click, `MenuList` at the pointer) is: Open, Listen/Play/Watch, Save/Unsave,
   Mark read/unread, Mark older as read, Add to playlist…, Open original page, Copy link, Share…,
   Delete (red, last). Layouts (View chip, keys 1-5, `settings.layout`): List, Expanded, Column,
   Card, Magazine; all share `ItemRow` (`layout` prop).
   Android Feeds list: the same five layouts (`FeedListLayout`, View sheet; default Column = the
   thumbnail row, and list + reader side by side from 840 dp). List, Expanded, Card and Magazine
   rows carry a quick Save bookmark and ⋮, which opens a bottom sheet with the item menu above
   (Listen/Play, Save, Mark read, Mark older as read, Add to playlist, Open original page, Share,
   Delete red and last, with Undo). Swipes and TalkBack actions stay. The Mark all as read FAB opens
   a sheet: All in this list, Older than a day … two weeks (`feed/FeedLayouts.kt`).
8. **Web navigation**: a full-height green rail (icon above label, active = pill, unread badges)
   and, on the Feeds tab only, the Feeds panel (Latest + folders). Other tabs show rail + page.
6. **Browse and search pages (Discover) use list rows, not cards**: a pill search bar (no Search button,
   the keyboard's search key or Enter searches), text-only tabs, one chip row where long lists go in a
   dropdown chip (topic sheet on Android, menu on web), then 72 dp rows with the site icon and one
   trailing + that opens a folder sheet (Android) or menu (web), last used folder first.
7. Keyboard hints stay in tooltips and, on wide screens, as `.btn-kbd` next to the label (web).

## Media players (Android and web)

Follow the Material 3 media pattern, as Google Podcasts / YouTube Music do:
- **Mini player** docked above the bottom edge: rounded `surfaceContainerHigh` card, thin progress
  line on top, artwork, one-line title + feed and time, back 10 s, and a large play/pause. Tapping it
  opens the **Now playing** sheet.
- **Now playing sheet**: collapse chevron, ⋮ menu, large artwork (28 dp corners), title, a seek bar
  with a wavy played part while playing (`LinearWavyProgressIndicator` as the `Slider` track),
  round back 10 / forward 30 buttons around a large play/pause whose corners tighten while playing,
  then labeled Speed, Sleep and Transcript buttons.
- In-page episode blocks show artwork, progress and one full-width Play/Resume/Pause button only.
  No flat grey bars of small icon buttons, and no Stop button in the main controls.

## Themes: Light, Dark and Paper (redesign, Nov 2026)

- One palette on both platforms: Feeder green "Fern" (`#1F7A4D` light, `#5BD08F` dark), Night ramp
  `#0D110F / #151A17 / #1D231F / #28302B`. Android sets every M3 surfaceContainer role explicitly so
  Material's purple baseline never shows; wallpaper (dynamic) colours are off by default, still a setting.
- **Paper** is the e-ink theme. Web: `data-theme='paper'` (Settings > Theme, or "System" on screens
  matching `(update: slow), (monochrome)`). Android: `ThemeOptions.E_INK` ("Paper (e-ink)"), or "System"
  on e-ink makers (`isEInkDevice()`), exposed as `LocalPaperMode`.
- Every new screen must work in Paper: black on white, no tints or shadows, selection shown by
  inverting (black fill, white text), no animation (check `LocalPaperMode` on Android before any
  wavy/infinite animation; web Paper turns off all transitions), images greyscale, nothing that relies
  on colour alone. Screenshot Paper alongside light and dark.
- App icon: "Read to listen", two text lines turning into a sound wave (web `public/icon.svg`, `icon-maskable.svg`, Mac `mac/assets/icon.icns`,
  Android `drawable/ic_launcher_read_listen_*`). Keep all four in step.

## Web tokens (`web/src/styles.css`, top of `:root`)

| Use | Token |
|---|---|
| Badges, key hints | `--fs-2xs` 11px |
| Meta, captions | `--fs-xs` 12px |
| Chips, secondary text, section labels | `--fs-sm` 13px |
| Buttons, controls | `--fs-md` 14px |
| Body | `--fs-base` 15px |
| Section titles | `--fs-lg` 18px |
| Page titles (h1) | `--fs-xl` 22px, weight 700 |
| Article titles | `--fs-2xl` 26px |
| Radius: inputs/buttons, cards, panels, dialogs, chips | `--r-sm` 8, `--r-md` 12, `--r-lg` 16, `--r-xl` 24, `--r-pill` |
| Spacing | `--sp-1`..`--sp-6` = 4, 8, 12, 16, 24, 32 |
| Heights | `--control-h` 36 (buttons, inputs, segmented), `--chip-h` 32 |
| Fonts | `--font-ui` for interface, `--font-read` (serif) for article titles/text only, `--font-mono` |
| Colours | `--bg --surface --surface-2 --surface-3 --text --text-2 --text-3 --border --accent --accent-ink --accent-soft --danger --disabled-bg --disabled-ink` |

Rules:
- No raw px font sizes, radii or hex colours in new rules. Only weights 500, 600, 700.
- Every colour token has a dark value; never hard-code a light-only colour. Check both themes.
- `--text-3` is the lightest text allowed on `--bg`/`--surface-2` (WCAG AA). On `--accent-soft`, use `--text-2` or darker.

## Web components (reuse, don't re-invent)

The "design system" block at the end of `styles.css` normalises these; new screens use the classes directly:
- **Buttons**: `.mf-btn` (outlined), `.mf-btn.primary` (filled accent), `.mf-btn.ghost`, `.mf-btn.danger`. One per view is primary. Disabled = flat grey (`--disabled-bg`), not faded green.
- **Filter chips**: `.chip` / `.home-chip` (pill, `--chip-h`), selected `.on` = `--accent-soft` + 600 weight.
- **Segmented buttons** (one exclusive choice): `.segmented > .seg` or `.home-seg > button`, one outlined pill with dividers, selected `.on` = `--accent-soft`.
- **Page header**: `.mf-head` with `h1` + optional `.mf-meta`, actions on the right, divider below. Sidebar destinations have no close (X) button.
- **Section labels**: sentence case, `--fs-sm` 600 `--text-2`. Never `text-transform: uppercase`.
- **Toasts** use `--surface-3`, not black.

## Android (`ui/compose`)

- Check new UI against the official Material 3 guidance (m3.material.io: lists, buttons, icon
  buttons, bottom sheets, progress indicators), not only these tokens. Material3 1.5 has the
  Expressive parts (`LinearWavyProgressIndicator`, shape morphing): use them for media.
- Rows use `ui/compose/item/ItemRow.kt`; the player is `ui/compose/feedarticle/PodcastPlayerBar.kt`.

- Text: `MaterialTheme.typography` roles only (`labelSmall` 11, `bodySmall` 12, `titleSmall` section labels, `bodyMedium` 14, `bodyLarge` body, `titleMedium`/`titleLarge` titles). Never `fontSize = N.sp` except artwork tiles and car mode.
- Spacing and corners: `FeederTokens.Space.*`, `FeederTokens.Radius.*` (same values as web).
- Selected `FilterChip` / `SegmentedButton`: default colours (secondaryContainer). Don't override to `primary`.
- Colours from `MaterialTheme.colorScheme`; no `Color(0x…)` outside theme files and artwork tiles.
- Section labels sentence case: no `.uppercase()`.

## Before you finish a UI change

1. Web: run the dev server on a spare port (not 5173) and screenshot light + dark at 1440×900 and 390×844. Check nothing overflows and the rules above hold (one row action, detail screens use top bar + ⋮).
2. Run axe-core (wcag2a, wcag2aa) on the changed page: no new `color-contrast` or `button-name` violations.
3. Web: `npm test` and `npm run build` in `web/` (Node 24 at /usr/local/bin).
4. Android: `./gradlew :app:ktlintMainSourceSetCheck` for touched files, then install on the emulator and screenshot the screen.
5. Put before/after screenshots in the PR.
