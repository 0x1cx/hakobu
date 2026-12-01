// The magnet: link handler. The deep-link plugin writes the registration; this module keeps what
// was there before and puts it back when the handler is turned off, because the plugin's own
// unregister deletes the whole key, including another app's handler.
//
// An app that lists magnet: in its registered capabilities wins over that key while the user has
// not picked a default, so the app also registers its own capabilities. That puts it in Windows'
// default apps list, where the user can pick it; Windows does not let apps set the default.

use crate::api::ApiError;
use crate::magnet;
use serde::{Deserialize, Serialize};

/// The values the deep-link plugin writes under `HKCU\Software\Classes\magnet`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Values {
    pub name: Option<String>,
    pub protocol: Option<String>,
    pub icon: Option<String>,
    pub command: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Registration {
    /// What the key held before the app took it over. None when there was no key.
    pub previous: Option<Values>,
    /// The open command the app wrote, to tell later whether the key is still the app's.
    pub command: String,
}

/// The longest magnet accepted from outside. Real ones with many trackers stay well under this.
const MAX_MAGNET: usize = 16 * 1024;

/// A magnet link from the command line of a launch, which Windows starts as `app.exe "<link>"`.
/// The link comes from any web page, so only one argument that parses as a magnet with a valid
/// info hash is taken, and anything else is ignored.
pub fn incoming<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    let mut args = args.into_iter().skip(1);
    let arg = args.next()?;
    if args.next().is_some() {
        return None;
    }
    let m = arg.trim();
    if m.len() > MAX_MAGNET || m.chars().any(char::is_control) || magnet::info_hash(m).is_none() {
        return None;
    }
    Some(m.to_string())
}

/// What to keep as the previous handler when turning on. If the key still holds the app's own
/// registration from an earlier time, the handler from before that is the one to keep.
fn previous(now: Option<Values>, old: Option<Registration>) -> Option<Values> {
    match old {
        Some(r) if now.as_ref().and_then(|v| v.command.as_deref()) == Some(r.command.as_str()) => r.previous,
        _ => now,
    }
}

/// What to do when turning off: None leaves the key alone, because another app has taken it since.
fn restore(now: Option<Values>, reg: &Registration) -> Option<Option<Values>> {
    (now.and_then(|v| v.command).as_deref() == Some(reg.command.as_str())).then(|| reg.previous.clone())
}

fn failed(what: &str) -> ApiError {
    ApiError::local("HANDLER", format!("could not {what} the magnet link handler"))
}

#[cfg(windows)]
mod reg {
    use super::Values;
    use windows_registry::{CURRENT_USER, Key};

    const KEY: &str = "Software\\Classes\\magnet";
    const PROG_ID: &str = "hakobu.Magnet";
    const ROOT: &str = "Software\\hakobu";
    const CAPS: &str = "Software\\hakobu\\Capabilities";
    /// What the app registered before 0.3.0, under its earlier name: application name, key and prog id.
    const OLD: (&str, &str, &str) = ("TorBox Client", "Software\\TorBoxClient", "TorBoxClient.Magnet");
    const APPS: &str = "Software\\RegisteredApplications";

    fn value(key: &Key, sub: &str, name: &str) -> Option<String> {
        if sub.is_empty() { key.get_string(name).ok() } else { key.open(sub).ok()?.get_string(name).ok() }
    }

    pub fn read() -> Option<Values> {
        let key = CURRENT_USER.open(KEY).ok()?;
        Some(Values {
            name: value(&key, "", ""),
            protocol: value(&key, "", "URL Protocol"),
            icon: value(&key, "DefaultIcon", ""),
            command: value(&key, "shell\\open\\command", ""),
        })
    }

    fn put(key: &str, name: &str, v: &Option<String>) -> windows_registry::Result<()> {
        let k = CURRENT_USER.create(key)?;
        match v {
            Some(v) => k.set_string(name, v),
            // A value that was not there before goes away again, and so does a key left empty.
            None => {
                let _ = k.remove_value(name);
                if k.values()?.next().is_none() && k.keys()?.next().is_none() {
                    CURRENT_USER.remove_tree(key)?;
                }
                Ok(())
            }
        }
    }

