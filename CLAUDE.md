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
- `npm run tauri build` makes release installers.

## Layout

- `src/theme/tokens.css`: color tokens, glass panel, buttons, inputs.
- `src/components/`: Tile, TopBar, Mascot, PromptTile, QueueRow, FilesTile, Journal, AsciiBar, Wallpaper, Intro.
- `src/components/Intro.tsx` + the `intro-*` keyframes at the end of `tokens.css`: the startup lockup (PLAN.md section 5). The store field `intro` (`playing`, `leaving`, `off`) drives it; any click or key skips it.
- `src/screens/`: Downloads, Add, Cloud, Settings, SignIn.
- `src/status.ts`: `status(key, kaomoji, n)` returns `{ kao, text }`; `kao` is empty when kaomoji are off.
- `src/format.ts`: size and eta formatting.
- `src/fixtures/`: hand-written fake data. Free-licensed titles only, fake ids and hashes.
- `src/components/ReviewPanel.tsx`: temporary review switches (wallpaper, mascot, kaomoji, native effect). F2 toggles it; it also has "replay intro". URL switches `?screen=<name>&review=0` (a `screen` switch also skips the intro) in `src/store/store.ts` help take screenshots in a plain browser (`npm run dev`, then open http://localhost:1420). Remove all of it once the look is approved.
- `src-tauri/capabilities/default.json`: only the window calls the UI uses.

## Rules

- The repo will be public: no real names, emails, usernames, account ids or machine paths anywhere, including commit messages. No `author(s)` fields.
- Commit messages are plain descriptions, with no tool or co-author trailers.
- Single spaces in code, no column alignment padding.
- Never log or print the API key or any URL.
- Write all code, UI text and art here; other clients are for reading only.
- Update this file and `README.md` when run or build commands change.
