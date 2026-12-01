// The commands the UI calls. None of them returns the key or the device code.

use crate::api::{self, Added, ApiError, Me, Source, Torrent};
use crate::auth;
use crate::downloader::{State as DlState, View};
use crate::magnet;
use crate::paths;
use crate::handler;
use crate::settings::{self, Look, Pick};
use crate::state::{AppState, Device, Entry};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;

const MAX_TORRENT_FILE: u64 = 10 * 1024 * 1024;

/// .torrent paths the user picked or dropped. `add_torrent_file` reads these and no other path, once each.
static OFFERED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

fn offer(paths: impl IntoIterator<Item = PathBuf>) {
    let torrents = paths.into_iter().filter(|p| p.to_string_lossy().to_ascii_lowercase().ends_with(".torrent"));
    OFFERED.lock().unwrap().extend(torrents);
}

/// Remembers dropped files. It runs before the page hears of the drop.
pub fn on_webview_event<R: tauri::Runtime>(_: &tauri::Webview<R>, event: &tauri::WebviewEvent) {
    if let tauri::WebviewEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
        offer(paths.iter().cloned());
    }
}

#[derive(Serialize)]
pub struct SignInCode {
    code: String,
    /// The short address to show as text, without the scheme.
    url: String,
    expires_in: u64,
}

#[derive(Serialize)]
pub struct MagnetCheck {
    hash: Option<String>,
    name: Option<String>,
    cached: bool,
}

#[tauri::command]
pub fn has_key() -> Result<bool, ApiError> {
    Ok(auth::load()?.is_some())
}

#[tauri::command]
pub async fn sign_in_start(state: State<'_, AppState>) -> Result<SignInCode, ApiError> {
    let d = api::device_start(&state.http).await?;
    let expires_in = (d.expires_in as u64).clamp(1, 3600);
    let id = {
        let mut n = state.next_device.lock().unwrap();
        *n += 1;
        *n
    };
    *state.device.lock().unwrap() = Some(Device {
        id,
        device_code: d.device_code,
        interval: (d.interval as u64).clamp(1, 60),
        expires: Instant::now() + Duration::from_secs(expires_in),
        page: d.verification_url_complete,
    });
    let url = d.friendly_verification_url.trim_start_matches("https://").trim_start_matches("http://").to_string();
    Ok(SignInCode { code: d.code, url, expires_in })
}

/// Opens the approval page in the default browser, after checking it is a torbox.app page.
#[tauri::command]
pub fn sign_in_open(state: State<'_, AppState>) -> Result<(), ApiError> {
    let page = state.device.lock().unwrap().as_ref().map(|d| d.page.clone()).ok_or(ApiError::local("NO_SIGN_IN", "no sign-in in progress"))?;
    if !auth::is_torbox_page(&page) {
        return Err(ApiError::local("BAD_PAGE", "torbox sent a sign-in page that is not on torbox.app, so it was not opened"));
    }
    tauri_plugin_opener::open_url(page, None::<&str>).map_err(|_| ApiError::local("OPEN_FAILED", "could not open the browser"))
}

/// Polls until the user approves the code, the code expires, or the sign-in is cancelled.
#[tauri::command]
pub async fn sign_in_wait(state: State<'_, AppState>) -> Result<(), ApiError> {
    let id = state.device.lock().unwrap().as_ref().map(|d| d.id).ok_or(ApiError::local("NO_SIGN_IN", "no sign-in in progress"))?;
    let current = || state.device.lock().unwrap().as_ref().filter(|d| d.id == id).map(|d| (d.device_code.clone(), d.interval, d.expires));
    let mut extra = 0;
    loop {
        let (_, interval, _) = current().ok_or(ApiError::local("CANCELLED", "sign-in cancelled"))?;
        tokio::time::sleep(Duration::from_secs(interval + extra)).await;
        extra = 0;
        let (code, _, expires) = current().ok_or(ApiError::local("CANCELLED", "sign-in cancelled"))?;
        if Instant::now() >= expires {
            end_device(&state, id);
            return Err(ApiError::local("EXPIRED", "the code expired, start again"));
        }
        match api::device_token(&state.http, &code).await {
            Ok(key) => {
                end_device(&state, id);
                return auth::save(&key);
            }
            Err(e) if e.code.as_deref() == Some("DEVICE_CODE_NOT_USED") => {}
            Err(e) if e.status == 429 => extra = e.retry_after.unwrap_or(10).min(60),
            Err(e) if e.code.as_deref() == Some("NETWORK") || e.status >= 500 => {}
            Err(e) => {
                end_device(&state, id);
                return Err(e);
            }
        }
    }
}

