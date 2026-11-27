// The commands the UI calls. None of them returns the key or the device code.

use crate::api::{self, Added, ApiError, Me, Source, Torrent};
use crate::auth;
use crate::magnet;
use crate::state::{AppState, Device};
use serde::Serialize;
use std::path::Path;
use std::time::{Duration, Instant};
use tauri::State;

const MAX_TORRENT_FILE: u64 = 10 * 1024 * 1024;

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
    api::create_torrent(&state.http, &auth::require()?, Source::Magnet(magnet), seed.clamp(1, 3), allow_zip).await
}

/// Reads a dropped or picked .torrent file (10 MB at most) and sends it to TorBox.
#[tauri::command]
pub async fn add_torrent_file(state: State<'_, AppState>, path: String, seed: u8, allow_zip: bool) -> Result<Added, ApiError> {
    let path = Path::new(&path);
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !name.to_ascii_lowercase().ends_with(".torrent") {
        return Err(ApiError::local("LOCAL", "only .torrent files can be added"));
    }
    let len = std::fs::metadata(path).map_err(|_| ApiError::local("LOCAL", format!("could not read {name}")))?.len();
    if len > MAX_TORRENT_FILE {
        return Err(ApiError::local("LOCAL", format!("{name} is over 10 MB")));
    }
    let bytes = std::fs::read(path).map_err(|_| ApiError::local("LOCAL", format!("could not read {name}")))?;
    api::create_torrent(&state.http, &auth::require()?, Source::File { name, bytes }, seed.clamp(1, 3), allow_zip).await
}

/// Opens the system file picker for .torrent files and returns the chosen paths.
#[tauri::command]
pub async fn pick_torrents(app: tauri::AppHandle) -> Vec<String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app.dialog().file().add_filter("torrent files", &["torrent"]).blocking_pick_files();
    picked.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect()
}

/// Remove from TorBox, or ask TorBox to look for peers again.
#[tauri::command]
pub async fn control(state: State<'_, AppState>, operation: String, id: i64) -> Result<(), ApiError> {
    if operation != "delete" && operation != "reannounce" {
        return Err(ApiError::local("LOCAL", "unknown operation"));
    }
    api::control_torrent(&state.http, &auth::require()?, &operation, id).await
}
