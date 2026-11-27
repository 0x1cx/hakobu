// Small hand-written TorBox client. Checked against https://api.torbox.app/openapi.json.
//
// Never log a request URL: `requestdl` carries the key in it. Every reqwest error goes
// through `From<reqwest::Error>`, which strips the URL.

use reqwest::{Client, RequestBuilder, header::RETRY_AFTER, multipart};
use serde::{Deserialize, Deserializer, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::time::Duration;

const BASE: &str = "https://api.torbox.app/v1/api";

/// What every failed call returns to the UI. `detail` is safe to show: it is the API's
/// own message or one written here, never a URL or the key.
#[derive(Debug, Serialize)]
pub struct ApiError {
    pub code: Option<String>,
    pub detail: String,
    /// HTTP status, or 0 when no answer came back.
    pub status: u16,
    pub retry_after: Option<u64>,
}

impl ApiError {
    /// A problem found locally before or instead of asking the API.
    pub fn local(code: &str, detail: impl Into<String>) -> Self {
        ApiError { code: Some(code.into()), detail: detail.into(), status: 0, retry_after: None }
    }
}

impl From<reqwest::Error> for ApiError {
    fn from(e: reqwest::Error) -> Self {
        ApiError::local("NETWORK", format!("could not reach torbox: {}", e.without_url()))
    }
}

fn or_default<'de, D: Deserializer<'de>, T: Default + Deserialize<'de>>(d: D) -> Result<T, D::Error> {
    Ok(Option::<T>::deserialize(d)?.unwrap_or_default())
}

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct TorrentFile {
    pub id: i64,
    #[serde(deserialize_with = "or_default")]
    pub name: String,
    #[serde(deserialize_with = "or_default")]
    pub short_name: String,
    #[serde(deserialize_with = "or_default")]
    pub size: f64,
    #[serde(deserialize_with = "or_default")]
    pub infected: bool,
    #[serde(deserialize_with = "or_default")]
    pub zipped: bool,
}

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Torrent {
    pub id: i64,
    #[serde(deserialize_with = "or_default")]
    pub name: String,
    #[serde(deserialize_with = "or_default")]
    pub hash: String,
    #[serde(deserialize_with = "or_default")]
    pub size: f64,
    #[serde(deserialize_with = "or_default")]
    pub progress: f64,
    #[serde(deserialize_with = "or_default")]
    pub download_state: String,
    #[serde(deserialize_with = "or_default")]
    pub download_speed: f64,
    #[serde(deserialize_with = "or_default")]
    pub eta: f64,
    #[serde(deserialize_with = "or_default")]
    pub seeds: f64,
    #[serde(deserialize_with = "or_default")]
    pub peers: f64,
    #[serde(deserialize_with = "or_default")]
    pub cached: bool,
    #[serde(deserialize_with = "or_default")]
    pub download_finished: bool,
    #[serde(deserialize_with = "or_default")]
    pub download_present: bool,
    #[serde(deserialize_with = "or_default")]
    pub created_at: String,
    #[serde(deserialize_with = "or_default")]
    pub files: Vec<TorrentFile>,
}

/// The parts of `/user/me` the UI shows. The email is left out on purpose.
#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Me {
    #[serde(deserialize_with = "or_default")]
    pub plan: i64,
    pub premium_expires_at: Option<String>,
}

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Added {
    pub torrent_id: Option<i64>,
    pub hash: Option<String>,
}

#[derive(Deserialize)]
pub struct DeviceStart {
    pub device_code: String,
    pub code: String,
    pub interval: f64,
    pub expires_in: f64,
    pub verification_url_complete: String,
    pub friendly_verification_url: String,
}

#[derive(Deserialize)]
struct DeviceToken {
    access_token: String,
}

#[derive(Deserialize)]
struct CachedItem {
    hash: String,
}

pub fn client() -> Client {
    let builder = Client::builder()
        .user_agent(concat!("TorBoxClient/", env!("CARGO_PKG_VERSION")))
        // `requestdl` carries the key in its URL: a redirect must not hand it to another host, in the URL or a Referer.
        .redirect(reqwest::redirect::Policy::none())
        .referer(false)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30));
    // The tests talk to 127.0.0.1, which a system proxy must not intercept.
    let builder = if cfg!(test) { builder.no_proxy() } else { builder };
    builder.build().expect("http client")
}

/// Sends the request and unwraps the `{ success, error, detail, data }` envelope.
async fn send<T: DeserializeOwned>(req: RequestBuilder) -> Result<T, ApiError> {
    let res = req.send().await?;
    let status = res.status().as_u16();
    let retry_after = res.headers().get(RETRY_AFTER).and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse().ok());
    let fail = |code: Option<String>, detail: String| ApiError { code, detail, status, retry_after };
    let body: Value = match res.json().await {
        Ok(b) => b,
        Err(_) => return Err(fail(None, format!("torbox sent an answer this app cannot read (status {status})"))),
    };
    // An empty list comes back as ITEM_NOT_FOUND with success true, so success decides, not the status.
    if body["success"].as_bool() != Some(true) {
        let detail = body["detail"].as_str().map(str::to_string).unwrap_or_else(|| format!("torbox answered with status {status}"));
        return Err(fail(body["error"].as_str().map(str::to_string), detail));
    }
    // serde messages can quote the data, which may hold the key, so they are not passed on.
    serde_json::from_value(body["data"].clone()).map_err(|_| fail(None, "torbox sent data this app cannot read".into()))
}