    /// Lists the app under Windows' default apps for magnet: links, opened with `command`.
    pub fn add_capabilities(name: &str, command: &str, icon: &str) -> windows_registry::Result<()> {
        let prog = format!("Software\\Classes\\{PROG_ID}");
        CURRENT_USER.create(&prog)?.set_string("", "Magnet link")?;
        CURRENT_USER.create(format!("{prog}\\DefaultIcon"))?.set_string("", icon)?;
        CURRENT_USER.create(format!("{prog}\\shell\\open\\command"))?.set_string("", command)?;
        let caps = CURRENT_USER.create(CAPS)?;
        caps.set_string("ApplicationName", name)?;
        caps.set_string("ApplicationDescription", "Sends magnet links to TorBox")?;
        CURRENT_USER.create(format!("{CAPS}\\URLAssociations"))?.set_string("magnet", PROG_ID)?;
        CURRENT_USER.create(APPS)?.set_string(name, CAPS)
    }

    /// Takes the app out of the default apps list again. All of these keys are the app's own.
    pub fn remove_capabilities(name: &str) {
        remove(name, ROOT, PROG_ID);
    }

    pub fn remove_old_capabilities() {
        remove(OLD.0, OLD.1, OLD.2);
    }

    fn remove(name: &str, root: &str, prog_id: &str) {
        if let Ok(apps) = CURRENT_USER.options().write().open(APPS) {
            let _ = apps.remove_value(name);
        }
        let _ = CURRENT_USER.remove_tree(root);
        let _ = CURRENT_USER.remove_tree(format!("Software\\Classes\\{prog_id}"));
        // A default the user picked for this app would point at nothing now, so links would stop
        // opening at all. Without it Windows goes back to the other handlers.
        let choice = "Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\magnet";
        if CURRENT_USER.open(format!("{choice}\\UserChoice")).and_then(|k| k.get_string("ProgId")).is_ok_and(|p| p == prog_id) {
            let _ = CURRENT_USER.remove_tree(choice);
        }
    }

    // shortcut: only the leaf key of a missing value is removed; empty `shell\open` keys above a missing command stay, which Windows ignores.
    pub fn write(previous: Option<&Values>) -> windows_registry::Result<()> {
        let Some(v) = previous else {
            return CURRENT_USER.remove_tree(KEY);
        };
        put(KEY, "", &v.name)?;
        put(KEY, "URL Protocol", &v.protocol)?;
        put(&format!("{KEY}\\DefaultIcon"), "", &v.icon)?;
        put(&format!("{KEY}\\shell\\open\\command"), "", &v.command)
    }
}

/// The exe in an open command written as `"<exe>" "%1"`.
fn exe_of(command: &str) -> Option<&str> {
    command.strip_prefix('"')?.split('"').next().filter(|e| !e.is_empty())
}

/// At start, while the switch is on: if the exe the registration points at is gone (a portable
/// file that was moved or deleted), points it at this exe instead. A registration whose exe still
/// exists, such as the setup build's next to a portable one, is left alone, and so is the
/// magnet key once another app has taken it; then only the app's own default-apps entry moves.
/// `renamed` is the first start after the app got its new name: what it registered under the old
/// name is removed and written again for this exe, even if the old exe is still there.
#[cfg(windows)]
pub fn refresh(app: &tauri::AppHandle, old: &Registration, renamed: bool) -> Option<Registration> {
    let exe = exe_of(&old.command)?;
    let here = std::env::current_exe().ok()?;
    if renamed {
        reg::remove_old_capabilities();
    } else if std::path::Path::new(exe).exists() {
        return None;
    }
    if reg::read().and_then(|v| v.command).as_deref() == Some(old.command.as_str()) {
        return turn_on(app, Some(old.clone())).ok();
    }
    let here = here.to_string_lossy();
    let command = format!("\"{here}\" \"%1\"");
    reg::add_capabilities(&app_name(app), &command, &format!("{here},0")).ok()?;
    Some(Registration { previous: old.previous.clone(), command })
}

#[cfg(not(windows))]
pub fn refresh(_app: &tauri::AppHandle, _old: &Registration, _renamed: bool) -> Option<Registration> {
    None
}

/// Registers the app for magnet: links and returns what to keep for turning it off later.
#[cfg(windows)]
pub fn turn_on(app: &tauri::AppHandle, old: Option<Registration>) -> Result<Registration, ApiError> {
    use tauri_plugin_deep_link::DeepLinkExt;
    let previous = previous(reg::read(), old);
    app.deep_link().register("magnet").map_err(|_| failed("set up"))?;
    let now = reg::read().unwrap_or_default();
    let command = now.command.ok_or_else(|| failed("set up"))?;
    reg::add_capabilities(&app_name(app), &command, &now.icon.unwrap_or_default()).map_err(|_| failed("set up"))?;
    Ok(Registration { previous, command })
}

