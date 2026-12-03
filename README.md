# hakobu

Unofficial client, not affiliated with TorBox.

A Windows desktop app that sends magnet links and .torrent files to [TorBox](https://torbox.app), a cloud torrent service, then downloads the finished files to your PC over fast multi-connection HTTP. TorBox does the peer-to-peer part in its cloud; this app never joins a swarm. The look is frosted glass over a drawn wallpaper, terminal styling, and a small ASCII cat called hako.

![The downloads screen, shown with sample data](design/screenshot-downloads.png)

Status: early. You can sign in, add magnets and .torrent files, see what TorBox is fetching and what is on your account, remove items, retry stalled ones, and download files to your PC with several connections per file, pause, resume (also after a restart), and "get when ready" for torrents TorBox is still fetching. Every setting is saved: download folder, connections, wallpaper (the drawn scene, your own image, or none), window effect, glass blur and dim (with a button that resets the look), 25 dark themes, an accent from the theme or any color, kaomoji, the startup intro, closing to the tray and notifications. The app can also open `magnet:` links you click in the browser (off by default, see below). The journal keeps its last 200 lines across restarts. The app updates itself from the GitHub releases.

## Install

Unofficial client, not affiliated with TorBox.

Get the newest version from the [latest release](../../releases/latest). Each release has two files:

- `hakobu_<version>_x64-setup.exe` installs the app for your Windows user only, no admin rights needed, with a Start menu entry and an uninstaller.
- `hakobu_<version>_x64-portable.exe` is the same app as a single file you can run from any folder, without installing.

The files are not code-signed, because a signing certificate costs money every year. So Windows SmartScreen warns the first time you run one ("Windows protected your PC"): choose "More info", then "Run anyway". Releases are built by GitHub Actions from the tagged source, never on a personal machine.

Where things live: settings, download state, the journal and the copy of a wallpaper you pick are in `%APPDATA%\app.hakobu.desktop`; the window's web data is in `%LOCALAPPDATA%\app.hakobu.desktop`. Both builds share these, so switching between them keeps your settings. Your API key is only in the Windows Credential Manager, as a generic credential whose name contains `app.hakobu.desktop`. Uninstalling or deleting the portable file leaves all of these in place: sign out first to remove the key, and turn off the magnet link switch first to give `magnet:` links back to the app that had them.

Coming from a version before 0.3.0: those were published under another name and stay installed next to this one. Quit the old app from its tray menu, then start hakobu: your settings, downloads, sign-in and the magnet link switch move over on that first start. After that, uninstall the old app or delete its portable file; the leftover folder in `%LOCALAPPDATA%` named after the old app can be deleted too.

Notifications need the setup build: Windows only shows them for apps with a Start menu entry, so the portable build runs without them.

## Updates

The app updates itself from this repo's GitHub releases. At start it checks for a newer version; if there is one and nothing is downloading, it downloads it, checks its signature, installs it and starts again, then says "updated to <version>" in the journal. With a download running it waits for the next start. While the app is open it checks again every few hours and only tells you ("version x.y.z is available · restart to update"), never installing while you use it. The setup build installs the update with the normal installer, showing only a progress bar. The portable build replaces its own file: the new exe takes the old one's name, and the old one is kept as `<name>.old.exe` until the next start deletes it. If its folder is not writable, it keeps running the old version and says to get the new one from the releases page. Turn it off with "check for updates" under Settings; "check now" there only checks.

## Load on TorBox

TorBox asked that clients go easy on its servers, so the defaults are low: 8 connections per file and 16 in total. Settings allows up to 16 per file and 32 in total. The app asks TorBox for a fresh list every 30 seconds while something is being fetched, and every 5 seconds for at most a minute right after you send a torrent, until it shows up. Otherwise it reads the cached list once a minute. When TorBox answers that there were too many requests, the app waits as long as TorBox says before asking again.

## Tray and notifications

Closing the window while something downloads keeps the app running in the tray, and a notification says so the first time. The tray icon shows the total speed when you point at it, and its menu shows the window, pauses or resumes all downloads, or quits. With nothing downloading, closing quits. Settings can make closing always quit. A notification appears when all picked files of a torrent are saved and when a download fails, except while the app window is in front; Settings can turn them off.

## Magnet links

Turn on "open magnet: links in this app" under Settings. A clicked magnet link then opens the app (or brings the running one to the front) and puts the link in the add bar; nothing is sent until you press "send to torbox". If another torrent app already handles magnet links, Windows may keep opening that one until you pick hakobu for "MAGNET" under Settings > Apps > Default apps (the "windows default apps" button goes there). Turning the switch off removes the app's registration and gives the links back to the app that had them before. If you move the portable file while the switch is on, the next start points the links at its new place. If both builds are on the PC, the links stay with the one that turned the switch on until you turn it on in the other.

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

Build the setup exe and the portable exe. Release builds sign the update files with a key only the release workflow has, so a local build turns that off:

```
npx tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

In PowerShell, which strips the inner quotes, put `{"bundle":{"createUpdaterArtifacts":false}}` in a file and pass its path to `--config`. Without the override the build makes the setup exe, then stops with "A public key has been found, but no private key".

The setup exe lands in `src-tauri/target/release/bundle/nsis/`, the portable exe is `src-tauri/target/release/hakobu.exe`. A local build contains paths from your machine, so share only the builds from the release workflow.

## Privacy

The app has no telemetry, analytics or crash reporting. Settings, the copy of a wallpaper image you pick, and download state stay on your machine. Your API key is kept only in the Windows credential store. The app talks to api.torbox.app and the TorBox download servers it is sent to, and sign-in opens one torbox.app page in your own browser. The only other requests go to github.com for updates: at start and every few hours it fetches `latest.json` from the latest release of this repo, and when there is a newer version it downloads that release's exe. These requests send nothing about you or your account beyond what any download does. The "check for updates" switch under Settings turns them off.

## License

Source-available, free for noncommercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE). The bundled JetBrains Mono font is under the SIL Open Font License (`src/assets/fonts/OFL.txt`).