fn end_device(state: &AppState, id: u64) {
    let mut device = state.device.lock().unwrap();
    if device.as_ref().is_some_and(|d| d.id == id) {
        *device = None;
    }
}

#[tauri::command]
pub fn sign_in_cancel(state: State<'_, AppState>) {
    *state.device.lock().unwrap() = None;
}

/// Checks a pasted key with /user/me and stores it only if it works.
#[tauri::command]
pub async fn set_key(state: State<'_, AppState>, key: String) -> Result<(), ApiError> {
    let key = key.trim();
    if key.is_empty() {
        return Err(ApiError::local("LOCAL", "paste a key first"));
    }
    api::me(&state.http, key).await?;
    auth::save(key)
}

#[tauri::command]
pub fn clear_key() -> Result<(), ApiError> {
    auth::clear()
}

#[tauri::command]
pub async fn me(state: State<'_, AppState>) -> Result<Me, ApiError> {
    api::me(&state.http, &auth::require()?).await
}

#[tauri::command]
pub async fn list_torrents(state: State<'_, AppState>, bypass: bool) -> Result<Vec<Torrent>, ApiError> {
    api::my_list(&state.http, &auth::require()?, bypass).await
}

/// Parses each magnet and asks which of them are cached. Lines that are not magnets get no hash.
#[tauri::command]
pub async fn check_magnets(state: State<'_, AppState>, magnets: Vec<String>) -> Result<Vec<MagnetCheck>, ApiError> {
    let hashes: Vec<Option<String>> = magnets.iter().map(|m| magnet::info_hash(m)).collect();
    let mut known: Vec<String> = hashes.iter().flatten().cloned().collect();
    known.sort();
    known.dedup();
    // shortcut: one checkcached call takes about 100 hashes; split the list if people paste more.
    let cached = if known.is_empty() { Vec::new() } else { api::check_cached(&state.http, &auth::require()?, &known).await? };
    Ok(magnets.iter().zip(hashes).map(|(m, hash)| MagnetCheck { cached: hash.as_ref().is_some_and(|h| cached.contains(h)), hash, name: magnet::display_name(m) }).collect())
}

#[tauri::command]
pub async fn add_magnet(state: State<'_, AppState>, magnet: String, seed: u8, allow_zip: bool) -> Result<Added, ApiError> {
    let magnet = magnet.trim().to_string();
    if magnet::info_hash(&magnet).is_none() {
        return Err(ApiError::local("LOCAL", "that is not a magnet link with a btih hash"));
    }
    let name = magnet::display_name(&magnet).or_else(|| magnet::info_hash(&magnet)).unwrap_or_default();
    let added = api::create_torrent(&state.http, &auth::require()?, Source::Magnet(magnet), seed.clamp(1, 3), allow_zip).await?;
    state.dl.note("add", format!("{name} sent to torbox"));
    Ok(added)
}

/// Reads a dropped or picked .torrent file (10 MB at most) and sends it to TorBox.
#[tauri::command]
pub async fn add_torrent_file(state: State<'_, AppState>, path: String, seed: u8, allow_zip: bool) -> Result<Added, ApiError> {
    let path = Path::new(&path);
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !name.to_ascii_lowercase().ends_with(".torrent") {
        return Err(ApiError::local("LOCAL", "only .torrent files can be added"));
    }
    let offered = {
        let mut o = OFFERED.lock().unwrap();
        o.iter().position(|p| p == path).map(|i| o.swap_remove(i)).is_some()
    };
    if !offered {
        return Err(ApiError::local("LOCAL", "only files picked or dropped here can be added"));
    }
    let len = std::fs::metadata(path).map_err(|_| ApiError::local("LOCAL", format!("could not read {name}")))?.len();
    if len > MAX_TORRENT_FILE {
        return Err(ApiError::local("LOCAL", format!("{name} is over 10 MB")));
    }
    let bytes = std::fs::read(path).map_err(|_| ApiError::local("LOCAL", format!("could not read {name}")))?;
    let added = api::create_torrent(&state.http, &auth::require()?, Source::File { name: name.clone(), bytes }, seed.clamp(1, 3), allow_zip).await?;
    state.dl.note("add", format!("{name} sent to torbox"));
    Ok(added)
}

/// Opens the system file picker for .torrent files and returns the chosen paths.
#[tauri::command]
pub async fn pick_torrents(app: tauri::AppHandle) -> Vec<String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app.dialog().file().add_filter("torrent files", &["torrent"]).blocking_pick_files();
    let paths: Vec<PathBuf> = picked.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).collect();
    offer(paths.iter().cloned());
    paths.into_iter().map(|p| p.to_string_lossy().into_owned()).collect()
}

