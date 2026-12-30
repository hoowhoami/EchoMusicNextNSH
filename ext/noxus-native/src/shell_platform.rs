//! Share Native Shell's display identifier across the UI/native boundary.
#[cfg(target_os = "linux")]
#[path = "linux_shell.rs"]
pub mod linux;
#[cfg(windows)]
#[path = "windows_shell.rs"]
pub mod windows;

#[cfg(any(windows, target_os = "linux", test))]
pub fn screen_id(name: &str) -> u64 {
    name.bytes().fold(0xcbf29ce484222325, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x100000001b3)
    })
}
pub fn wall_id(title: &str) -> Option<u64> {
    let id = title.strip_prefix("动态歌词壁纸 · ")?;
    if id.len() != 16 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    u64::from_str_radix(id, 16).ok()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn output_identity() {
        let id = screen_id("DP-1");
        assert_eq!(wall_id(&format!("动态歌词壁纸 · {id:016x}")), Some(id));
        assert_ne!(screen_id("DP-2"), id);
        assert_eq!(wall_id("动态歌词壁纸 · 123"), None);
        assert_eq!(wall_id("Noxus"), None);
    }
}
