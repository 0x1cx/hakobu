// Key storage in the OS credential store, and the check on the sign-in page URL.
// The key never leaves this module except into a request header.

use crate::api::ApiError;
use keyring::{Entry, Error};

const ACCOUNT: &str = "torbox-api-key";

/// The credential is stored under the app identifier, so a copy under another identifier (a dev or test copy) never reads the real key.
static SERVICE: std::sync::OnceLock<String> = std::sync::OnceLock::new();

pub fn init(identifier: &str) {
    let _ = SERVICE.set(identifier.to_string());
}

fn service() -> &'static str {
    SERVICE.get().map_or(crate::renamed::ID, String::as_str)
}

/// A key stored before 0.3.0, under the app's earlier name, moves to the new name the first time it is asked for.
fn adopt_old() -> Option<String> {
    if service() != crate::renamed::ID {
        return None;
    }
    let old = Entry::new(crate::renamed::OLD_ID, ACCOUNT).ok()?;
    let key = old.get_password().ok()?;
    save(&key).ok()?;
    let _ = old.delete_credential();
    Some(key)
}

fn entry() -> Result<Entry, ApiError> {
    Entry::new(service(), ACCOUNT).map_err(store_error)
}

// keyring errors describe the store, not the secret, but keep them short anyway.
fn store_error(e: Error) -> ApiError {
    let what = match e {
        Error::NoStorageAccess(_) => "the credential store refused access",
        Error::PlatformFailure(_) => "the credential store failed",
        Error::NoDefaultStore => "no credential store is available",
        _ => "the credential store returned an error",
    };
    ApiError::local("KEY_STORE", what)
}

pub fn load() -> Result<Option<String>, ApiError> {
    match entry()?.get_password() {
        Ok(k) => Ok(Some(k)),
        Err(Error::NoEntry) => Ok(adopt_old()),
        Err(e) => Err(store_error(e)),
    }
}

/// The key for an API call, or a 401-shaped error that sends the UI to sign-in.
pub fn require() -> Result<String, ApiError> {
    load()?.ok_or(ApiError { code: Some("NO_KEY".into()), detail: "not signed in".into(), status: 401, retry_after: None })
}

pub fn save(key: &str) -> Result<(), ApiError> {
    entry()?.set_password(key).map_err(store_error)
}

pub fn clear() -> Result<(), ApiError> {
    match entry()?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(e) => Err(store_error(e)),
    }
}

/// Only https pages on torbox.app or its subdomains may be opened in the browser.
pub fn is_torbox_page(url: &str) -> bool {
    match url::Url::parse(url) {
        Ok(u) => u.scheme() == "https" && u.host_str().is_some_and(|h| h == "torbox.app" || h.ends_with(".torbox.app")),
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::is_torbox_page;

    #[test]
    fn only_https_torbox_pages() {
        assert!(is_torbox_page("https://torbox.app/oauth/device?app=hakobu&code=123456"));
        assert!(is_torbox_page("https://www.torbox.app/link"));
        assert!(!is_torbox_page("http://torbox.app/link"));
        assert!(!is_torbox_page("https://torbox.app.example.com/"));
        assert!(!is_torbox_page("https://eviltorbox.app/"));
        assert!(!is_torbox_page("https://torbox.app@example.com/"));
        assert!(!is_torbox_page("file:///C:/x"));
        assert!(!is_torbox_page("not a url"));
    }
}
