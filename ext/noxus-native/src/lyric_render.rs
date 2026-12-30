use unicode_bidi::BidiInfo;
use unicode_segmentation::UnicodeSegmentation;

#[cfg(target_os = "macos")]
fn native_shape(text: &str, family: &str, size: f64, weight: u32, rtl: bool) -> Option<String> {
    use std::ffi::{CStr, CString, c_char};
    unsafe extern "C" {
        fn noxus_lyric_shape(
            text: *const c_char,
            family: *const c_char,
            size: f64,
            weight: i32,
            rtl: bool,
        ) -> *mut c_char;
        fn free(data: *mut std::ffi::c_void);
    }
    let text = CString::new(text).ok()?;
    let family = CString::new(family).ok()?;
    // SAFETY: the arguments outlive this call. The bridge returns a private
    // strndup allocation or null and never retains either input.
    unsafe {
        let data = noxus_lyric_shape(text.as_ptr(), family.as_ptr(), size, weight as i32, rtl);
        if data.is_null() {
            return None;
        }
        let json = CStr::from_ptr(data).to_string_lossy().into_owned();
        free(data.cast());
        Some(json)
    }
}

pub fn shape(text: &str, paragraph: &str, family: &str, size: f64, weight: u32) -> String {
    let base = unicode_bidi::get_base_direction(paragraph) == unicode_bidi::Direction::Rtl;
    #[cfg(target_os = "macos")]
    if let Some(json) = native_shape(text, family, size.clamp(1., 1024.), weight, base) {
        return json;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (family, size, weight);
    portable_shape(text, base)
}

// Portable hosts supply advances with measureText. Only send logical UTF-16
// starts and resolved visual order here, never reverse individual code units.
fn portable_shape(text: &str, rtl: bool) -> String {
    let info = BidiInfo::new(
        text,
        Some(if rtl {
            unicode_bidi::Level::rtl()
        } else {
            unicode_bidi::Level::ltr()
        }),
    );
    let mut offsets = vec![];
    let mut levels = vec![];
    let mut offset = 0;
    for (i, cluster) in text.grapheme_indices(true) {
        offsets.push(offset);
        offset += cluster.encode_utf16().count();
        levels.push(info.levels[i]);
    }
    let mut visual = vec![0; levels.len()];
    for (x, i) in BidiInfo::reorder_visual(&levels).into_iter().enumerate() {
        visual[i] = x;
    }
    let data: Vec<_> = offsets
        .iter()
        .enumerate()
        .map(|(i, start)| (start, visual[i], -1, levels[i].is_rtl()))
        .collect();
    serde_json::to_string(&data).unwrap()
}

// Preserve grapheme boundaries and contextual shaping when turning a complete
// horizontal run sideways. Numbers may continue the preceding script.
pub fn vertical_units(text: &str) -> Vec<(&str, bool)> {
    static SCRIPTS: std::sync::LazyLock<regex::RegexSet> = std::sync::LazyLock::new(|| {
        regex::RegexSet::new([
            r"^\p{Latin}",
            r"^\p{Arabic}",
            r"^\p{Hebrew}",
            r"^\p{Common}",
            r"^\p{Nd}",
        ])
        .unwrap()
    });
    let mut units = Vec::new();
    let mut current = None;
    let mut start = 0;
    for (i, part) in text.grapheme_indices(true) {
        let matched = SCRIPTS.matches(part);
        let script = matched.iter().next().unwrap_or(5);
        let digit = matched.matched(4);
        if current.is_some() && (current == Some(script) || digit) {
            continue;
        }
        if i > start {
            units.push((&text[start..i], current.is_some()));
        }
        current = (script < 3 || digit).then_some(script);
        start = i;
    }
    if start < text.len() {
        units.push((&text[start..], current.is_some()));
    }
    units
}

#[cfg(test)]
#[test]
fn vertical_keeps_shaping_runs() {
    assert_eq!(
        vertical_units("汉Café12字👩‍🚀أهلاًאב"),
        vec![
            ("汉", false),
            ("Café12", true),
            ("字", false),
            ("👩‍🚀", false),
            ("أهلاً", true),
            ("אב", true)
        ]
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    fn parse(data: String) -> Vec<(usize, f64, f64, bool)> {
        serde_json::from_str(&data).unwrap()
    }
    #[test]
    fn mixed_directions_keep_digits_and_graphemes() {
        for data in [
            portable_shape("e\u{301} אבג 12", false),
            shape("e\u{301} אבג 12", "e", "", 30., 700),
        ] {
            let row = parse(data);
            assert_eq!(row[1].0, 2);
            assert!(row[2].3 && row[2].1 > row[3].1 && row[3].1 > row[4].1);
            assert!(!row[6].3 && row[6].1 < row[7].1 && row[7].1 < row[4].1);
        }
        assert_eq!(parse(portable_shape("👩‍🚀x", false))[1].0, 5);
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn shaped_ligatures_have_one_advance() {
        let separate = parse(shape("fi", "fi", "Times New Roman", 32., 400));
        assert!(separate.len() == 1 || separate.iter().map(|g| g.0).eq([0, 1]));
        let latin = parse(shape("fi", "fi", "Hoefler Text", 32., 400));
        assert_eq!(latin.len(), 1, "{latin:?}");
        // The final diacritic may have a positive positioning adjustment on
        // the lam-alef ligature. It must not create a second timing fragment.
        let marked = parse(shape("سلام 123 أهلاً", "سلام", "Times New Roman", 42., 400));
        assert_eq!(marked.last().unwrap().0, 11, "{marked:?}");
        let arabic = parse(shape("سلام", "سلام", "", 32., 400));
        assert!(
            arabic.len() < 4 && arabic.iter().all(|c| c.3 && c.2 > c.1),
            "{arabic:?}"
        );
    }
}
