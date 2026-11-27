// Pulls the BitTorrent v1 info hash and the display name out of a magnet link.

/// The info hash as 40 lowercase hex characters, from `xt=urn:btih:` in hex or base32 form.
pub fn info_hash(magnet: &str) -> Option<String> {
    query(magnet)?.into_iter().find_map(|(k, v)| {
        if k != "xt" && !k.starts_with("xt.") {
            return None;
        }
        let v = v.get(..9).filter(|p| p.eq_ignore_ascii_case("urn:btih:")).map(|_| &v[9..])?;
        match v.len() {
            40 if v.bytes().all(|b| b.is_ascii_hexdigit()) => Some(v.to_ascii_lowercase()),
            32 => base32_to_hex(v),
            _ => None,
        }
    })
}

/// The `dn` parameter, if there is one.
pub fn display_name(magnet: &str) -> Option<String> {
    query(magnet)?.into_iter().find(|(k, _)| k == "dn").map(|(_, v)| v).filter(|v| !v.is_empty())
}

fn query(magnet: &str) -> Option<Vec<(String, String)>> {
    let m = magnet.trim();
    let rest = m.get(..8).filter(|p| p.eq_ignore_ascii_case("magnet:?")).map(|_| &m[8..])?;
    Some(url::form_urlencoded::parse(rest.as_bytes()).map(|(k, v)| (k.to_ascii_lowercase(), v.into_owned())).collect())
}

// RFC 4648 base32: 32 characters carry exactly the 20 bytes of a SHA-1 hash.
fn base32_to_hex(s: &str) -> Option<String> {
    let mut bits: u64 = 0;
    let mut count = 0;
    let mut out = String::with_capacity(40);
    for c in s.bytes() {
        let v = match c.to_ascii_uppercase() {
            c @ b'A'..=b'Z' => c - b'A',
            c @ b'2'..=b'7' => c - b'2' + 26,
            _ => return None,
        };
        bits = (bits << 5) | v as u64;
        count += 5;
        if count >= 8 {
            count -= 8;
            out.push_str(&format!("{:02x}", (bits >> count) & 0xff));
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEX: &str = "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee01";
    const B32: &str = "YD764AGA77XABQH75YAMB77OADAP73QB";

    #[test]
    fn hex_hash() {
        assert_eq!(info_hash(&format!("magnet:?xt=urn:btih:{HEX}&dn=x")).as_deref(), Some(HEX));
    }

    #[test]
    fn upper_hex_is_lowercased() {
        assert_eq!(info_hash(&format!("MAGNET:?XT=URN:BTIH:{}", HEX.to_uppercase())).as_deref(), Some(HEX));
    }

    #[test]
    fn base32_hash() {
        assert_eq!(info_hash(&format!("magnet:?dn=x&xt=urn:btih:{B32}")).as_deref(), Some(HEX));
        assert_eq!(info_hash(&format!("magnet:?xt=urn:btih:{}", B32.to_lowercase())).as_deref(), Some(HEX));
    }

    #[test]
    fn encoded_and_numbered_xt() {
        assert_eq!(info_hash(&format!("  magnet:?tr=udp%3A%2F%2Ft.example%3A1&xt.1=urn%3Abtih%3A{HEX}  ")).as_deref(), Some(HEX));
    }

    #[test]
    fn skips_other_hash_types() {
        let m = format!("magnet:?xt=urn:btmh:1220{}&xt=urn:btih:{HEX}", "ab".repeat(32));
        assert_eq!(info_hash(&m).as_deref(), Some(HEX));
    }

    #[test]
    fn rejects_bad_input() {
        assert_eq!(info_hash("https://example.com/?xt=urn:btih:c0ffee00c0ffee00c0ffee00c0ffee00c0ffee01"), None);
        assert_eq!(info_hash("magnet:?dn=no-hash"), None);
        assert_eq!(info_hash("magnet:?xt=urn:btih:c0ffee"), None);
        assert_eq!(info_hash(&format!("magnet:?xt=urn:btih:{}g", &HEX[..39])), None);
        assert_eq!(info_hash(&format!("magnet:?xt=urn:btih:{}1", &B32[..31])), None);
        assert_eq!(info_hash(""), None);
    }

    #[test]
    fn name_is_decoded() {
        assert_eq!(display_name(&format!("magnet:?xt=urn:btih:{HEX}&dn=big+buck%20bunny")).as_deref(), Some("big buck bunny"));
        assert_eq!(display_name(&format!("magnet:?xt=urn:btih:{HEX}")), None);
    }
}
