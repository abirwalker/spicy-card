# Changelog

## [v1.2.7] - 2026-12-15

- A "Try another source" button sits next to Romanize. It shows the same song's lyrics from the next source that has them, remembers that choice for the song, and goes back to the first source once none is left.
- Songs with no vocals get their own card. LRCLIB's instrumental flag is trusted unless another source has synced lyrics, and any song can be marked instrumental (or unmarked) from its card.
- The lyrics cache moved from localStorage to IndexedDB and keeps about 300 songs. Old localStorage entries are removed once, so each song is looked up one more time.
- Korean romanization is now built in, and Chinese loads from jsDelivr with Spicy Lyrics' server as the fallback. Japanese still uses Spicy Lyrics' dictionary.
- While the music is paused or the card is off screen, the lyrics stop redrawing every frame and only check four times a second.
- "No lyrics" now shows a friendlier line, borrowed from Liquid Lyrics.

## [v1.2.6] - 2026-12-13

- Spotify's own lyrics are now a source. Spicy Card hides Spotify's lyrics card, so songs that only Spotify had lyrics for used to show none. It's asked before AMLL and LRCLIB, and when it has synced lyrics those two aren't asked at all.
- LyricsPlus is a new word-synced source, asked after BiniLyrics.
- "No lyrics" is now kept for 1 hour and unsynced lyrics for 1 day, instead of 7 days. When a lyrics server can't be reached, nothing weaker is saved, and the track is tried again after 5 and 20 seconds and when the connection comes back.
- Skipping a track stops the old lookup, so it sends no more requests.
- The Japanese romanization dictionary loads the first time a Japanese song needs it, not at every start.
- Titles with remaster, soundtrack or feature credits ("2011 Remaster", "(From ...)", "feat. ...") are searched again without them when nothing synced was found.

## [v1.2.5] - 2026-12-13

- Lyrics are now matched by the track's ISRC from Spotify's own track metadata, which replaces the old metadata call and is cached per track. An ISRC hit is used only when its length and its title or an artist agree, and a hit that isn't word-synced still lets the title search look for one, within the same three-download budget.
- Every Marketplace install now runs the current release: all published build paths hold one loader (`Extension/Build/loader.js`), which reads the version from `manifest.json` and loads that release's tagged file, or the branch copy once a day until the tag is pushed.
- When more than one copy of Spicy Card loads, only the newest one runs; older copies stop and the running copy keeps its own styles. Extra Marketplace installs are removed from Marketplace's list, taking effect from the next start.

## [v1.2.4] - 2026-10-18

