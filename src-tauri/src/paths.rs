// Turns file names from torrents, which are untrusted, into paths inside the download folder.

use std::path::{Component, Path, PathBuf};

const MAX_PART: usize = 200;

const DEVICES: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// The path for `name` under `root`, or None when nothing usable is left or the result would leave `root`.
pub fn safe_join(root: &Path, name: &str) -> Option<PathBuf> {
    let parts: Vec<String> = name.split(['/', '\\']).filter_map(clean).collect();
    if parts.is_empty() {
        return None;
    }
    let mut path = root.to_path_buf();
    for p in &parts {
        path.push(p);
    }
    let rest = path.strip_prefix(root).ok()?;
    let inside = rest.components().all(|c| matches!(c, Component::Normal(_))) && rest.components().count() == parts.len();
    inside.then_some(path)
}

fn clean(part: &str) -> Option<String> {
    if part == "." || part == ".." {
        return None;
    }
    let kept: String = part.chars().filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') && !c.is_control()).collect();
    let mut s = kept.trim_end_matches(['.', ' ']).to_string();
    let stem = s.split('.').next().unwrap_or("").trim_end();
    if DEVICES.iter().any(|d| d.eq_ignore_ascii_case(stem)) {
        s.insert(0, '_');
    }
    if s.chars().count() > MAX_PART {
        s = s.chars().take(MAX_PART).collect::<String>().trim_end_matches(['.', ' ']).to_string();
    }
    (!s.is_empty()).then_some(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rel(name: &str) -> Option<String> {
        let root = Path::new("dl");
        safe_join(root, name).map(|p| p.strip_prefix(root).unwrap().iter().map(|c| c.to_string_lossy().into_owned()).collect::<Vec<_>>().join("/"))
    }

    #[test]
    fn keeps_normal_names() {
        assert_eq!(rel("show/season 1/ep01.mkv").as_deref(), Some("show/season 1/ep01.mkv"));
    }

    #[test]
    fn drops_traversal() {
        assert_eq!(rel("../../evil.txt").as_deref(), Some("evil.txt"));
        assert_eq!(rel("a/./b/../c").as_deref(), Some("a/b/c"));
        assert_eq!(rel("..").as_deref(), None);
        assert_eq!(rel("").as_deref(), None);
        assert_eq!(rel("///").as_deref(), None);
    }

    #[test]
    fn both_slash_kinds() {
        assert_eq!(rel("a\\b/c\\d.txt").as_deref(), Some("a/b/c/d.txt"));
        assert_eq!(rel("..\\..\\x").as_deref(), Some("x"));
    }

    #[test]
    fn absolute_paths_stay_inside() {
        assert_eq!(rel("/etc/passwd").as_deref(), Some("etc/passwd"));
        assert_eq!(rel("C:\\Windows\\system32\\x.dll").as_deref(), Some("C/Windows/system32/x.dll"));
        assert_eq!(rel("\\\\server\\share\\f").as_deref(), Some("server/share/f"));
    }

    #[test]
    fn removes_bad_characters() {
        assert_eq!(rel("a<b>c:d\"e|f?g*h.txt").as_deref(), Some("abcdefgh.txt"));
        assert_eq!(rel("tab\there\u{0}nul\u{1f}.txt").as_deref(), Some("tabherenul.txt"));
        assert_eq!(rel("name. . ").as_deref(), Some("name"));
        assert_eq!(rel("dir.../f").as_deref(), Some("dir/f"));
        assert_eq!(rel("???/f").as_deref(), Some("f"));
    }

    #[test]
    fn device_names_get_a_prefix() {
        assert_eq!(rel("CON").as_deref(), Some("_CON"));
        assert_eq!(rel("con.txt").as_deref(), Some("_con.txt"));
        assert_eq!(rel("Lpt9.tar.gz").as_deref(), Some("_Lpt9.tar.gz"));
        assert_eq!(rel("nul .txt").as_deref(), Some("_nul .txt"));
        assert_eq!(rel("aux/com1/file").as_deref(), Some("_aux/_com1/file"));
        assert_eq!(rel("COM10.txt").as_deref(), Some("COM10.txt"));
        assert_eq!(rel("console.txt").as_deref(), Some("console.txt"));
    }

    #[test]
    fn long_parts_are_cut() {
        let long = "x".repeat(300);
        let got = rel(&format!("{long}/{long}.mkv")).unwrap();
        let parts: Vec<&str> = got.split('/').collect();
        assert_eq!(parts.len(), 2);
        assert!(parts.iter().all(|p| p.chars().count() == MAX_PART));
        let wide = "é".repeat(250);
        assert_eq!(rel(&wide).unwrap().chars().count(), MAX_PART);
        assert_eq!(rel(&format!("{}. .x", "a".repeat(199))).as_deref(), Some("a".repeat(199).as_str()));
    }
}