/// Remove from TorBox, or ask TorBox to look for peers again.
#[tauri::command]
pub async fn control(state: State<'_, AppState>, operation: String, id: i64) -> Result<(), ApiError> {
    if operation != "delete" && operation != "reannounce" {
        return Err(ApiError::local("LOCAL", "unknown operation"));
    }
    api::control_torrent(&state.http, &auth::require()?, &operation, id).await
}

#[derive(Clone, Serialize)]
pub struct Progress {
    pub jobs: Vec<View>,
    /// Bytes saved to disk since local midnight.
    today: u64,
}

pub fn progress(state: &AppState) -> Progress {
    Progress { jobs: state.dl.views(), today: state.dl.today().1 }
}

#[tauri::command]
pub fn downloads(state: State<'_, AppState>) -> Progress {
    progress(&state)
}

#[tauri::command]
pub fn journal(state: State<'_, AppState>) -> Vec<Entry> {
    state.journal.lock().unwrap().iter().cloned().collect()
}

#[tauri::command]
pub fn picks(state: State<'_, AppState>) -> Vec<Pick> {
    state.picks.lock().unwrap().clone()
}

#[derive(Deserialize)]
pub struct GetFile {
    id: i64,
    /// The name from `mylist`, folders included. Untrusted: paths.rs makes it safe.
    name: String,
    size: f64,
}

/// Starts downloading the given files of a torrent that is ready on TorBox. Files TorBox flags as
/// infected are fetched only if the user says so in a system dialog, which the page cannot answer.
#[tauri::command]
pub async fn get_files(app: tauri::AppHandle, state: State<'_, AppState>, torrent_id: i64, torrent_name: String, files: Vec<GetFile>) -> Result<(), ApiError> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let list = api::my_list(&state.http, &auth::require()?, true).await?;
    let torrent = list.iter().find(|t| t.id == torrent_id).ok_or(ApiError::local("LOCAL", "torbox does not list this torrent"))?;
    let flagged: Vec<i64> = torrent.files.iter().filter(|f| f.infected).map(|f| f.id).collect();
    let bad = files.iter().filter(|f| flagged.contains(&f.id)).count();
    let text = if bad == 1 { "torbox flagged 1 of these files as infected. download it anyway?".to_string() } else { format!("torbox flagged {bad} of these files as infected. download them anyway?") };
    let allow = bad == 0 || app.dialog().message(text).title("flagged as infected").kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom("get anyway".into(), "skip them".into())).blocking_show();
    let dir = state.download_dir();
    // TorBox names every file "<torrent>/<file>". A torrent that is one file gets no folder of its own.
    let single = torrent.files.len() == 1;
    state.picks.lock().unwrap().retain(|p| p.torrent_id != torrent_id);
    for f in files.into_iter().filter(|f| allow || !flagged.contains(&f.id)) {
        let place = if single { f.name.rsplit(['/', '\\']).next().unwrap_or(&f.name) } else { &f.name };
        let Some(path) = paths::safe_join(&dir, place) else {
            state.dl.note("warn", format!("skipped a file in {torrent_name} whose name has nothing usable left"));
            continue;
        };
        if !paths::make_dirs(&dir, &path) {
            state.dl.note("warn", format!("skipped {}: its folder could not be made inside the download folder", f.name));
            continue;
        }
        state.dl.add(torrent_id, &torrent_name, f.id, &f.name, path, f.size.max(0.0) as u64).await;
    }
    state.save();
    Ok(())
}

/// Keeps the picks for a torrent TorBox is still fetching. The UI starts them once it is ready.
#[tauri::command]
pub fn pick_later(state: State<'_, AppState>, torrent_id: i64, torrent_name: String, file_ids: Vec<i64>) {
    let mut picks = state.picks.lock().unwrap();
    picks.retain(|p| p.torrent_id != torrent_id);
    picks.push(Pick { torrent_id, torrent_name, file_ids });
    drop(picks);
    state.save();
}

#[tauri::command]
pub fn pause_torrent(state: State<'_, AppState>, id: i64) {
    for f in state.dl.keys_for(id) {
        state.dl.pause(id, f);
    }
}

#[tauri::command]
pub async fn resume_torrent(state: State<'_, AppState>, id: i64) -> Result<(), ()> {
    for f in state.dl.keys_for(id) {
        state.dl.resume(id, f).await;
    }
    Ok(())
}

