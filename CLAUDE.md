# CLAUDE.md

Unofficial TorBox desktop client. `PLAN.md` is the spec; `design/mockup-downloads.html` is the visual source of truth for the Downloads screen.

## Stack

- Tauri 2 (Rust) in `src-tauri/`. Frameless transparent window with native Windows blur (`windowEffects` in `tauri.conf.json`).
- React 19 + TypeScript + Vite in `src/`, zustand for state.
- JetBrains Mono bundled in `src/assets/fonts/` with its OFL license. No remote fonts or content.

## Commands

- `npm install` once.
- `npm run tauri dev` runs the app with hot reload.
- `npm run build` builds the frontend only (type check + Vite).
- `cargo build --manifest-path src-tauri/Cargo.toml` builds the Rust side only.
- `cargo test --manifest-path src-tauri/Cargo.toml` runs the Rust tests: magnet hash parsing, the sign-in page check, API data parsing, no redirects on the API client, the path sanitizer (device names, the UTF-16 length cap, a junction out of the download folder), settings limits and concurrent saves, segment splitting and sidecar checks, and downloader tests against a local HTTP server on 127.0.0.1 (multi-connection, pause and resume, resume after a restart, changed validator before and during a download, changed total, malformed sidecar, no range support, expired link, repeated failures, the global cap, no overwrite, names that differ only by case, a file named like a part file, remove leaving other jobs' files, no redirect off https, pause and remove during a hanging link request). Also the settings round-trip with missing and unknown fields, the journal saved in `state.json` and links scrubbed from its lines, the tray tooltip and which download changes give a notification, and the magnet handler (which launch arguments count as a magnet, which previous handler is kept and given back, the exe read from an open command). Their files go to the OS temp folder and are removed afterwards. No test touches the registry.
- `npm run tauri build` makes the NSIS setup exe (per-user, no admin) in `src-tauri/target/release/bundle/nsis/`; the bare `src-tauri/target/release/torbox-client.exe` is the portable build. `npx tauri build --no-bundle` builds only the exe. Real releases come only from `.github/workflows/release.yml` on a `v<version>` tag (it checks the tag against `tauri.conf.json`, runs the Rust tests, and attaches both exes to a draft release), because Rust binaries embed the build machine's paths.
- To run a second copy next to another checkout (Vite needs a free port) and keep it on the sample data, away from the stored key and the API: `npx tauri dev --config '{"build":{"devUrl":"http://localhost:1421/?sample","beforeDevCommand":"npm run dev -- --port 1421"}}'`. PowerShell strips the inner quotes, so there put the JSON in a file and pass its path to `--config`. Adding `"identifier":"app.torboxclient.<something>"` to that JSON also gives the copy its own settings folder and its own single-instance lock, so it never hands its launches to the other copy; delete `%APPDATA%\<identifier>` and `%LOCALAPPDATA%\<identifier>` afterwards.

## Layout

- `src/theme/tokens.css`: color tokens, glass panel, buttons, inputs.
- `src/components/`: Tile, TopBar, Mascot, PromptTile, QueueRow, FilesTile, Journal, AsciiBar, Wallpaper, Intro.
- `src/components/Intro.tsx` + the `intro-*` keyframes at the end of `tokens.css`: the startup lockup (PLAN.md section 5). The store field `intro` (`playing`, `leaving`, `off`) drives it; any click or key skips it. The window opens hidden at 520x320 (`tauri.conf.json`), `src/window.ts` shows it and grows it to 1280x800 (min 1000x640) when the intro ends, or right away when the intro is off.
- `src/screens/`: Downloads, Add, Cloud, Settings, SignIn.
- `src-tauri/src/`: `api.rs` (TorBox client, typed models, `ApiError`), `auth.rs` (keyring storage, sign-in page check), `magnet.rs` (info hash from hex or base32), `commands.rs` (what the UI calls), `state.rs` (shared state: http client, device sign-in, downloader, settings, picks, journal), `downloader.rs` (ranged downloads, `.part` + `.part.json` sidecar, pause, resume, retries, global cap; the link source is a closure so tests swap in a local server), `paths.rs` (torrent file names to safe paths), `settings.rs` (`settings.json` and `state.json` in the app config folder; `look` holds the wallpaper, effect, blur, dim, theme, accent, kaomoji and intro values the UI owns), `handler.rs` (the magnet: link handler: launch argument check, registration through the deep-link plugin plus the app's own default-apps capabilities, putting the previous handler back on turn-off, and at start, while the switch is on, pointing the registration at this exe when the registered exe is gone; a registered exe that still exists, such as the setup build next to a portable one, is left alone), `tray.rs` (tray icon and menu, closing to the tray while something downloads, notifications for a torrent whose files are all saved or a file that failed, skipped while the window is in front). `lib.rs` registers the single-instance plugin first (a second launch focuses the window and sends a checked magnet as the `magnet` event), turns downloader events into the `dl-progress` and `journal` UI events and notifications, keeps the tray tooltip on the total speed, and saves `state.json` (downloads, picks, today's bytes and the last 200 journal lines) on changes and at exit.
- Magnet schemes are deliberately not listed in the deep-link config in `tauri.conf.json`: listed schemes are registered by the installer, and the handler must stay off until the Settings switch turns it on. The plugin's own `unregister` deletes the whole `magnet` key, so `handler.rs` restores values instead.
- The wallpaper image is copied to `<app data>\wallpaper\`, the only folder in the asset protocol scope (`tauri.conf.json`), and shown with `convertFileSrc`.
- `src/look.ts`: the two themes (Tokyo Night and Catppuccin Mocha fill the same token names), the accents, the native effect, and loading and saving the look. `main.tsx` waits for it before the first render, so the intro switch and theme are right from the first frame. Components use `var(--token)` and `color-mix()` on tokens for transparent shades, never a literal color a theme or accent should change (the drawn scene keeps its own colors).
- `src/api.ts`: `call()` wraps every API command (api light, 429 back-off, 401 goes to sign-in), the polling loop, and `useData()`, which gives screens either the fixtures or the account data in the fixture shapes.
- `src/downloads.ts`: the local side: loads and follows downloads, journal, picks and the download folder; `getFiles` (Rust asks in a system dialog about files TorBox flags infected), `pickLater` ("get when ready"), `checkPicks` (run after each poll), pause, resume, open, remove.
- `src/status.ts`: `status(key, kaomoji, n)` returns `{ kao, text }`; `kao` is empty when kaomoji are off.
- `src/format.ts`: size and eta formatting.
- `src/fixtures/`: hand-written fake data. Free-licensed titles only, fake ids and hashes.
- Settings has a "replay intro" button. The URL switch `?screen=<name>` in `src/store/store.ts` (it also skips the intro) helps take screenshots in a plain browser (`npm run dev`, then open http://localhost:1420). `?sample` keeps the app window on the sample data and skips the key check; signing in from Settings, account, switches to the account.
- `src-tauri/icons/tray.png` is rendered from `tray-source.svg` with `npx tauri icon src-tauri/icons/tray-source.svg -o <temp folder> -p 32` (copy the 32x32 png).
- `src-tauri/capabilities/default.json`: only the window calls the UI uses. The deep-link plugin's own commands are not allowed; the UI goes through `set_magnet_handler`.

## Rules

- The repo will be public: no real names, emails, usernames, account ids or machine paths anywhere, including commit messages. No `author(s)` fields.
- Commit messages are plain descriptions, with no tool or co-author trailers.
- Single spaces in code, no column alignment padding.
- Never log or print the API key or any URL. The key and the device code stay in Rust; no command returns them. Every reqwest error goes through `From<reqwest::Error>` in `api.rs`, which calls `.without_url()`. Download links (`requestdl`) go from the link closure in `lib.rs` straight into the downloader; the sidecar, the journal and events never hold one.
- Write all code, UI text and art here; other clients are for reading only.
- Update this file and `README.md` when run or build commands change.
