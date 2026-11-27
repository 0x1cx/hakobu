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
- `cargo test --manifest-path src-tauri/Cargo.toml` runs the Rust tests: magnet hash parsing, the sign-in page check, API data parsing, no redirects on the API client, the path sanitizer (device names, the UTF-16 length cap, a junction out of the download folder), settings limits and concurrent saves, segment splitting and sidecar checks, and downloader tests against a local HTTP server on 127.0.0.1 (multi-connection, pause and resume, resume after a restart, changed validator before and during a download, changed total, malformed sidecar, no range support, expired link, repeated failures, the global cap, no overwrite, names that differ only by case, a file named like a part file, remove leaving other jobs' files, no redirect off https, pause and remove during a hanging link request). Their files go to the OS temp folder and are removed afterwards.
- `npm run tauri build` makes release installers.
- To run a second copy next to another checkout (Vite needs a free port) and keep it on the sample data, away from the stored key and the API: `npx tauri dev --config '{"build":{"devUrl":"http://localhost:1421/?sample","beforeDevCommand":"npm run dev -- --port 1421"}}'`.

## Layout

- `src/theme/tokens.css`: color tokens, glass panel, buttons, inputs.
- `src/components/`: Tile, TopBar, Mascot, PromptTile, QueueRow, FilesTile, Journal, AsciiBar, Wallpaper, Intro.
- `src/components/Intro.tsx` + the `intro-*` keyframes at the end of `tokens.css`: the startup lockup (PLAN.md section 5). The store field `intro` (`playing`, `leaving`, `off`) drives it; any click or key skips it. The window opens hidden at 520x320 (`tauri.conf.json`), `src/window.ts` shows it and grows it to 1280x800 (min 1000x640) when the intro ends, or right away when the intro is off.
- `src/screens/`: Downloads, Add, Cloud, Settings, SignIn.
- `src-tauri/src/`: `api.rs` (TorBox client, typed models, `ApiError`), `auth.rs` (keyring storage, sign-in page check), `magnet.rs` (info hash from hex or base32), `commands.rs` (what the UI calls), `state.rs` (shared state: http client, device sign-in, downloader, settings, picks, journal), `downloader.rs` (ranged downloads, `.part` + `.part.json` sidecar, pause, resume, retries, global cap; the link source is a closure so tests swap in a local server), `paths.rs` (torrent file names to safe paths), `settings.rs` (`settings.json` and `state.json` in the app config folder). `lib.rs` turns downloader events into the `dl-progress` and `journal` UI events and saves `state.json` on changes.
- `src/api.ts`: `call()` wraps every API command (api light, 429 back-off, 401 goes to sign-in), the polling loop, and `useData()`, which gives screens either the fixtures or the account data in the fixture shapes.
- `src/downloads.ts`: the local side: loads and follows downloads, journal, picks and the download folder; `getFiles` (Rust asks in a system dialog about files TorBox flags infected), `pickLater` ("get when ready"), `checkPicks` (run after each poll), pause, resume, open, remove.
- `src/status.ts`: `status(key, kaomoji, n)` returns `{ kao, text }`; `kao` is empty when kaomoji are off.
- `src/format.ts`: size and eta formatting.
- `src/fixtures/`: hand-written fake data. Free-licensed titles only, fake ids and hashes.
- Settings has a temporary "preview" group (sample data or the account, fixed mascot face) and a "replay intro" button. The URL switch `?screen=<name>` in `src/store/store.ts` (it also skips the intro) helps take screenshots in a plain browser (`npm run dev`, then open http://localhost:1420). `?sample` keeps the app window on the sample data and skips the key check. Remove the preview group once the look is approved.
- `src-tauri/capabilities/default.json`: only the window calls the UI uses.

## Rules

- The repo will be public: no real names, emails, usernames, account ids or machine paths anywhere, including commit messages. No `author(s)` fields.
- Commit messages are plain descriptions, with no tool or co-author trailers.
- Single spaces in code, no column alignment padding.
- Never log or print the API key or any URL. The key and the device code stay in Rust; no command returns them. Every reqwest error goes through `From<reqwest::Error>` in `api.rs`, which calls `.without_url()`. Download links (`requestdl`) go from the link closure in `lib.rs` straight into the downloader; the sidecar, the journal and events never hold one.
- Write all code, UI text and art here; other clients are for reading only.
- Update this file and `README.md` when run or build commands change.