/// Forgets the local downloads of a torrent and its picks. With `delete_files`, also deletes what was saved.
#[tauri::command]
pub async fn remove_local(state: State<'_, AppState>, id: i64, delete_files: bool) -> Result<(), ()> {
    state.picks.lock().unwrap().retain(|p| p.torrent_id != id);
    for f in state.dl.keys_for(id) {
        state.dl.remove(id, f, delete_files).await;
    }
    state.save();
    Ok(())
}

/// Shows the first finished file of a torrent in the system file manager.
#[tauri::command]
pub fn open_download(state: State<'_, AppState>, id: i64) -> Result<(), ApiError> {
    let view = state.dl.views().into_iter().find(|v| v.torrent_id == id && v.state == DlState::Done).ok_or(ApiError::local("LOCAL", "nothing saved for this one yet"))?;
    tauri_plugin_opener::reveal_item_in_dir(&view.path).map_err(|_| ApiError::local("LOCAL", "could not open the file manager"))
}

#[derive(Serialize)]
pub struct SettingsView {
    download_dir: String,
    per_file: usize,
    cap: usize,
    look: Look,
    /// Full path of the copied wallpaper image, shown through the asset protocol.
    image_path: Option<String>,
    magnet_handler: bool,
    close_to_tray: bool,
    notifications: bool,
    check_updates: bool,
    /// Which native window effects this Windows version can draw.
    mica: bool,
    acrylic: bool,
}

fn settings_view(state: &AppState) -> SettingsView {
    // download_dir() takes the settings lock itself, so it runs before the lock below.
    let download_dir = state.download_dir().to_string_lossy().into_owned();
    let s = state.settings.lock().unwrap();
    let image_path = s.look.image.as_ref().map(|f| state.wallpaper_dir.join(f).to_string_lossy().into_owned());
    let (mica, acrylic) = effects_supported();
    SettingsView { download_dir, per_file: s.per_file, cap: s.cap, look: s.look.clone(), image_path, magnet_handler: s.magnet_handler, close_to_tray: s.close_to_tray, notifications: s.notifications, check_updates: s.check_updates, mica, acrylic }
}

// Mica needs Windows 11 (build 22000), acrylic Windows 10 1809 (build 17763). Tauri does not
// report a failed effect, so the build number decides.
#[cfg(windows)]
fn effects_supported() -> (bool, bool) {
    let build = windows_registry::LOCAL_MACHINE
        .open("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion")
        .and_then(|k| k.get_string("CurrentBuildNumber"))
        .ok()
        .and_then(|b| b.parse::<u32>().ok())
        .unwrap_or(0);
    (build >= 22000, build >= 17763)
}

#[cfg(not(windows))]
fn effects_supported() -> (bool, bool) {
    (false, false)
}

#[tauri::command]
pub fn settings(state: State<'_, AppState>) -> SettingsView {
    settings_view(&state)
}

/// Opens the system folder picker and saves the choice as the download folder.
#[tauri::command]
pub async fn pick_download_dir(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<SettingsView, ()> {
    use tauri_plugin_dialog::DialogExt;
    if let Some(dir) = app.dialog().file().set_directory(state.download_dir()).blocking_pick_folder().and_then(|f| f.into_path().ok()) {
        let mut s = state.settings.lock().unwrap();
        s.download_dir = Some(dir);
        settings::save(&state.settings_file, &*s);
    }
    Ok(settings_view(&state))
}

#[tauri::command]
pub fn open_download_dir(state: State<'_, AppState>) -> Result<(), ApiError> {
    let dir = state.download_dir();
    let _ = std::fs::create_dir_all(&dir);
    tauri_plugin_opener::open_path(&dir, None::<&str>).map_err(|_| ApiError::local("LOCAL", "could not open the folder"))
}

/// Connections per file apply to files started from now on; the global cap applies right away.
#[tauri::command]
pub async fn set_connections(state: State<'_, AppState>, per_file: usize, cap: usize) -> Result<SettingsView, ()> {
    let (per_file, cap) = (per_file.clamp(1, crate::downloader::MAX_PER_FILE), cap.clamp(1, crate::downloader::MAX_CAP));
    state.dl.set_per_file(per_file);
    state.dl.set_cap(cap);
    {
        let mut s = state.settings.lock().unwrap();
        s.per_file = per_file;
        s.cap = cap;
        settings::save(&state.settings_file, &*s);
    }
    Ok(settings_view(&state))
}

/// Saves the look settings. The wallpaper image stays whatever pick_wallpaper copied last.
#[tauri::command]
pub fn set_look(state: State<'_, AppState>, look: Look) -> SettingsView {
    {
        let mut s = state.settings.lock().unwrap();
        let image = s.look.image.take();
        s.look = Look { image, blur: look.blur.min(40), dim: look.dim.min(80), ..look };
        settings::save(&state.settings_file, &*s);
    }
    settings_view(&state)
}

const MAX_WALLPAPER: u64 = 64 * 1024 * 1024;
const IMAGE_TYPES: [&str; 6] = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];

