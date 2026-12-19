use nsh_core::prelude::*;

#[derive(JsObject)]
pub struct LyricWord {
    /// Display onset, in seconds.
    pub time: f64,
    /// Original singing onset, before any display offset.
    pub authored_time: f64,
    /// Authored duration in seconds; zero when the source provides none.
    pub duration: f64,
    pub text: String,
}

#[derive(JsObject)]
pub struct LyricLine {
    /// Display onset, in seconds.
    pub time: f64,
    pub authored_time: f64,
    pub authored_offset: f64,
    /// Original onset of the first timed word, or the authored row start.
    pub seek_time: f64,
    /// Authored duration in seconds; zero when the source provides none.
    pub duration: f64,
    pub text: String,
    pub words: Vec<LyricWord>,
}

impl LyricLine {
    fn apply_display_offset(&mut self, earlier_seconds: f64) {
        // Preserve the parser's microsecond precision without placing an
        // exact cue just beyond the playhead due to float addition.
        let delta = self.authored_offset - earlier_seconds;
        let displayed = |time: f64| ((time + delta) * 1_000_000.0).round() / 1_000_000.0;
        self.time = displayed(self.authored_time);
        for word in &mut self.words {
            word.time = displayed(word.authored_time);
        }
    }
}

// Keep timestamp parsing bounded before doing arithmetic. This is longer than the
// longest supported playback session and far above normal lyric timestamps.
const MAX_MS: u64 = 7 * 24 * 60 * 60 * 1000;
const MAX_INPUT_BYTES: usize = 2 * 1024 * 1024;
const MAX_LINES: usize = 16_384;
const MAX_OUTPUT_TEXT_BYTES: usize = 4 * 1024 * 1024;

fn uint(s: &str) -> Option<u64> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse().ok()
}

fn bracket(s: &str) -> Option<(&str, &str)> {
    s.strip_prefix('[')?.split_once(']')
}

fn offset(raw: &str) -> f64 {
    raw.lines()
        .find_map(|line| {
            let (tag, _) = bracket(line.trim())?;
            let (key, value) = tag.split_once(':')?;
            if !key.eq_ignore_ascii_case("offset") {
                return None;
            }
            value
                .trim()
                .parse::<i64>()
                .ok()
                .filter(|v| v.unsigned_abs() <= MAX_MS)
        })
        .unwrap_or_default() as f64
}

fn lrc_ms(tag: &str) -> Option<f64> {
    let (minutes, rest) = tag.split_once(':')?;
    let (seconds, fraction) = rest
        .split_once(['.', ':'])
        .map_or((rest, ""), |(s, f)| (s, f));
    if seconds.len() > 2 || !fraction.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let whole = uint(minutes)?
        .checked_mul(60)?
        .checked_add(uint(seconds)?)?;
    let millis = whole.checked_mul(1000)?;
    if millis > MAX_MS {
        return None;
    }
    let fractional_ms = fraction
        .bytes()
        .take(6)
        .zip([100.0, 10.0, 1.0, 0.1, 0.01, 0.001])
        .map(|(digit, place)| f64::from(digit - b'0') * place)
        .sum::<f64>();
    Some(millis as f64 + fractional_ms)
}

fn krc_stamp(tag: &str) -> Option<(u64, u64)> {
    let (start, duration) = tag.split_once(',')?;
    let start = uint(start)?;
    let duration = uint(duration)?;
    (start <= MAX_MS && duration <= MAX_MS).then_some((start, duration))
}