pub async fn device_start(http: &Client) -> Result<DeviceStart, ApiError> {
    send(http.get(format!("{BASE}/user/auth/device/start")).query(&[("app", "TorBoxClient")])).await
}

pub async fn device_token(http: &Client, device_code: &str) -> Result<String, ApiError> {
    let t: DeviceToken = send(http.post(format!("{BASE}/user/auth/device/token")).json(&json!({ "device_code": device_code }))).await?;
    Ok(t.access_token)
}

pub async fn me(http: &Client, key: &str) -> Result<Me, ApiError> {
    send(http.get(format!("{BASE}/user/me")).bearer_auth(key)).await
}

pub async fn my_list(http: &Client, key: &str, bypass_cache: bool) -> Result<Vec<Torrent>, ApiError> {
    let list: Option<Vec<Torrent>> = send(http.get(format!("{BASE}/torrents/mylist")).bearer_auth(key).query(&[("bypass_cache", bypass_cache)])).await?;
    Ok(list.unwrap_or_default())
}

/// Returns the hashes that are cached, lowercased.
pub async fn check_cached(http: &Client, key: &str, hashes: &[String]) -> Result<Vec<String>, ApiError> {
    let req = http.get(format!("{BASE}/torrents/checkcached")).bearer_auth(key).query(&[("hash", hashes.join(",").as_str()), ("format", "list")]);
    let list: Option<Vec<CachedItem>> = send(req).await?;
    Ok(list.unwrap_or_default().into_iter().map(|c| c.hash.to_ascii_lowercase()).collect())
}

pub enum Source {
    Magnet(String),
    File { name: String, bytes: Vec<u8> },
}

pub async fn create_torrent(http: &Client, key: &str, source: Source, seed: u8, allow_zip: bool) -> Result<Added, ApiError> {
    let form = multipart::Form::new().text("seed", seed.to_string()).text("allow_zip", allow_zip.to_string());
    let form = match source {
        Source::Magnet(m) => form.text("magnet", m),
        Source::File { name, bytes } => form.part("file", multipart::Part::bytes(bytes).file_name(name).mime_str("application/x-bittorrent")?),
    };
    send(http.post(format!("{BASE}/torrents/createtorrent")).bearer_auth(key).multipart(form)).await
}

pub async fn control_torrent(http: &Client, key: &str, operation: &str, torrent_id: i64) -> Result<(), ApiError> {
    let _: Value = send(http.post(format!("{BASE}/torrents/controltorrent")).bearer_auth(key).json(&json!({ "operation": operation, "torrent_id": torrent_id }))).await?;
    Ok(())
}

/// A CDN link for one file. The key goes in the `token` query parameter, so this request's
/// URL and the returned link must never be logged, stored, or sent to the UI.
pub async fn request_dl(http: &Client, key: &str, torrent_id: i64, file_id: i64) -> Result<String, ApiError> {
    let (t, f) = (torrent_id.to_string(), file_id.to_string());
    send(http.get(format!("{BASE}/torrents/requestdl")).query(&[("token", key), ("torrent_id", t.as_str()), ("file_id", f.as_str())])).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn torrent_tolerates_nulls_and_missing_fields() {
        let t: Torrent = serde_json::from_value(json!({ "id": 7, "name": null, "eta": null, "progress": 0.5, "files": [{ "id": 1, "name": "a/b.txt", "size": 12 }] })).unwrap();
        assert_eq!((t.id, t.name.as_str(), t.eta, t.progress, t.files[0].size), (7, "", 0.0, 0.5, 12.0));
        assert!(!t.download_finished);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn api_client_follows_no_redirect() {
        use crate::downloader::tests::{redirect_to, sink};
        let (other, hits) = sink().await;
        let from = redirect_to(&format!("{other}/elsewhere")).await;
        let err = send::<Value>(client().get(format!("{from}/torrents/requestdl")).query(&[("k", "not-a-key")])).await.unwrap_err();
        assert_eq!(err.status, 302);
        assert!(!err.detail.contains("127.0.0.1") && !err.detail.contains("not-a-key"), "{}", err.detail);
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        assert_eq!(hits.load(std::sync::atomic::Ordering::SeqCst), 0, "the request went on to another host");
    }

    #[test]
    fn empty_list_data_is_none() {
        let list: Option<Vec<Torrent>> = serde_json::from_value(Value::Null).unwrap();
        assert!(list.is_none());
    }
}