/// Opens the file picker for an image, copies it into the wallpaper folder of the app data dir,
/// and makes it the wallpaper. Only that folder is in the asset protocol scope.
#[tauri::command]
pub async fn pick_wallpaper(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<SettingsView, ApiError> {
    use tauri_plugin_dialog::DialogExt;
    let Some(src) = app.dialog().file().add_filter("images", &IMAGE_TYPES).blocking_pick_file().and_then(|f| f.into_path().ok()) else {
        return Ok(settings_view(&state));
    };
    let ext = src.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).filter(|e| IMAGE_TYPES.contains(&e.as_str())).ok_or(ApiError::local("LOCAL", "pick a png, jpg, webp, gif or bmp image"))?;
    let len = std::fs::metadata(&src).map_err(|_| ApiError::local("LOCAL", "could not read that image"))?.len();
    if len > MAX_WALLPAPER {
        return Err(ApiError::local("LOCAL", "that image is over 64 MB"));
    }
    // A new name each time, so the webview does not show the old image from its cache.
    let name = format!("wallpaper-{}.{ext}", crate::downloader::now_ms());
    let dir = &state.wallpaper_dir;
    std::fs::create_dir_all(dir).map_err(|_| ApiError::local("LOCAL", "could not make the wallpaper folder"))?;
    std::fs::copy(&src, dir.join(&name)).map_err(|_| ApiError::local("LOCAL", "could not copy that image"))?;
    let old = {
        let mut s = state.settings.lock().unwrap();
        let old = s.look.image.replace(name);
        s.look.wallpaper = "image".into();
        settings::save(&state.settings_file, &*s);
        old
    };
    if let Some(old) = old {
        let _ = std::fs::remove_file(dir.join(old));
    }
    Ok(settings_view(&state))
}

/// Turns the magnet: link handler on or off.
#[tauri::command]
pub fn set_magnet_handler(app: tauri::AppHandle, state: State<'_, AppState>, on: bool) -> Result<SettingsView, ApiError> {
    {
        let mut s = state.settings.lock().unwrap();
        if on {
            let reg = handler::turn_on(&app, s.magnet_registration.clone())?;
            s.magnet_registration = Some(reg);
        } else if let Some(reg) = &s.magnet_registration {
            handler::turn_off(&app, reg)?;
            s.magnet_registration = None;
        }
        s.magnet_handler = on;
        settings::save(&state.settings_file, &*s);
    }
    Ok(settings_view(&state))
}

/// Whether closing the window while downloading keeps the app in the tray, whether to notify, and whether to check for updates.
#[tauri::command]
pub fn set_behavior(state: State<'_, AppState>, close_to_tray: bool, notifications: bool, check_updates: bool) -> SettingsView {
    {
        let mut s = state.settings.lock().unwrap();
        s.close_to_tray = close_to_tray;
        s.notifications = notifications;
        s.check_updates = check_updates;
        settings::save(&state.settings_file, &*s);
    }
    settings_view(&state)
}

/// Opens the default apps page of Windows Settings at this app, to pick it for magnet: links.
#[tauri::command]
pub fn open_default_apps(app: tauri::AppHandle) -> Result<(), ApiError> {
    let name: String = url::form_urlencoded::byte_serialize(handler::app_name(&app).as_bytes()).collect();
    tauri_plugin_opener::open_url(format!("ms-settings:defaultapps?registeredAppUser={}", name.replace('+', "%20")), None::<&str>).map_err(|_| ApiError::local("LOCAL", "could not open windows settings"))
}

/// The magnet link the app was started with, once.
#[tauri::command]
pub fn take_magnet(state: State<'_, AppState>) -> Option<String> {
    state.magnet_in.lock().unwrap().take()
}

/// A journal line for a torrent added in this session that TorBox already had cached.
#[tauri::command]
pub fn note_cached(state: State<'_, AppState>, name: String) {
    let name: String = name.chars().filter(|c| !c.is_control()).take(200).collect();
    state.dl.note("cache", format!("{name} was already cached, ready instantly"));
}

/// The "check now" button in Settings.
#[tauri::command]
pub async fn check_update(app: tauri::AppHandle) -> Result<String, ApiError> {
    crate::update::check_now(&app).await
}

/// An update note that came before the page listened, once.
#[tauri::command]
pub fn take_update_note() -> Option<String> {
    crate::update::take_note()
}