- Resolved Spotify localStorage quota exhaustion (QuotaExceededError) that caused blank white screens on startup (closes #2).
- Added automatic startup cache cleanup with 7-day TTL expiration and 150-entry LRU cap.
- Restored Now Playing View (NPV) lyrics card placement and reactive observer lifecycle for modern Spotify desktop layouts (1.3.x+).
- Suppressed native Spotify lyrics preview section to avoid duplicated or overlapping widgets.
- Updated project recommendation in documentation to Liquid Lyrics.

## [v1.2.3] - 2026-09-21

- Hidden Spotify's native NPV lyrics preview when Spicy Card is active, including the current `lyrics-npv-section` markup.

## [v1.2.2] - 2026-09-21

- Added synced-over-static provider fallback hierarchy: when a provider returns unsynced/static lyrics, Spicy Card holds it and checks all other providers (AMLL, LRCLIB) for synced lyrics before falling back.
- Added AMLL (Apple Music-like Lyrics) TTML provider support with official endpoint integration.
- Added translation and romanization tag stripping (`ttm:role="x-translation"` and `x-roman"`) to keep community TTML translations from replacing original song text.
- Enhanced candidate validation to reject tracks with mismatched artists and divergent durations.
- Improved search normalization by stripping parenthetical features (`with`, `feat.`) and querying primary artists cleanly.
- Added strict ISRC normalization and CosmosAsync metadata fallback for reliable track matching.
- Added native Spotify songwriter credits lookup via GraphQL and CosmosAsync pathfinder fallback.
- Added LRCLIB search fallback with duration tolerance matching when exact album get returns unsynced lyrics.

## [v1.2.1] - 2026-09-21

- Moved the scrollbar into the right gutter and corrected thumb sizing so it reaches the bottom with the content.
- Kept the scrollbar visible through the lyrics fade and improved clearance for the last line and credits.
- Fixed stale lyrics after podcast switches, leftover loading cards, and repeated Sync button handlers.
- Fixed startup scroll handling and chronological ordering of TTML lines with missing timestamps.
- Balanced card spacing and reduced the glow on line-synced lyrics.
- Added the root MIT license file and package license metadata.

## [v1.2.0] - 2026-09-08

Shoutout to @Satanarious for opening the very first issue on this repo (#1). Even though this project was on hold, I wanted to come back and fix it up properly.

### Fixed & Improved

- Switched to open-source BiniLyrics and LRCLIB so lyrics load again without the dead Spicy API (fixes #1)
- Fixed the word animation "staircase" glitch: words scale up smoothly with the music now instead of jumping in steps
- Fixed animation lag on fast words and reduced the bounce so it looks much cleaner
- Smoothed out the audio clock: no more choppy 250ms stutter on 144Hz screens
- Added proper background vocals support for synced lyrics
- Fixed lag and random frame drops when scrolling through long songs
- Fixed random crashes when track artist info was missing from Spotify

---

## [v1.0.1.1.111.111.1] - 2026-06-16

### Fixed

- Card disappearing on launch — rewrote init flow using self-healing `observeElement` pattern
- Card disappearing when opening/closing queue — observer auto-detects anchor removal and re-insertion
- Card disappearing on NPV view switches (recently played, On Repeat, etc.)

### Improved

- Replaced complex multi-maid orchestration with single `MutationObserver` on `document.body` — inspired by Lucid Lyrics ; Thanks hehe <3
- Removed unused `Maid`, `Defer`, `Scheduler` (that complex multi-maid orchestration) imports from main entry point 

---

## [v1.0.1.1.111.11.1] - 2026-06-14

### Added

- Songwriter credits — displayed below lyrics when available from Spicy Lyrics API
- Skeleton shimmer loading animation — dynamic bars with gradient fade, matches lyrics font size

### Improved

- Skeleton bars use `rem` units to scale with lyrics font size
- Skeleton gradient fades top and bottom to blend smoothly into the card

---

## [v1.0.1.1.111.111] - 2026-06-13

### Added

- Development mode badge — small toast notification appears on startup when running `npm run dev`, auto-closes after 3 seconds

### Fixed

- Scrollbar track now hidden by default, only visible on card hover
- Scrollbar thumb only visible on card hover — no more showing during auto-scroll
- Scrollbar compatibility with Spicy Lyrics extension — scoped all scrollbar rules under `#SpicyCard-CardView` to win CSS specificity battle against Spicy Lyrics global overrides
- Last lyrics line getting chopped by bottom mask gradient — added scroll padding so content sits above the fade zone
- Card content overflowing past bottom edge — added `overflow: hidden`
- Horizontal scrollbar track hidden
- Scrollbar thumb given `min-height: 80px` for better usability on short lyrics
- NPV Ambience compatibility — boosted z-index on card and scrollbar to render above dynamic background overlays

### Improved

- Scrollbar track background fades in/out smoothly on hover instead of instantly appearing

---

## [v1.0.1.1.111.1] - 2026-05-09

### Fixed

- Lyrics text getting chopped/cut off during scale animations — added proper padding and margin compensation to prevent clipping

### Improved

- Code cleanup: removed unused `Maid` import and `PlaybarDetailsHidden` field from Store type
- Removed debug console.log from `adaptLyrics.ts` that was firing on every song change

---

## [v1.0.1.1.111] - 2026-05-09

### Added

- Romanization support for Japanese, Korean, and Chinese — yes, actually working this time. Kuroshiro, aromanize, and pinyin loaded in the background so the toggle is ready before you even think about pressing it.
- Romanization toggle in the expanded lyrics header — only appears when the song actually has CJK lyrics, because why show it otherwise.
- Lyrics always start in original mode on track change. No more being stuck reading romanized Mandarin you didn't ask for.

### Fixed

- Lyrics not showing on first load — `songchange` was firing too early and `waitForSpicetify` was lying about being ready. Both fixed.
- Pinyin clipping the text because romanized characters are longer than CJK. Font scales down automatically now.
- Romanization state resetting on track change — it does now, intentionally.

### Credits

- Romanization powered by Spicy Lyrics CDN (pkgs.spikerko.org) — Kuroshiro + Kuromoji for Japanese, aromanize for Korean, pinyin for Chinese; all running client-side before you even touch the toggle.

---

## [v1.0.1.1.1] - 2026-05-05

### Fixed

- Card no longer silently disappears when a track has no lyrics — now shows a "No lyrics available" message in the sidebar instead

---

## [v1.0.1.1] - 2026-05-04

### Changed

- Switched lyrics font to `SpicyLyrics` (loaded from `fonts.spikerko.org`) for a consistent look with Spicy Lyrics

### Fixed

- "Show lyrics" button rendering with a white background due to Spotify's global button CSS overrides
- Close (×) button rendering as a broken image box instead of the SVG icon
- Button styles now applied via inline `setProperty` with `!important` to reliably override Spotify's stylesheet

### Internal

- Added proper attribution in `README.md` for Beautiful Lyrics (SoCalifornian) and Spicy Lyrics (Spikerko, AGPL-3.0)

---

## [v1.0.1] - Initial release

- Synced lyrics card view in the Spotify right sidebar
- Line-by-line lyrics support
- Static lyrics fallback
- ~~Romanization support for Japanese, Korean, and Chinese~~ ~~(not working)~~
- Powered by the Spicy Lyrics API

