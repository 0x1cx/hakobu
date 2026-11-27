// Turns file names from torrents, which are untrusted, into paths inside the download folder.

use std::path::{Component, Path, PathBuf};

/// In UTF-16 units, as NTFS counts them (255 per name), leaving room for ` (n)` and `.part.json.tmp`.
const MAX_PART: usize = 200;

/// Windows device names. The superscript digits are the forms Windows also reserves.
const DEVICES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM0", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "COM\u{b9}", "COM\u{b2}", "COM\u{b3}", "LPT0", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9", "LPT\u{b9}", "LPT\u{b2}", "LPT\u{b3}",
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

/// Creates the folders for `path` and confirms that, with links followed, they are still inside
/// `root`. The text check in `safe_join` cannot see a junction or symlink already in the folder.
pub fn make_dirs(root: &Path, path: &Path) -> bool {
    let Some(dir) = path.parent() else { return false };
    std::fs::create_dir_all(dir).is_ok() && matches!((root.canonicalize(), dir.canonicalize()), (Ok(r), Ok(d)) if d.starts_with(&r))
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
    if s.encode_utf16().count() > MAX_PART {
        let mut units = 0;
        let cut: String = s.chars().take_while(|c| {
            units += c.len_utf16();
            units <= MAX_PART
        }).collect();
        s = cut.trim_end_matches(['.', ' ']).to_string();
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
        // Characters outside the BMP take two UTF-16 units each, and are never split.
        let emoji = rel(&"\u{1f600}".repeat(150)).unwrap();
        assert_eq!((emoji.chars().count(), emoji.encode_utf16().count()), (100, 200));
        let odd = rel(&format!("a{}", "\u{1f600}".repeat(150))).unwrap();
        assert_eq!(odd.encode_utf16().count(), 199);
    }

    #[test]
    fn more_device_names_get_a_prefix() {
        for d in ["COM0", "lpt0.txt", "COM\u{b9}", "com\u{b2}.mkv", "LPT\u{b3}", "Lpt\u{b9}.a.b"] {
            assert_eq!(rel(d), Some(format!("_{d}")));
        }
        assert_eq!(rel("COM\u{b4}").as_deref(), Some("COM\u{b4}"));
    }

    struct Temp(PathBuf);

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn make_dirs_refuses_a_link_out_of_the_folder() {
        let tmp = Temp(std::env::temp_dir().join(format!("torbox-client-test-link-{}", std::process::id())));
        let (root, outside) = (tmp.0.join("root"), tmp.0.join("outside"));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        assert!(make_dirs(&root, &safe_join(&root, "a/b/f.bin").unwrap()));
        assert!(root.join("a").join("b").is_dir());
        let link = root.join("link");
        // A junction needs no elevated rights on Windows; a symlink needs none elsewhere.
        #[cfg(windows)]
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&outside).output().is_ok_and(|o| o.status.success());
        #[cfg(not(windows))]
        let made = std::os::unix::fs::symlink(&outside, &link).is_ok();
        if !made {
            eprintln!("skipped the link case: could not make a junction or symlink here");
            return;
        }
        assert!(!make_dirs(&root, &safe_join(&root, "link/f.bin").unwrap()));
        assert!(!make_dirs(&root, &safe_join(&root, "link/sub/f.bin").unwrap()));
    }
}