fn krc_words(text: &str, line_ms: f64) -> (Vec<LyricWord>, Option<f64>) {
    let mut marks = Vec::new();
    // Inspect each '<' once. An unrelated bracket in the lyric remains text.
    for (index, part) in text.match_indices('<') {
        let start = index + part.len();
        let tail = &text[start..];
        let Some(end) = tail.as_bytes().iter().take(64).position(|b| *b == b'>') else {
            continue;
        };
        let mut values = tail[..end].split(',');
        let Some((delay, duration, flag)) = values
            .next()
            .zip(values.next())
            .zip(values.next())
            .map(|((a, b), c)| (a, b, c))
        else {
            continue;
        };
        let Some(delay) = uint(delay).filter(|d| *d <= MAX_MS) else {
            continue;
        };
        let Some(duration) = uint(duration).filter(|d| *d <= MAX_MS) else {
            continue;
        };
        if uint(flag).is_none() || values.next().is_some() {
            continue;
        }
        marks.push((
            index,
            start + end + 1,
            (line_ms + delay as f64) / 1000.0,
            duration as f64 / 1000.0,
        ));
    }

    let mut words = Vec::with_capacity(marks.len());
    let mut first_sung = None;
    if let Some(&(first, _, _, _)) = marks.first()
        && first > 0
    {
        words.push(LyricWord {
            time: line_ms / 1000.0,
            authored_time: line_ms / 1000.0,
            duration: 0.0,
            text: text[..first].into(),
        });
    }
    for (i, &(_, start, time, duration)) in marks.iter().enumerate() {
        let end = marks.get(i + 1).map_or(text.len(), |m| m.0);
        if start < end {
            first_sung.get_or_insert(time);
            words.push(LyricWord {
                time,
                authored_time: time,
                duration,
                text: text[start..end].into(),
            });
        }
    }
    (words, first_sung)
}

pub fn parse(raw: &str) -> Result<Vec<LyricLine>, String> {
    if raw.len() > MAX_INPUT_BYTES {
        return Err("歌词文件太大".into());
    }
    let raw = raw.trim_start_matches('\u{feff}');
    let authored_offset = offset(raw) / 1000.0;
    let mut lines = Vec::new();
    let mut text_bytes = 0usize;
    for line in raw.lines() {
        let line = line.trim();
        let Some((tag, after)) = bracket(line) else {
            continue;
        };
        if let Some((start, duration)) = krc_stamp(tag) {
            let (words, first_sung) = krc_words(after, start as f64);
            let authored_time = start as f64 / 1000.0;
            let text = if words.is_empty() {
                after.to_owned()
            } else {
                words.iter().map(|word| word.text.as_str()).collect()
            };
            if !text.trim().is_empty() {
                text_bytes = check_text_budget(text_bytes, text.len(), 1)?;
                lines.push(LyricLine {
                    time: authored_time,
                    authored_time,
                    authored_offset,
                    seek_time: first_sung.unwrap_or(authored_time),
                    duration: duration as f64 / 1000.0,
                    text,
                    words,
                });
            }
        } else if let Some(start) = lrc_ms(tag) {
            let mut times = vec![start];
            let mut text = after;
            while let Some((tag, after)) = bracket(text) {
                let Some(time) = lrc_ms(tag) else {
                    break;
                };
                if lines.len() + times.len() >= MAX_LINES {
                    return Err("歌词行数过多".into());
                }
                times.push(time);
                text = after;
            }
            let text = text.trim();
            if !text.is_empty() {
                text_bytes = check_text_budget(text_bytes, text.len(), times.len())?;
                lines.extend(times.into_iter().map(|time| LyricLine {
                    time: time / 1000.0,
                    authored_time: time / 1000.0,
                    authored_offset,
                    seek_time: time / 1000.0,
                    duration: 0.0,
                    text: text.into(),
                    words: Vec::new(),
                }));
            }
        }
        if lines.len() > MAX_LINES {
            return Err("歌词行数过多".into());
        }
    }
    for line in &mut lines {
        line.apply_display_offset(0.0);
    }
    // Stable sorting retains the source order for simultaneous lyrics.
    lines.sort_by(|a, b| a.time.total_cmp(&b.time));
    Ok(lines)
}

fn check_text_budget(total: usize, line: usize, copies: usize) -> Result<usize, String> {
    let bytes = total.saturating_add(line.saturating_mul(copies));
    if bytes > MAX_OUTPUT_TEXT_BYTES {
        return Err("歌词展开后太大".into());
    }
    Ok(bytes)
}