/// Puts back the handler from before, or removes the key if there was none.
#[cfg(windows)]
pub fn turn_off(app: &tauri::AppHandle, reg: &Registration) -> Result<(), ApiError> {
    reg::remove_capabilities(&app_name(app));
    match restore(reg::read(), reg) {
        Some(previous) => reg::write(previous.as_ref()).map_err(|_| failed("remove")),
        None => Ok(()),
    }
}

pub fn app_name(app: &tauri::AppHandle) -> String {
    app.config().product_name.clone().unwrap_or_else(|| "hakobu".into())
}

#[cfg(not(windows))]
pub fn turn_on(_app: &tauri::AppHandle, _old: Option<Registration>) -> Result<Registration, ApiError> {
    Err(ApiError::local("HANDLER", "the magnet link handler works on windows only for now"))
}

#[cfg(not(windows))]
pub fn turn_off(_app: &tauri::AppHandle, _reg: &Registration) -> Result<(), ApiError> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEX: &str = "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee01";

    fn args(list: &[&str]) -> Vec<String> {
        std::iter::once("app.exe").chain(list.iter().copied()).map(String::from).collect()
    }

    #[test]
    fn takes_one_valid_magnet() {
        let m = format!("magnet:?xt=urn:btih:{HEX}&dn=big+buck+bunny&tr=udp%3A%2F%2Ft.example%3A1");
        assert_eq!(incoming(args(&[&m])), Some(m.clone()));
        assert_eq!(incoming(args(&[&format!("  {m} ")])), Some(m));
    }

    #[test]
    fn ignores_everything_else() {
        let m = format!("magnet:?xt=urn:btih:{HEX}");
        assert_eq!(incoming(args(&[])), None);
        assert_eq!(incoming(args(&[&m, "--other"])), None);
        assert_eq!(incoming(args(&["--flag"])), None);
        assert_eq!(incoming(args(&["magnet:?dn=no-hash"])), None);
        assert_eq!(incoming(args(&["magnet:?xt=urn:btih:c0ffee"])), None);
        assert_eq!(incoming(args(&[&format!("https://example.com/?xt=urn:btih:{HEX}")])), None);
        assert_eq!(incoming(args(&[&format!("{m}\n&dn=x")])), None);
        assert_eq!(incoming(args(&[&format!("{m}&dn={}", "a".repeat(MAX_MAGNET))])), None);
    }

    fn values(command: &str) -> Values {
        Values { name: Some("URL:magnet".into()), protocol: Some(String::new()), icon: None, command: Some(command.into()) }
    }

    #[test]
    fn keeps_the_handler_from_before() {
        let other = values("other.exe %1");
        assert_eq!(previous(Some(other.clone()), None), Some(other.clone()));
        assert_eq!(previous(None, None), None);
        // Turned on again while still registered: keep what was there before the first time.
        let old = Registration { previous: Some(other.clone()), command: "\"app.exe\" \"%1\"".into() };
        assert_eq!(previous(Some(values("\"app.exe\" \"%1\"")), Some(old.clone())), Some(other.clone()));
        // Another app took over since: that one is the handler to give back.
        let third = values("third.exe %1");
        assert_eq!(previous(Some(third.clone()), Some(old)), Some(third));
    }

    #[test]
    fn exe_from_the_open_command() {
        assert_eq!(exe_of("\"C:\\Apps\\hakobu.exe\" \"%1\""), Some("C:\\Apps\\hakobu.exe"));
        assert_eq!(exe_of("other.exe %1"), None);
        assert_eq!(exe_of("\"\" \"%1\""), None);
    }

    #[test]
    fn gives_back_only_its_own_key() {
        let other = values("other.exe %1");
        let reg = Registration { previous: Some(other.clone()), command: "\"app.exe\" \"%1\"".into() };
        assert_eq!(restore(Some(values("\"app.exe\" \"%1\"")), &reg), Some(Some(other)));
        assert_eq!(restore(Some(values("third.exe %1")), &reg), None);
        assert_eq!(restore(None, &reg), None);
        let fresh = Registration { previous: None, command: "\"app.exe\" \"%1\"".into() };
        assert_eq!(restore(Some(values("\"app.exe\" \"%1\"")), &fresh), Some(None));
    }
}
