# TorBox Client

Unofficial client, not affiliated with TorBox.

A Windows desktop app that sends magnet links and .torrent files to [TorBox](https://torbox.app), a cloud torrent service, then downloads the finished files to your PC over fast multi-connection HTTP. TorBox does the peer-to-peer part in its cloud; this app never joins a swarm. The look is frosted glass over a drawn wallpaper, terminal styling, and a small ASCII cat called hako.

Status: early. The current build shows the interface with made-up sample data. It does not talk to TorBox yet. A temporary review panel (F2 shows or hides it) switches the wallpaper mode, the native blur effect, the mascot state and the kaomoji, and replays the startup intro.

## Run from source

Needs Windows 11, [Node.js](https://nodejs.org) LTS with npm, [Rust](https://rustup.rs) stable, and the WebView2 runtime (already part of Windows 11).

```
npm install
npm run tauri dev
```

Build an installer:

```
npm run tauri build
```

The installers land in `src-tauri/target/release/bundle/`. Builds are unsigned, so Windows SmartScreen warns the first time you run one: the app has no paid code-signing certificate yet.

## Privacy

The app has no telemetry, analytics, crash reporting, or update checks. Settings and download state stay on your machine. When sign-in is added, your API key will be kept only in the Windows credential store.

## License

Source-available, free for noncommercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE). The bundled JetBrains Mono font is under the SIL Open Font License (`src/assets/fonts/OFL.txt`).
