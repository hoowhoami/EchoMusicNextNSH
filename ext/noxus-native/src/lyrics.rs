const CREDITS: &str = concat!(
    "^(作词|作曲|编曲|制作人|录音|混音|母带|出品|发行|企划|监制|和声|吉他|贝斯|鼓|",
    "键盘|弦乐|词|曲|编|唱片|OP|SP|原唱|翻唱|许可|音乐人|纯音乐|宣推|协作推广|",
    "策划|统筹|营销|推广|制作|配唱|和音|弦乐编写|人声录音|人声编辑)[：:]|^(Lyrics|",
    "Composed|Produced|Written|Arranged|Mixed|Mastered|Recorded|Performed) ",
    "by[：:]|^[『「【].*[』」】]$|未经著作权人许可|不得翻唱|翻录或使用|听歌就在"
);

// Evaluate once per document, outside the render clock. The regex engine
// limits compilation size and does not backtrack on user expressions.
pub fn filtered(pattern: &str, lines: &[String]) -> Result<Vec<u32>, String> {
    let rule = if pattern.trim().is_empty() {
        CREDITS
    } else {
        pattern
    };
    let regex = regex::RegexBuilder::new(rule)
        .size_limit(1024 * 1024)
        .build()
        .map_err(|e| {
            format!(
                "过滤表达式无效，{}",
                e.to_string().lines().last().unwrap_or_default()
            )
        })?;
    Ok(lines
        .iter()
        .enumerate()
        .filter_map(|(i, text)| regex.is_match(text).then_some(i as u32))
        .collect())
}

#[test]
fn filter_credits_without_losing_source_indices() {
    let rows = [
        "作词：测试",
        "曲线",
        "【说明】",
        "Written by: A",
        "普通文本",
    ]
    .map(str::to_owned);
    assert_eq!(filtered("", &rows).unwrap(), [0, 2, 3]);
    assert_eq!(filtered("^普通", &rows).unwrap(), [4]);
    assert!(filtered("[", &rows).is_err());
}
