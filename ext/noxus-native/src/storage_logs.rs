use super::root;
use std::{
    fs,
    io::{Cursor, Write},
    path::PathBuf,
    sync::Mutex,
};
static LOG: Mutex<()> = Mutex::new(());
fn folder() -> Result<PathBuf, String> {
    let path = root(false)?.with_file_name("logs");
    fs::create_dir_all(&path).map_err(|_| "无法创建日志目录")?;
    Ok(path)
}
pub(super) fn append(data: String) -> Result<(), String> {
    if data.len() > 128 * 1024 {
        return Err("日志超出长度限制".into());
    }
    let _guard = LOG.lock().map_err(|_| "日志服务不可用")?;
    let dir = folder()?;
    let path = dir.join("noxus.jsonl");
    if path.metadata().is_ok_and(|m| m.len() > 1024 * 1024) {
        let old = dir.join("previous.jsonl");
        if old.exists() {
            fs::remove_file(&old).map_err(|_| "无法清理旧日志")?
        }
        fs::rename(&path, old).map_err(|_| "无法归档运行日志")?;
    }
    let mut f = fs::OpenOptions::new()
        .append(true)
        .create(true)
        .open(path)
        .map_err(|_| "无法打开运行日志")?;
    writeln!(f, "{data}").map_err(|_| "无法写入运行日志".into())
}
pub(super) fn show() -> Result<(), String> {
    if std::env::var_os("NOXUS_TEST_ROOT").is_some() {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    let opener = "/usr/bin/open";
    #[cfg(target_os = "windows")]
    let opener = "explorer.exe";
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let opener = "xdg-open";
    std::process::Command::new(opener)
        .arg(folder()?)
        .status()
        .ok()
        .filter(|s| s.success())
        .map(|_| ())
        .ok_or("无法打开日志目录".into())
}
pub(super) fn archive(report: String, logs: bool) -> Result<Vec<u8>, String> {
    if report.len() > 128 * 1024 {
        return Err("诊断内容过长".into());
    }
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let mut add = |name: &str, bytes: &[u8]| -> Result<(), String> {
        writer
            .start_file(name, zip::write::SimpleFileOptions::default())
            .map_err(|_| "无法创建压缩包")?;
        writer
            .write_all(bytes)
            .map_err(|_| "写入诊断文件失败".into())
    };
    add("report.json", report.as_bytes())?;
    if logs {
        let sessions =
            serde_json::from_str::<serde_json::Value>(&report).map_err(|_| "诊断内容无效")?;
        let selected = sessions["sessions"].as_array().ok_or("未选择运行记录")?;
        let _guard = LOG.lock().map_err(|_| "日志服务不可用")?;
        let dir = folder()?;
        for name in ["previous.jsonl", "noxus.jsonl"] {
            let path = dir.join(name);
            if path
                .symlink_metadata()
                .is_ok_and(|m| m.is_file() && m.len() <= 2 << 20)
            {
                let data = fs::read_to_string(path).map_err(|_| "无法读取日志")?;
                let mut matching = String::new();
                for line in data.lines() {
                    if let Ok(entry) = serde_json::from_str::<serde_json::Value>(line) {
                        if entry["session"].is_u64() && selected.contains(&entry["session"]) {
                            matching.push_str(line);
                            matching.push('\n');
                        }
                    }
                }
                if !matching.is_empty() {
                    add(name, matching.as_bytes())?
                }
            }
        }
    }
    Ok(writer.finish().map_err(|_| "压缩诊断包失败")?.into_inner())
}
#[test]
fn export_without_logs_contains_only_the_report() {
    let data = archive("{}".into(), false).unwrap();
    let mut zip = zip::ZipArchive::new(Cursor::new(data)).unwrap();
    assert_eq!(zip.len(), 1);
    assert_eq!(zip.by_index(0).unwrap().name(), "report.json");
}
