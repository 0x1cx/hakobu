# TorBox Client: Plan and Handoff

Hand this file to the builder and say: "Build this, start at Milestone 0."

## 0. What this is

A desktop app that sends magnets and .torrent files to TorBox (a cloud torrent service), then downloads the finished files to the local PC at full speed. It is not a torrent client: TorBox does the P2P part in its cloud.

The point of the project is the look: frosted glass over an anime-style wallpaper, Arch-rice terminal styling, and an ASCII mascot. It should feel like a tiled Hyprland desktop, not a hacker movie.

The repo will be public and usable by anyone with a TorBox account. Section 11 is binding from the first commit, not only at publish time.

Name: the app ships as "TorBox Client" and says it is unofficial everywhere a person meets it: the first line of the README, the repo description, the installer description, and an about line in Settings ("unofficial client, not affiliated with TorBox"). No TorBox logo or brand assets.

Known risk of the name: TorBox's terms (section 29) keep its trade names to itself and grant no license to use them. If TorBox objects, the display name changes. So the name appears only in display strings and docs. The app identifier stays the same through a rename.

## 1. Decisions already made

- Platform: Windows 11 first. Cross-platform later if it is cheap.
- Shell: Tauri 2.
- Backend: Rust with tokio and reqwest, because downloads must be fast.
- Frontend: React + TypeScript + Vite, zustand for state.
- Look: `design/mockup-downloads.html` is the visual source of truth for the Downloads screen. Open it in a browser. Section 5 lists its values.
- Where the mockup and this plan differ on look, the mockup wins. Where the mockup shows something the API cannot do, this plan wins (section 5 lists those cases).
- NOT wanted: hacker-movie look. No black background with neon green, no scanlines, no glitch effects, no matrix rain.
- Glass has two layers. The window is transparent with native Windows blur behind it (Tauri 2 `windowEffects`). Inside it, an optional wallpaper layer, then tiles with CSS `backdrop-filter` on top.
- The wallpaper setting has three modes: `scene` (the default drawn scene), `image` (the user's own picture), and `none`. With `none`, the blurred desktop shows through the gaps and through the tiles. With the other two, the wallpaper covers the native blur.
- The window has no native title bar. The top bar of the app is the title bar (section 3).
- All configuration lives in the Settings tab only. Nothing on the Downloads screen is a setting.
- License: PolyForm Noncommercial 1.0.0 (section 11).
- Code style: single spaces only. Never pad with extra spaces to align columns or trailing comments.

## 2. TorBox API (checked against the OpenAPI spec)

Source of truth: `https://api.torbox.app/openapi.json`. Re-check it when a call behaves differently from this section.

- Host: `https://api.torbox.app`. All paths below start with `/v1/api`.
- Auth: `Authorization: Bearer <API_KEY>` on everything except `requestdl`, which takes the key as the `token` query parameter, and the two device sign-in calls, which need no auth.
- Every response is `{ success, error, detail, data }`. `error` is a stable code to branch on. `detail` is a user-friendly message and may be shown to the user. Status codes: 401 bad or missing key, 403 plan does not allow it, 429 rate limited, 5xx retry later.
- Rate limits: 300 requests per minute per key. Adding uncached torrents: 60 per hour.

Endpoints used:

| Call | Notes |
|---|---|
| `GET /user/auth/device/start` | No auth. Optional `app` (letters and digits only): the name shown on the approval page. Send `TorBoxClient`. Gives `device_code`, `code` (6 digits), `interval`, `expires_in`, `verification_url`, `verification_url_complete`, `friendly_verification_url`. Valid for 10 minutes. |
| `POST /user/auth/device/token` | No auth. JSON `{ device_code }`. Poll every `interval` seconds. Error `DEVICE_CODE_NOT_USED` means keep waiting. `DEVICE_CODE_USED` and `ITEM_NOT_FOUND` mean start over. Success gives `data.access_token`, which is the user's API key. |
| `GET /user/me` | Validates the key. Gives `plan` (0 free, 1 essential, 2 pro, 3 standard), `premium_expires_at`, `total_downloaded`, `email`. There is no storage-used field. |
| `POST /torrents/createtorrent` | Multipart. Send `magnet` or `file`. Optional `seed` (1 auto, 2 seed, 3 do not seed), `allow_zip`, `name`, `as_queued`, `add_only_if_cached`. Returns `{ hash, torrent_id }`. |
| `GET /torrents/mylist` | Server-side data refreshes only every 600 seconds unless `bypass_cache=true`. Optional `id`, `offset`, `limit`. |
| `GET /torrents/checkcached` | `hash` (comma separated), `format=object` or `list`, `list_files`. |
| `GET /torrents/requestdl` | `token` (the API key), `torrent_id`, `file_id` or `zip_link=true`. `data` is a CDN URL string. A link must be started within about 3 hours. |
| `GET /torrents/requestdl/batch` | Same, with `file_ids`. `data` is a list of `{ file_id, success, url, error }`. Use it when several files are picked. |
| `POST /torrents/controltorrent` | JSON `{ operation, torrent_id }` or `{ operation, all: true }`. Operations: `reannounce`, `delete`, `resume`. There is no pause operation. |

Fields that matter in `mylist`:

- Torrent: `id`, `name`, `hash`, `size`, `progress`, `download_state`, `download_speed`, `eta`, `seeds`, `peers`, `cached`, `download_finished`, `download_present`, `files`.
- File: `id`, `name` (includes the folder path), `short_name`, `size`, `md5`, `infected`, `zipped`.
- A torrent is ready to download when `download_finished` and `download_present` are both true. Do not use `download_state == "completed"` for this; the docs say it is unreliable.
- `download_state` values are qBittorrent states plus `cached`, `paused`, `metaDL`, `stalled (no seeds)`, `uploading`, `checkingResumeData`. Show unknown states as plain text.

TorBox also has a full OAuth server (authorization code with PKCE at `/authorize`, `/token`, `/register`). It is not used: it needs a registered client and a redirect listener, and it returns the same API key the device flow returns.

Not in the spec, so verify during Milestone 3: whether the CDN honors `Range` requests, whether it limits connections per file, and whether it negotiates HTTP/2.

The Rust client is small and hand-written with reqwest and serde. Official SDKs may be read for field names only.

## 3. Architecture

```
design/
  mockup-downloads.html the approved Downloads screen, static, fake data
src-tauri/
  src/
    main.rs entry point
    lib.rs app setup, plugins, command registration
    api.rs TorBox client, typed models
    auth.rs device sign-in, key storage
    downloader.rs ranged multi-connection downloads, resume, speed
    paths.rs turns API file names into safe local paths
    magnet.rs pulls the info hash out of a magnet link
    state.rs shared app state (settings, active jobs, journal)
    commands.rs #[tauri::command] functions the UI calls
    settings.rs load and save settings as JSON in the app config dir
src/
  components/ Tile, TopBar, Mascot, PromptTile, QueueRow, FilesTile, Journal, AsciiBar
  theme/ tokens.css, glass styles
  store/ zustand store
  assets/fonts/ bundled mono font and its license
  fixtures/ fake torrents for Milestone 1 and for screenshots
```

### Window

- `decorations: false`. The top bar is the drag region (`data-tauri-drag-region`), and its three buttons call minimize, toggle maximize, and close. The window capability file allows only those window calls plus start-dragging, internal-toggle-maximize (double-click on the bar), set-effects (the window effect setting), and show and set-shadow (the intro).
- `transparent: true` with a native blur effect set through Tauri 2's built-in `windowEffects` (no extra crate). Mica is the default. Settings offers Mica, Acrylic, and none: Mica only tints with the desktop wallpaper, Acrylic blurs the windows behind and may lag while dragging on some Windows builds. The page background is transparent; only the wallpaper layer and the tiles paint.
- On a system where the effect is not available, fall back to the `scene` wallpaper so the window is never a clear hole.
- Default size 1280x800, minimum 1000x640. The layout is flex and stretches; the left column keeps its 372px width.
- Verify in Milestone 1 on Windows 11: edge resizing, snap by dragging to screen edges, and double-click on the bar to maximize all still work without native decorations.

### Sign-in and the API key

The first-run screen offers two ways in. Both end with the same thing: the user's API key in the OS credential store.

1. Sign in with TorBox (device flow, the default button):
   - Rust calls `device/start`. The UI shows the 6-digit `code` and the `friendly_verification_url`, and a button opens `verification_url_complete` in the default browser.
   - Before opening, check that the URL is `https` and its host is `torbox.app` or a subdomain of it. Refuse anything else.
   - Rust polls `device/token` at `interval` until success or `expires_in` runs out. The screen shows the time left and a cancel button.
   - The `device_code` and the returned key stay in Rust. Only the 6-digit code and the URL reach the webview.
2. Paste an API key: a password-type input, sent once to Rust, checked with `/user/me`, never echoed back.

Rules for the key:

- Stored only in the OS credential store through the `keyring` crate (v4, default features include the Windows store).
- The key never reaches the webview after it is set. Commands expose `sign_in_start`, `sign_in_cancel`, `set_key`, `clear_key`, and `has_key` (boolean). Nothing returns the key.
- `requestdl` puts the key in the URL, and reqwest errors print the URL. Call `.without_url()` on every reqwest error before it is logged, displayed, or returned to the UI.
- Never log a request URL or a CDN URL.
- Sign out clears the stored key. The key itself keeps working until it is reset on the TorBox settings page, and the sign-out dialog says so.

### Polling

Done from the frontend with a timer that calls a `list_torrents` command.

- Any torrent not yet `download_finished`: every 5 seconds with `bypass_cache=true`.
- Everything finished, or window hidden: every 60 seconds without `bypass_cache`.
- Refresh once right after add, delete, or reannounce.
- On 429, back off and honor `Retry-After`.
- The `● api ok` light in the top bar is green after a successful call and red after a failed one, with the API's `detail` as its tooltip.

### Adding torrents

- Magnet: parse the info hash from `xt=urn:btih:` (40 hex characters, or 32 base32 characters converted to hex). Call `checkcached` first to show the cached state before adding.
- .torrent file: no pre-check. Add it, then read `cached` from `mylist`.
- Drag and drop works anywhere in the window. It uses Tauri's drag-drop event, which gives file paths. Rust reads the file. Accept only `.torrent`, 10 MB at most.

### Downloader

Two reqwest clients: one for the API, one for downloads. The download client uses `http1_only()` so that 8 ranges are 8 real TCP connections instead of streams on one HTTP/2 connection, and it never sends the Bearer header to the CDN host.

Per file:

1. Get a link with `requestdl` (or `requestdl/batch`).
2. Probe with `Range: bytes=0-0`. A 206 with `Content-Range` gives the total size. Remember `ETag` or `Last-Modified`. No 206 means single connection and no resume.
3. Create `<name>.part` at full size and `<name>.part.json` holding torrent id, file id, size, validator, and each segment's start, end, and bytes done. The sidecar never holds a URL.
4. Split into segments of at least 8 MiB, up to the connections-per-file setting. Each segment writes at its own offset. Flush the sidecar about once a second.
5. When done, check the size, rename to the final name, delete the sidecar. Never overwrite an existing file: add ` (1)`, ` (2)` to the name.

Rules:

- Global connection cap (default 64, the most the setting allows) shared by all files through one semaphore. Connections per file default 16, also the most allowed. There is no speed limit anywhere. Extra files wait their turn. This is the queue.
- Pause cancels the tasks and keeps `.part` and the sidecar. Pause is local only.
- Resume (also after app restart): read the sidecar, request a fresh link, probe again, and continue only if size and validator match. Otherwise restart the file.
- A segment that gets 401, 403, or 410 requests a fresh link once. Other failures retry 3 times with backoff, then the file is marked failed with a retry button.
- Progress goes to the UI with `app.emit("dl-progress", ...)` about 4 times a second. Speed is a moving average over about 3 seconds.
- Files with `infected: true` are flagged and not downloaded unless the user confirms.
- "Get when ready": picking files on a torrent that TorBox is still fetching stores the picks, and the download starts by itself when the torrent becomes ready. The picks are kept in the app state file so they survive a restart.

### Journal

A list of the last 200 events, kept in memory and shown newest first: time, kind (`add`, `cache`, `done`, `warn`), one line of text. It never holds a URL or the key. It is kept in memory only until Milestone 5, which saves it across restarts.

### Safe paths

File names come from torrents, so they are untrusted input. `paths.rs` must:

- Split the name on `/` and `\`. Drop empty parts, `.`, and `..`.
- Remove `< > : " | ? *` and control characters. Trim trailing dots and spaces.
- Prefix `_` to Windows device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9`, with or without an extension).
- Cut each part to 200 UTF-16 units (the unit NTFS counts), without splitting a character.
- Join under the download folder, then confirm the result is still inside it. Refuse otherwise.

### Magnet link handler

- `tauri-plugin-deep-link` plus `tauri-plugin-single-instance`, so a clicked link goes to the running app instead of starting a second copy.
- Off by default, behind a Settings toggle, because it takes `magnet:` away from any installed torrent client.
- The scheme is not listed in the plugin config: listed schemes are registered by the installer, which would break "off by default". The toggle registers and unregisters at run time, for the exe that is running.
- Turning it on saves the handler that was there before. Turning it off puts that handler back. The plugin's own unregister is not used, because it deletes the whole `magnet` key, another app's handler included.
- Windows does not let an app make itself the default. When another app also claims `magnet:`, the user has to pick TorBox Client under Windows Settings, Default apps. The Settings tile says so and has a button that opens that page.
- A dev build registers the dev exe. Test the handler with a throwaway app identifier and turn it off before closing, or the registration stays behind.

### Wallpaper

- Three modes: `scene`, `image`, `none` (section 1). The default is `scene`.
- `scene` is the sunset from the mockup, kept as an inline SVG component. It is original to this project.
- `none` draws no wallpaper, so the native blur of the desktop is the background. The dim overlay still applies, so text stays readable over a bright desktop.
- A user-chosen image is copied into the app data dir. The asset protocol scope covers only that folder.
- CSP: `default-src 'self'`, plus the asset protocol for images. No remote content, so the font is bundled, not loaded from Google Fonts as the mockup does.

### Tests

Unit tests for the three pieces of real logic: segment splitting, the path sanitizer (traversal, device names, bad characters), and magnet hash parsing (hex and base32). No tests for UI or glue.

## 4. Features

MVP:

1. First-run screen: sign in with TorBox, or paste an API key.
2. Add: paste a magnet in the add bar, drag and drop a .torrent file anywhere, or handle a `magnet:` link.
3. Cached state shown as "instant".
4. Queue with name, size, block progress bar, state, speed, and ETA.
5. File picker for the selected torrent, with "get" and "get when ready".
6. Download to a chosen folder with local pause, resume, and the global connection cap.
7. Remove from TorBox, and optionally delete the local files too. Retry (reannounce) for stalled torrents.
8. Journal panel.
9. Stats box under the mascot.
10. Settings: download folder (default: the OS Downloads folder), connections per file, global connection cap, wallpaper (scene, own image, or none), window effect (mica, acrylic, or none), blur and dim, startup intro toggle, kaomoji toggle, accent color, theme, magnet handler toggle, account (signed-in state, sign in again, sign out; the key is never shown), about line.

Later:

- System tray and notifications
- md5 check after download (the API gives `md5` per file)
- Usenet and web-download tabs
- Add from clipboard

## 5. UI spec

Everything here is read off `design/mockup-downloads.html`. When in doubt, open that file.

### Tokens

```css
:root {
  --bg: #1a1b26;
  --bg-deep: #0f0f1a;
  --text: #c0caf5;
  --muted: #b4bce0;
  --faint: #565f89; /* decoration only, e.g. empty bar blocks */
  --accent: #c4a7ff;
  --on-accent: #1a1b26;
  --pink: #f7a8d0; /* mascot */
  --cyan: #7dcfff;
  --blue: #8fb3ff;
  --green: #9ece6a;
  --yellow: #e0af68;
  --orange: #ff9e64;
  --red: #ff8fa3;
  --line: rgba(192, 202, 245, 0.16);
  --line-soft: rgba(192, 202, 245, 0.08);
  --chip: #24253a;
  --font: 'JetBrains Mono', ui-monospace, Consolas, monospace;
}
.row {
  background: rgba(15, 15, 26, 0.36);
  border: 1px solid var(--line-soft);
  border-radius: 10px;
}
.row.selected {
  background: rgba(196, 167, 255, 0.1);
  border-color: var(--accent);
}
```

- Window background behind the wallpaper: `#16162e`.
- Buttons: 28px tall, 8px radius, 1px `--line` border, transparent background, text labels. `get` and the other main actions are filled with the accent and use `--on-accent` bold text. `rm` has red text.
- Input: background `rgba(15,15,26,.45)`, border `rgba(192,202,245,.18)`, 9px radius.
- Dashed dividers: `rgba(192,202,245,.2)`.
- Accent choices in Settings: `#c4a7ff`, `#f7a8d0`, `#7dcfff`, `#9ece6a`.
- Second theme in Settings: Catppuccin Mocha (base `#1e1e2e`, text `#cdd6f4`, mauve `#cba6f7`, pink `#f5c2e7`, blue `#89b4fa`, green `#a6e3a1`, red `#f38ba8`) mapped onto the same token names.

### Glass panel

```css
background: rgba(26,27,38,.64);
backdrop-filter: blur(20px) saturate(150%);
border: 1px solid rgba(192,202,245,.16);
border-radius: 14px;
box-shadow: 0 10px 30px rgba(10,10,25,.4), inset 0 1px 0 rgba(255,255,255,.07);
```

- The blur slider in Settings changes the 20px. It has no effect on the native blur, whose strength Windows fixes. The dim slider changes the alpha of the overlay between wallpaper and panels (default `rgba(15,15,26,.3)`).
- Each panel has a small tag sitting on its top border, 16px from the left: 20px tall, 6px radius, tag background, 11.5px accent text. Tags: `hako@torbox`, `files · <torrent name>`, `queue · <count>`, `journal`.

### Type

- JetBrains Mono 400 and 700, bundled with its OFL license file. Base size 12.5px, line height 1.45.
- Icons are inline stroke SVGs (nav, window buttons). No icon font.
- Check in Milestone 1 that the bundled font has every glyph used in aligned places: `█ ░ ↓ → ✓ ● ❯ ·`. Swap any missing glyph for one the font has.
- Kaomoji use fallback fonts and have odd widths, so they appear only in free-flowing status text, never inside a bar or a column that must line up.

### Layout (Downloads screen)

14px padding around the window, 12px gaps between panels.

- Top bar, 44px, glass:
  - Left: four nav buttons (downloads, add, cloud, settings), 30px tall, 9px radius, icon plus label. The active one is filled with the accent.
  - Center: `torbox-client · <tab name>`.
  - Right: total speed in cyan (`↓ 52.4 MB/s`), the api light, then minimize, maximize, close.
- Left column, 372px:
  - Mascot panel: the mascot, a status line (`[ state ] kaomoji message`), a dashed divider, the stats box, and a row of eight color swatches.
  - Files panel for the selected torrent: one line per file with a `[x]` or `[ ]` checkbox button, name, size. At the bottom: the destination folder (`→ <path>`), then `N of M files · size` and the action button. The button reads `get` when the torrent is ready and `get when ready` while TorBox is still fetching.
- Right column:
  - Add bar: prompt `hako ~ ❯`, the magnet input (placeholder "paste a magnet link, or drop a .torrent anywhere"), and the `send to torbox` button.
  - Queue panel: rows, then a footer with `N items · total size` and the legend `↓ saving · ~ fetching · * cached · ✓ done · ! error`.
  - Journal panel: the four newest journal lines in three columns (time, kind, text).

### Queue rows

Each row: a state glyph, the name in bold with the size on the right, a second line with a 20-cell bar (`█` filled, `░` empty), the percent, details in muted text, then the state text. Buttons on the right.

| State | Glyph | Color | Second line | Buttons |
|---|---|---|---|---|
| saving to disk | `↓` | cyan | percent, speed, eta | pause, rm |
| paused (local) | `↓` | muted | percent, "paused" | resume, rm |
| torbox is fetching | `~` | yellow | percent, seeds, cloud eta | rm |
| cached / ready | `*` | accent | full bar, "cached", "ready on torbox" | get, rm |
| done | `✓` | green | 100%, "saved N min ago" | open, rm |
| error | `!` | red | percent, reason | retry, rm |

- `open` shows the file in the system file manager.
- `retry` reannounces a stalled torrent, or restarts a failed local download.
- `rm` asks first, and offers to delete the local files too.

### Stats box

Label in cyan, value in text color:

- `plan`: plan name from `/user/me`
- `expires`: days until `premium_expires_at`
- `cloud`: the sum of `size` over `mylist`, shown as "N GB on torbox"
- `active`: counts of saving and fetching items
- `today`: bytes saved to disk since local midnight
- `shell`: `tauri 2 + rust`

Never show the account email.

### Where the mockup is not followed

- The mockup shows `pause` on the fetching row. TorBox has no pause operation, so fetching rows have no pause button.
- The mockup loads its font from Google Fonts. The app bundles it.
- The mockup shows a fixed 1280x800 frame. The app stretches.

### Screens without a mockup

Add, Cloud, Settings, and the first-run sign-in screen have no mockup. Design them in the same style in Milestone 1 and show them for review before building behavior. Starting points:

- Add: a larger form of the add bar. Several magnets at once, a .torrent drop zone, and the `seed` and `allow_zip` options.
- Cloud: everything on the TorBox account (name, size, added date, cached or not), with `get` and `rm`. The Downloads queue shows only items still fetching plus items with a local download (active, paused, failed, or done today).
- Settings: one panel per group, in the order of feature 10 in section 4.
- Sign-in: the mascot, the `sign in with torbox` button, and a smaller "paste an API key instead" link.

### Startup intro

A short lockup shown once per app start, before the tiles appear. During the intro only a small rounded opening, about 520x320 in the middle of the window, is painted, like a splash; the rest of the window is clear. When the intro ends the opening grows to the whole window and the tiles fade in. The real window never changes size: resizing it every frame stutters, so the growth is a CSS `clip-path` transition on the page. The native blur and the window shadow cover the whole window, so both are off until the opening has finished growing. With the intro off, the window opens normally. Built with CSS transforms and opacity only. No library, no sound. All motion uses a quintic ease-out.

| Time from start | What happens |
|---|---|
| 0 to 0.95 s | hako (idle face) fades in, scales from 0.90 to 1, and rises 8px into place. |
| 1.08 to 1.93 s | hako slides left to make room for the name. |
| 1.28 to about 2.1 s | The name `torbox-client` comes in one letter at a time. Each letter takes 0.34 s, starts 0.04 s after the one before, fans out from a bunched-up position to its place, and rises 6px. Letters glide; they are not typed. |
| 1.9 to 2.3 s | A thin accent underline grows under the name, then fades. |
| to 2.65 s | Everything holds still. hako blinks once. |
| 2.65 to 3.25 s | The lockup fades out and rises another 8px. |
| from 2.98 s | The tiles fade in, overlapping the end of the exit. |

- Any click or key press skips straight to the tiles.
- Skipped entirely when the Settings toggle is off or the system asks for reduced motion.
- The window buttons and drag region work during the intro.
- On first run the intro leads into the sign-in screen instead of the tiles.

### Animation (subtle only)

- Soft hover glow, smooth progress transitions, and a gentle mascot face swap.
- Nothing flashy, no typewriter text, no flicker.

## 6. Mascot: hako

A cat peeking out of a box labeled `t o r b o x`. She is original to this project. Do not swap her for, or restyle her after, any existing character or brand figure.

Base frame (the idle state):

```
      /\     /\
     /  \___/  \
    (   o   o   )
    (     w     )
 .--(")-------(")--.
 |   t o r b o x   |
 |     [ ... ]     |
 '-----------------'
```

Rendered at 13px, line height 1.2, pink, with `text-shadow: 0 0 14px rgba(247,168,208,.45)`.

Only four things change between states: the two eyes, the mouth, the tag on the box, and an optional mark after the ears on line 1. The body never changes.

| State | Eyes | Mouth | Box tag | After the ears |
|---|---|---|---|---|
| idle | `o` `o` | `w` | `[ ... ]` | |
| downloading | `>` `<` | `w` | `[ >>> ]` | |
| done | `^` `^` | `v` | `[ ok! ]` | two spaces then `*` |
| error | `;` `;` | `~` | `[ ?!? ]` | |
| sleeping | `-` `-` | `.` | `[ zzz ]` | two spaces then `z Z` |

- Idle blinks now and then by swapping its eyes to `-` `-` for a moment. Other states hold one frame.
- Sleeping starts after 5 minutes with nothing active.

## 7. Kaomoji (toggle in Settings, default on)

When ON, status messages get kaomoji. When OFF, the same messages are plain text.

| Key | Kaomoji | Text |
|---|---|---|
| idle | `( ˘ω˘ )` | waiting for magnets |
| downloading (mascot line) | `(๑>ᴗ<๑)` | nom nom, N files |
| saving (row) | `(๑>ᴗ<๑)` | saving to disk |
| fetching | `(・ω・)ゞ` | torbox is fetching |
| cached | `(ﾉ´ヮ´)ﾉ*:･ﾟ✧` | instant |
| done (row) | `(ノ◕ヮ◕)ノ*:・゚✧` | all done |
| done (mascot line) | `(ノ◕ヮ◕)ノ` | all done |
| error | `(╥﹏╥)` | something broke |
| sleeping | `(－ω－)` | nothing to do, zzz |

One `status(messageKey)` function returns the text with or without the kaomoji, so the toggle changes one place.

## 8. Milestones

0. Repo: `git init` is done and holds this plan and the mockup. Add `.gitignore`, `README.md`, `LICENSE`, `CLAUDE.md`, and a Tauri 2 + React + TS scaffold that builds. Section 11 rules apply to every commit.
1. Look: the Downloads screen built to match the mockup, from fixture data, in the frameless transparent window with native blur and working window buttons. A temporary switch shows the three wallpaper modes. Static designs for Add, Cloud, Settings, and sign-in. No API calls. Stop here for review of the look.
2. The startup intro first (look only, shown for review). Then API: sign-in (device flow and pasted key), queue from `mylist`, add by magnet and by .torrent, cached state, remove, retry, stats box.
3. Downloader: first verify CDN range and connection behavior with one real file, then build ranged downloads, sidecar resume, pause, global cap, file picker, get when ready, journal, safe paths, and the three unit tests.
4. Settings, kaomoji toggle, accent and theme, wallpaper picker, and the magnet handler.
5. Polish: tray, notifications, and the journal saved across restarts. Then the release workflow (setup and portable builds, with the portable magnet handler check) and the pre-publish checklist in section 11.

## 9. Defaults the builder can assume

- Windows 11, Tauri 2, Rust stable, Node LTS, npm.
- Default theme: Tokyo Night as tuned in the mockup (the tokens in section 5), accent `#c4a7ff`. Connections per file: 16. Global cap: 64. Kaomoji on.
- If something is unclear, pick a sensible default, say what it was, and keep going instead of asking.

## 10. Rules for the builder

- Do not start the API or downloader until the look from Milestone 1 is approved.
- Never log or print the API key or any URL.
- Keep code simple. No unrequested abstractions.
- Single spaces in code. No column alignment padding.
- Write files straight into the repo. After each milestone, give 2-3 lines on how to run and test it.
- Update `README.md` and `CLAUDE.md` when build or run commands change.
- Write all code, UI text, and art for this project. Other clients and SDKs are for reading only.

## 11. Public repository rules

The whole git history becomes public, so these apply to every commit.

Nothing personal, anywhere:

- No real names, emails, usernames, account ids, or machine paths in code, comments, docs, configs, test data, mockups, or commit messages.
- No `authors` field in `Cargo.toml`, no `author` in `package.json`.
- App identifier is neutral: `app.torboxclient.desktop`. Product name: `TorBox Client`. Fix the identifier before the first release, because changing it later moves the app data folder.
- Commits use a GitHub noreply email. Commit messages are plain, with no tool or co-author trailers.
- No notes about who decided what. Comments explain the code only.

No secrets, by construction:

- The API key lives only in the OS credential store. There is no `.env` file and no config file that can hold it.
- No captured API responses in the repo. Fixtures are hand-written with fake ids and hashes, and use freely licensed titles like the ones in the mockup.
- `.gitignore` covers `node_modules`, `dist`, `target`, `src-tauri/gen`, `.env*`, `*.part`, `*.part.json`, logs, editor folders, and local AI-tool settings.
- Turn on GitHub secret scanning and push protection for the repo.

License:

- PolyForm Noncommercial 1.0.0. Anyone may use, copy, change, and share the code for noncommercial purposes. Nobody may sell it or use it to make money. No warranty.
- `LICENSE` holds the official text, fetched unchanged from `https://polyformproject.org/licenses/noncommercial/1.0.0`, with one line above it: `Required Notice: Copyright (c) 2026 torbox-client contributors`. No personal name.
- `package.json` and `Cargo.toml` use the SPDX id `PolyForm-Noncommercial-1.0.0`.
- The README says "source-available, free for noncommercial use" and does not call the project open source, because this license is not an OSI open-source license.
- The bundled font keeps its own license file.

Release binaries:

- Each release ships two files: the NSIS setup `.exe` and the bare app `.exe` as a portable build. No MSI: set the bundle targets to `nsis` only.
- Before the first release, verify the magnet link handler on the portable build: turning the toggle on registers the app at the path it is run from, a clicked link reaches the running app, moving or deleting the portable file leaves no broken handler behind once the toggle is turned off, and the setup build and the portable build do not fight over the registration when both are present.

- Rust binaries embed build-machine paths, which include the Windows user name. Release builds are made only by GitHub Actions on a version tag, never uploaded from a local machine.
- Builds are unsigned at first. The README says Windows SmartScreen will warn, and why.
- No auto-updater.

Docs and assets:

- `README.md`: first line says it is an unofficial client, not affiliated with TorBox. Then what it is, a screenshot, install, how to sign in, build from source, the license in one sentence, and a note that the key stays in the local credential store.
- Screenshots come from the fixture data only: no real torrent names, no account details.
- No third-party artwork. The mascot and the default wallpaper are original.
- "TorBox" is used as a name only. No TorBox logo or brand assets.

Privacy of the people who use the app:

- No telemetry, analytics, crash reporting, or update checks.
- The app connects only to `api.torbox.app` and the TorBox CDN hosts that `requestdl` returns. Sign-in opens one `torbox.app` page in the user's own browser. The app does not send the optional `user_ip` parameter.
- Settings, the wallpaper copy, and download state stay on the local machine. The README says this in plain words.

Works for people other than the author:

- No hard-coded folders. Paths come from the Tauri path API.
- Free-plan accounts and 403 responses show the API's `detail` message instead of failing silently.

Pre-publish checklist (run before the first push and before making the repo public):

1. Search the whole history for the author's names, usernames, emails, and drive paths: `git log -p --all | grep -n -i -E "<terms>"` returns nothing.
2. `git log --format="%an %ae" | sort -u` shows only the noreply identity.
3. Search for key-shaped strings and for `token=` in tracked files.
4. Build from a fresh clone and run it with no key set.
5. The repo is created private. Pushing it and switching it to public each need the owner's explicit go-ahead.
