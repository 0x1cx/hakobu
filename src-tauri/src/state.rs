use std::sync::Mutex;
use std::time::Instant;

/// A device sign-in in progress. Lives only in Rust: the UI sees the 6-digit code alone.
pub struct Device {
    pub id: u64,
    pub device_code: String,
    pub interval: u64,
    pub expires: Instant,
    pub page: String,
}

pub struct AppState {
    pub http: reqwest::Client,
    pub device: Mutex<Option<Device>>,
    pub next_device: Mutex<u64>,
}

impl AppState {
    pub fn new() -> Self {
        AppState { http: crate::api::client(), device: Mutex::new(None), next_device: Mutex::new(0) }
    }
}