pub fn replace_text(line: &mut LyricLine, text: String) {
    if line.text.chars().count() == text.chars().count() {
        let mut chars = text.chars();
        for word in &mut line.words {
            word.text = chars.by_ref().take(word.text.chars().count()).collect();
        }
    } else {
        // We cannot reliably align a length-changing phrase conversion to the
        // original word markers. Preserve the text and fall back to line timing.
        line.words.clear();
    }
    line.text = text;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_offsets_and_repeated_stamps_across_formats() {
        let source =
            "\u{feff}[OFFSET:50]\r\n[00:01.1][00:04.110]重唱\r\n[2100,300]<0,200,0>逐<200,100,0>字";
        let lines = parse(source).unwrap();
        assert_eq!(
            lines
                .iter()
                .map(|line| line.text.as_str())
                .collect::<Vec<_>>(),
            ["重唱", "逐字", "重唱"]
        );
        assert_eq!(lines[0].time, 1.15);
        assert_eq!(lines[1].words[1].time, 2.35);
        assert_eq!(lines[0].seek_time, 1.1);
    }

    #[test]
    fn next_document_krc_11_separates_display_offset_and_seek() {
        let mut line = parse("[offset:-250]\n[1000,200]<0,100,0>A<100,100,0>B")
            .unwrap()
            .remove(0);
        assert_eq!(line.authored_time, 1.0);
        assert_eq!(line.time, 0.75);
        assert_eq!(line.words[0].time, 0.75);
        assert_eq!(line.seek_time, 1.0);
        line.apply_display_offset(0.1);
        assert_eq!(line.time, 0.65);
        assert_eq!(line.words[0].time, 0.65);
        assert_eq!(line.seek_time, 1.0);
        line.apply_display_offset(0.0);
        assert_eq!(line.time, 0.75);
    }

    #[test]
    fn double_click_targets_the_first_sung_word_even_after_text_conversion() {
        let mut line = parse("[offset:100]\n[1000,500]<200,300,0>字")
            .unwrap()
            .remove(0);
        assert_eq!(line.time, 1.1);
        assert_eq!(line.seek_time, 1.2);
        replace_text(&mut line, "两个字".into());
        assert!(line.words.is_empty());
        assert_eq!(line.seek_time, 1.2);
    }

    #[test]
    fn keeps_literal_markup_and_unicode() {
        let lines = parse("[1000,500]<0,100,0>你<3<100,400,0>好👋\n[00:02] [合唱]").unwrap();
        assert_eq!(lines[0].text, "你<3好👋");
        assert_eq!(lines[0].words[1].time, 1.1);
        assert_eq!(lines[1].text, "[合唱]");
    }

    #[test]
    fn conversion_remaps_words_or_falls_back_to_line_timing() {
        let mut line = parse("[0,900]<0,200,0>歌<200,700,0>詞").unwrap().remove(0);
        replace_text(&mut line, "歌词".into());
        assert_eq!(line.words[1].text, "词");
        assert_eq!(line.words[1].time, 0.2);
        replace_text(&mut line, "一行新歌词".into());
        assert_eq!(line.text, "一行新歌词");
        assert!(line.words.is_empty());
    }

    #[test]
    fn keeps_word_durations_independent_of_onsets_through_conversion() {
        let mut short = parse("[1000,1000]<0,250,0>試<500,500,0>驗")
            .unwrap()
            .remove(0);
        let mut long = parse("[1000,1000]<0,500,0>試<500,500,0>驗")
            .unwrap()
            .remove(0);
        for line in [&mut short, &mut long] {
            replace_text(line, "试验".into());
            assert_eq!(line.duration, 1.0);
            assert_eq!(line.words[0].time, 1.0);
            assert_eq!(line.words[1].time, 1.5);
            assert_eq!(line.words[1].duration, 0.5);
        }
        let fill = |word: &LyricWord| ((1.375 - word.time) / word.duration).clamp(0.0, 1.0);
        assert_eq!((fill(&short.words[0]), fill(&long.words[0])), (1.0, 0.75));
        assert_eq!(fill(&long.words[1]), 0.0);
        replace_text(&mut short, "文字长度改变".into());
        assert!(short.words.is_empty());
        assert_eq!(short.duration, 1.0);
        assert_eq!(parse("[00:01]无时长").unwrap()[0].duration, 0.0);
    }

    #[test]
    fn bounds_expanded_text() {
        assert!(check_text_budget(MAX_OUTPUT_TEXT_BYTES - 1, 1, 1).is_ok());
        assert!(check_text_budget(MAX_OUTPUT_TEXT_BYTES - 1, 1, 2).is_err());
        assert!(check_text_budget(0, usize::MAX, 2).is_err());
    }

    #[test]
    fn rejects_oversized_input_and_ignores_invalid_timestamps() {
        assert!(parse(&"a".repeat(MAX_INPUT_BYTES + 1)).is_err());
        let lines = parse("[ti:标题]\n[18446744073709551615:59]无效\n[00:00]有效").unwrap();
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].text, "有效");
    }
}
