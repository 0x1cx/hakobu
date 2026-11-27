# TorBox Client

Unofficial client, not affiliated with TorBox.

A Windows desktop app that sends magnet links and .torrent files to [TorBox](https://torbox.app), a cloud torrent service, then downloads the finished files to your PC over fast multi-connection HTTP. TorBox does the peer-to-peer part in its cloud; this app never joins a swarm. The look is frosted glass over a drawn wallpaper, terminal styling, and a small ASCII cat called hako.

Status: early. You can sign in, add magnets and .torrent files, see what TorBox is fetching and what is on your account, remove items, retry stalled ones, and download files to your PC with several connections per file, pause, resume (also after a restart), and "get when ready" for torrents TorBox is still fetching. Every setting is saved: download folder, connections, wallpaper (the drawn scene, your own image, or none), window effect, glass blur and dim, two themes with four accent colors, kaomoji and the startup intro. The app can also open `magnet:` links you click in the browser (off by default, see below). A temporary "preview" group switches between made-up sample data and your account.

## Magnet links

Turn on "open magnet: links in this app" under Settings. A clicked magnet link then opens the app (or brings the running one to the front) and puts the link in the add bar; nothing is sent until you press "send to torbox". If another torrent app already handles magnet links, Windows may keep opening that one until you pick TorBox Client for "MAGNET" under Settings > Apps > Default apps (the "windows default apps" button goes there). Turning the switch off removes the app's registration and gives the links back to the app that had them before.

## Sign in

On first start the app asks you to connect your TorBox account. "sign in with torbox" shows a 6-digit code: open the page in your browser, log in to TorBox and enter the code. Or paste an API key from your TorBox settings. Either way the key is stored only in the Windows credential store, never in a file.

## Run from source

Needs Windows 11, [Node.js](https://nodejs.org) LTS with npm, [Rust](https://rustup.rs) stable, and the WebView2 runtime (already part of Windows 11).

```
npm install
npm run tauri dev
```

Run the tests:

```
cargo test --manifest-path src-tauri/Cargo.toml
```

Build an installer:

```
npm run tauri build
```

The installers land in `src-tauri/target/release/bundle/`. Builds are unsigned, so Windows SmartScreen warns the first time you run one: the app has no paid code-signing certificate yet.

## Privacy

The app has no telemetry, analytics, crash reporting, or update checks. Settings, the copy of a wallpaper image you pick, and download state stay on your machine. Your API key is kept only in the Windows credential store. The app talks only to api.torbox.app and the TorBox download servers it is sent to, and sign-in opens one torbox.app page in your own browser.

## License

Source-available, free for noncommercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE). The bundled JetBrains Mono font is under the SIL Open Font License (`src/assets/fonts/OFL.txt`).
