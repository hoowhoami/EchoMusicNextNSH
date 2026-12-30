use crate::storage::{background, root};
use serde_json::{Value, json};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use uuid::Uuid;
const FORMATS: &[&str] = &[
    "irs", "wav", "wave", "flac", "aif", "aiff", "caf", "ogg", "oga", "mp3", "m4a", "aac", "opus",
];
const MAX: u64 = 32 << 20;
pub(super) fn directory() -> Result<PathBuf, String> {
    let dir = root(false)?.with_file_name("impulses");
    fs::create_dir_all(&dir).map_err(|_| "无法创建音效目录")?;
    Ok(dir)
}
pub fn valid(id: &str) -> bool {
    let Some((stem, ext)) = id.split_once('.') else {
        return false;
    };
    Uuid::parse_str(stem).is_ok_and(|uid| uid.to_string() == stem) && FORMATS.contains(&ext)
}
pub(super) fn path(id: &str) -> Result<PathBuf, String> {
    if !valid(id) {
        return Err("无效的音效文件标识".into());
    }
    let path = directory()?.join(id);
    if !path
        .symlink_metadata()
        .is_ok_and(|m| m.is_file() && m.len() <= MAX)
    {
        return Err("音效文件不可用".into());
    }
    Ok(path)
}
fn store(source: &Path, dir: &Path) -> Result<Value, String> {
    let ext = source
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !FORMATS.contains(&ext.as_str()) {
        return Err("不支持的音效文件格式".into());
    }
    let name = source
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .chars()
        .take(96)
        .collect::<String>();
    let file = fs::File::open(source).map_err(|_| "无法打开音效文件")?;
    if !file.metadata().is_ok_and(|m| m.is_file() && m.len() <= MAX) {
        return Err("音效文件不可超过 32 MB".into());
    }
    let id = format!("{}.{ext}", Uuid::new_v4());
    let target = dir.join(&id);
    let mut output = fs::File::create_new(&target).map_err(|_| "无法创建音效副本")?;
    let result = std::io::copy(&mut file.take(MAX + 1), &mut output);
    drop(output);
    if !result.is_ok_and(|len| len <= MAX)
        || echo_audio::validate_impulse(&target.to_string_lossy()).is_err()
    {
        let _ = fs::remove_file(target);
        return Err("无法解码音效，请选择有效的脉冲响应文件".into());
    }
    Ok(json!({"id":id,"name":name,"bytes":target.metadata().map_or(0,|m|m.len()),"source":"local"}))
}
pub(super) async fn pick() -> Result<Option<Value>, String> {
    let Some(source) = rfd::AsyncFileDialog::new()
        .add_filter("音效文件", FORMATS)
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    background(move || store(source.path(), &directory()?).map(Some)).await
}
#[test]
fn import_validates_content_and_manages_only_own_copies() {
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("demo.wav");
    fs::write(&src, b"invalid").unwrap();
    assert!(store(&src, dir.path()).is_err());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    let mut wav = b"RIFF".to_vec();
    wav.extend_from_slice(&2084u32.to_le_bytes());
    wav.extend_from_slice(
        b"WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\xbb\0\0\0\x77\x01\0\x02\0\x10\0data",
    );
    wav.extend_from_slice(&2048u32.to_le_bytes());
    wav.extend_from_slice(&32767i16.to_le_bytes());
    wav.resize(2092, 0);
    fs::write(&src, wav).unwrap();
    let imported = store(&src, dir.path()).unwrap();
    let id = imported["id"].as_str().unwrap();
    assert!(valid(id));
    assert!(!valid(&format!("../{id}")));
    assert!(!valid("demo.wav"));
    assert_eq!(
        fs::read(src).unwrap(),
        fs::read(dir.path().join(id)).unwrap()
    );
}
