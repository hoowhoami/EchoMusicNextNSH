//! Durable state and disposable catalog metadata. Only app state is addressable from JS.
#[path = "storage_logs.rs"]
mod logs;
use crate::RUNTIME;
use nsh_core::prelude::*;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
type DbResult<T> = rusqlite::Result<T>;
const APP: &str = "com.hoowhoami.noxus";
pub(super) const DATA: &str = "CREATE TABLE settings(name TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE records(name TEXT NOT NULL,idx INTEGER NOT NULL,value TEXT NOT NULL,PRIMARY KEY(name,idx)) WITHOUT ROWID;
 CREATE TABLE device(id INTEGER PRIMARY KEY CHECK(id=1),value TEXT NOT NULL);
 CREATE TABLE account(id INTEGER PRIMARY KEY CHECK(id=1),uid TEXT NOT NULL,token TEXT NOT NULL,profile TEXT NOT NULL);";
const CACHE: &str =
    "CREATE TABLE metadata(key TEXT PRIMARY KEY,updated INTEGER NOT NULL,value TEXT NOT NULL);";
#[path = "reset.rs"]
mod reset;
pub(super) fn root(cache: bool) -> Result<PathBuf, String> {
    static FIRST: std::sync::OnceLock<Result<(), String>> = std::sync::OnceLock::new();
    FIRST
        .get_or_init(|| {
            reset::apply(&location(false)?, &location(true)?)
                .map_err(|_| "清除应用数据失败，请检查本机目录权限".to_string())
        })
        .clone()?;
    location(cache)
}
fn location(cache: bool) -> Result<PathBuf, String> {
    if let Some(test) = std::env::var_os("NOXUS_TEST_ROOT") {
        return Ok(PathBuf::from(test).join("db"));
    }
    let base = if cache {
        dirs::cache_dir()
    } else {
        dirs::data_local_dir()
    };
    base.map(|p| p.join(APP).join("db"))
        .ok_or("无法确定本地存储目录".into())
}
pub fn open(path: &Path, schema: &str) -> DbResult<Connection> {
    let dir = path
        .parent()
        .ok_or(rusqlite::Error::InvalidPath(path.to_owned()))?;
    std::fs::create_dir_all(dir).map_err(|_| rusqlite::Error::InvalidPath(dir.to_owned()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))
            .map_err(|_| rusqlite::Error::InvalidPath(dir.to_owned()))?;
        std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .mode(0o600)
            .open(path)
            .map_err(|_| rusqlite::Error::InvalidPath(path.to_owned()))?;
    }
    let mut c = Connection::open(path)?;
    c.busy_timeout(Duration::from_secs(5))?;
    c.execute_batch(
        "PRAGMA journal_mode=WAL;
         PRAGMA synchronous=NORMAL;
         PRAGMA foreign_keys=ON;
         PRAGMA secure_delete=ON;
         PRAGMA cache_size=-512;
         PRAGMA temp_store=FILE;",
    )?;
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let v: i64 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if v == 0 {
        tx.execute_batch(schema)?;
        tx.pragma_update(None, "user_version", 1)?;
    } else if v != 1 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    if schema == DATA {
        tx.execute_batch(crate::library::SCHEMA)?;
        tx.execute_batch(crate::account::SCHEMA)?;
    }
    tx.commit()?;
    Ok(c)
}
static STATE: Mutex<Option<Connection>> = Mutex::new(None);
static META: Mutex<Option<Connection>> = Mutex::new(None);
pub fn run<T>(cache: bool, f: impl FnOnce(&mut Connection) -> DbResult<T>) -> Result<T, String> {
    let mut db = if cache { &META } else { &STATE }
        .lock()
        .map_err(|_| "数据库不可用")?;
    let error = |_: rusqlite::Error| "本地数据库读写失败".to_string();
    if db.is_none() {
        let (file, schema) = if cache {
            ("cache.db", CACHE)
        } else {
            ("noxus.db", DATA)
        };
        *db = Some(open(&root(cache)?.join(file), schema).map_err(error)?);
    }
    f(db.as_mut().unwrap()).map_err(error)
}
pub async fn background<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    RUNTIME
        .spawn_blocking(f)
        .await
        .map_err(|_| "本地数据服务不可用")?
}
fn collection(k: &str) -> bool {
    matches!(
        k,
        "files" | "queue" | "favorites" | "history" | "priorities" | "searches"
    )
}
fn save(c: &mut Connection, k: &str, s: &str) -> DbResult<()> {
    let value: Value = serde_json::from_str(s).map_err(|_| rusqlite::Error::InvalidQuery)?;
    let tx = c.transaction()?;
    let mut setting = s;
    if collection(k) {
        let rows = value.as_array().ok_or(rusqlite::Error::InvalidQuery)?;
        let mut upsert = tx.prepare_cached(
            "INSERT INTO records(name,idx,value) VALUES(?1,?2,?3)
             ON CONFLICT(name,idx) DO UPDATE SET value=excluded.value WHERE value<>excluded.value",
        )?;
        for (i, item) in rows.iter().enumerate() {
            upsert.execute(params![k, i, item.to_string()])?;
        }
        tx.execute(
            "DELETE FROM records WHERE name=?1 AND idx>=?2",
            params![k, rows.len()],
        )?;
        setting = "[]";
    }
    tx.execute(
        "INSERT INTO settings VALUES(?1,?2) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
        params![k, setting],
    )?;
    tx.commit()
}
fn read(c: &Connection, k: &str) -> DbResult<Option<String>> {
    let saved: Option<String> = c
        .query_row("SELECT value FROM settings WHERE name=?1", [k], |r| {
            r.get(0)
        })
        .optional()?;
    if !collection(k) || saved.is_none() {
        return Ok(saved);
    }
    let mut stmt = c.prepare_cached("SELECT value FROM records WHERE name=?1 ORDER BY idx")?;
    let mut result = String::from("[");
    for row in stmt.query_map([k], |r| r.get::<_, String>(0))? {
        if result.len() > 1 {
            result.push(',')
        }
        result.push_str(&row?);
    }
    result.push(']');
    Ok(Some(result))
}
#[module]
/// SQLite-backed preferences and ordered collections.
pub struct AppData;
fn theme_picture_data(path: &Path) -> Result<Value, String> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use std::io::Read;
    const LIMIT: u64 = 32 * 1024 * 1024;
    let url = url::Url::from_file_path(path).map_err(|_| "图片路径无效")?;
    let f = std::fs::File::open(path).map_err(|_| "无法打开图片")?;
    if !f.metadata().is_ok_and(|m| m.is_file() && m.len() <= LIMIT) {
        return Err("请选择不超过 32 MB 的图片".into());
    }
    let mut bytes = Vec::new();
    f.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "无法读取图片")?;
    if bytes.len() as u64 > LIMIT {
        return Err("图片过大".into());
    }
    let format = image::guess_format(&bytes).map_err(|_| "图片格式无效")?;
    if !matches!(
        format,
        image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::WebP
    ) {
        return Err("需要 JPEG、PNG 或 WebP 图片".into());
    }
    let dimensions = image::ImageReader::with_format(std::io::Cursor::new(&bytes), format)
        .into_dimensions()
        .map_err(|_| "图片损坏")?;
    if u64::from(dimensions.0) * u64::from(dimensions.1) > 64_000_000 {
        return Err("图片尺寸过大".into());
    }
    Ok(json!([
        url.as_str(),
        format!(
            "data:{};base64,{}",
            format.to_mime_type(),
            STANDARD.encode(bytes)
        )
    ]))
}
#[module]
impl AppData {
    /// Clear managed app databases, impulse copies and logs on the next start.
    pub async fn reset_on_restart() -> Result<(), String> {
        background(|| reset::schedule(&root(false)?).map_err(|_| "无法安排清除数据".to_string()))
            .await
    }
    /// Append redacted structured events to the bounded application log.
    pub async fn log_events(events: String) -> Result<(), String> {
        background(move || logs::append(events)).await
    }
    /// Reveal the host's fixed log folder.
    pub async fn reveal_logs() -> Result<(), String> {
        background(logs::show).await
    }
    /// Save a report and optional local logs to a user-selected ZIP.
    pub async fn export_report(report: String, include_logs: bool) -> Result<bool, String> {
        let Some(file) = rfd::AsyncFileDialog::new()
            .add_filter("ZIP", &["zip"])
            .set_file_name("Noxus-diagnostics.zip")
            .save_file()
            .await
        else {
            return Ok(false);
        };
        let bytes = background(move || logs::archive(report, include_logs)).await?;
        file.write(&bytes).await.map_err(|_| "无法保存诊断包")?;
        Ok(true)
    }
    /// Automated hosts must not register system-wide shortcuts or create status items.
    pub fn isolated_host() -> bool {
        std::env::var_os("NOXUS_TEST_ROOT").is_some()
    }

    /// Change only this application's Dock visibility, never the test host's.
    pub fn set_dock_hidden(hidden: bool) {
        #[cfg(target_os = "macos")]
        if std::env::var_os("NOXUS_TEST_ROOT").is_none() {
            unsafe extern "C" {
                fn noxus_set_dock_hidden(hidden: bool);
            }
            // SAFETY: the adapter captures a boolean and schedules AppKit on the main queue.
            unsafe { noxus_set_dock_hidden(hidden) }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = hidden;
    }
    /// The disposable cache is separate from account, library and preference databases.
    pub async fn cache_stats(clear: bool) -> Result<Value, String> {
        background(move || {
            run(true, |c| {
                if clear {
                    c.execute("DELETE FROM metadata", [])?;
                }
                c.query_row(
                    "SELECT count(*), coalesce(sum(length(cast(value as blob))),0) FROM metadata",
                    [],
                    |r| Ok(json!({"entries":r.get::<_,i64>(0)?, "bytes":r.get::<_,i64>(1)?})),
                )
            })
        })
        .await
    }

    /// Load only the last chosen wallpaper or a new one from the system picker.
    /// The renderer needs no filesystem grant for the user's photo folders.
    pub async fn theme_picture(select: bool) -> Result<Option<Value>, String> {
        let path = if select {
            let Some(file) = rfd::AsyncFileDialog::new()
                .set_title("选择背景图片")
                .add_filter("图片", &["jpg", "jpeg", "png", "webp"])
                .pick_file()
                .await
            else {
                return Ok(None);
            };
            file.path().to_owned()
        } else {
            let Some(shell) = Self::read("shell".into()).await? else {
                return Ok(None);
            };
            let saved: Value = serde_json::from_str(&shell).map_err(|_| "无法恢复背景图片")?;
            let Some(uri) = saved
                .pointer("/appearance/profiles/custom/image")
                .and_then(Value::as_str)
            else {
                return Ok(None);
            };
            url::Url::parse(uri)
                .ok()
                .and_then(|url| url.to_file_path().ok())
                .ok_or("图片路径无效")?
        };
        background(move || theme_picture_data(&path).map(Some)).await
    }
    /// Import a bounded JSON document selected by the user, never an arbitrary path.
    pub async fn import_json() -> Result<Option<String>, String> {
        let Some(file) = rfd::AsyncFileDialog::new()
            .add_filter("JSON", &["json"])
            .pick_file()
            .await
        else {
            return Ok(None);
        };
        background(move || {
            use std::io::Read;
            let mut data = String::new();
            const MAX: u64 = 128 * 1024 * 1024;
            let f = std::fs::File::open(file.path()).map_err(|_| "无法打开文件")?;
            if !f.metadata().is_ok_and(|m| m.is_file() && m.len() <= MAX) {
                return Err("请选择不超过 128 MB 的文件".into());
            }
            f.take(MAX + 1)
                .read_to_string(&mut data)
                .map_err(|_| "无法读取文件")?;
            if data.len() as u64 > MAX {
                return Err("文件过大".into());
            }
            Ok(Some(data))
        })
        .await
    }

    /// Save preferences through the system save dialog.
    pub async fn export_json(data: String) -> Result<bool, String> {
        if data.len() > 128 << 20 {
            return Err("备份不能超过 128 MB".into());
        }
        let Some(file) = rfd::AsyncFileDialog::new()
            .add_filter("JSON", &["json"])
            .set_file_name("Noxus.json")
            .save_file()
            .await
        else {
            return Ok(false);
        };
        file.write(data.as_bytes())
            .await
            .map_err(|_| "无法保存文件")?;
        Ok(true)
    }

    /// Installed family names, never local font paths.
    pub async fn font_families() -> Result<Vec<String>, String> {
        background(|| {
            #[cfg(target_os = "macos")]
            let families = unsafe {
                unsafe extern "C" {
                    fn noxus_system_families() -> *mut std::ffi::c_char;
                    fn free(ptr: *mut std::ffi::c_void);
                }
                let raw = noxus_system_families();
                if raw.is_null() { return Err("读取字体失败".into()); }
                let names = std::ffi::CStr::from_ptr(raw).to_string_lossy().into_owned();
                free(raw.cast());
                names
            };
            #[cfg(not(target_os = "macos"))]
            let families = {
                #[cfg(windows)]
                let command = std::process::Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;Add-Type -AssemblyName System.Drawing;[System.Drawing.FontFamily]::Families.Name"]).output();
                #[cfg(not(windows))]
                let command = std::process::Command::new("fc-list").args(["--format", "%{family[0]}\n"]).output();
                let output = command.map_err(|_| "读取字体失败")?;
                String::from_utf8_lossy(&output.stdout).into_owned()
            };
            let mut result:Vec<_> = families.lines().filter(|s| !s.starts_with('.') && !s.is_empty()).map(str::to_owned).collect();
            result.sort();
            result.dedup();
            Ok(result)
        }).await
    }

    /// Read an app value as JSON. Account tables are private.
    pub async fn read(name: String) -> Result<Option<String>, String> {
        background(move || run(false, |c| read(c, &name))).await
    }
    /// Replace a value transactionally, splitting ordered collections by row.
    pub async fn write(name: String, value: String) -> Result<(), String> {
        background(move || run(false, |c| save(c, &name, &value))).await
    }
}
fn cached_metadata(c: &mut Connection, key: &str, fresh: Option<Value>) -> DbResult<Option<Value>> {
    const TTL: i64 = 7 * 24 * 60 * 60;
    const CAPACITY: i64 = 512;
    if let Some(data) = fresh {
        let tx = c.transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO metadata VALUES(?1,unixepoch(),?2)",
            params![key, data.to_string()],
        )?;
        tx.execute(
            "DELETE FROM metadata WHERE updated < unixepoch()-?1 OR rowid IN (
                SELECT rowid FROM metadata ORDER BY updated DESC,rowid DESC LIMIT -1 OFFSET ?2
            )",
            params![TTL, CAPACITY],
        )?;
        tx.commit()?;
        return Ok(None);
    }
    let raw: Option<String> = c
        .query_row(
            "SELECT value FROM metadata WHERE key=?1 AND updated >= unixepoch()-?2",
            params![key, TTL],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
}

pub async fn metadata(key: String, fresh: Option<Value>) -> Option<Value> {
    background(move || run(true, |c| cached_metadata(c, &key, fresh)))
        .await
        .ok()
        .flatten()
}

pub fn device(c: &Connection) -> DbResult<Value> {
    let id = uuid::Uuid::new_v4().simple().to_string();
    let data = json!({
        "mid": id, "dfid": "-", "device_name": "Noxus",
        "guid": uuid::Uuid::new_v4().to_string(),
        "mac": format!("02:{}:{}:{}:{}:{}", &id[..2], &id[2..4], &id[4..6], &id[6..8], &id[8..10])
    });
    c.execute(
        "INSERT OR IGNORE INTO device VALUES(1,?1)",
        [data.to_string()],
    )?;
    let raw: String = c.query_row("SELECT value FROM device WHERE id=1", [], |r| r.get(0))?;
    serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_theme_picture_is_bounded_and_mime_checked() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("背景 #1.png");
        image::RgbaImage::new(2, 2).save(&file).unwrap();
        let value = theme_picture_data(&file).unwrap();
        let uri = url::Url::parse(value[0].as_str().unwrap()).unwrap();
        assert_eq!(uri.to_file_path().unwrap(), file);
        assert!(
            value[1]
                .as_str()
                .unwrap()
                .starts_with("data:image/png;base64,")
        );
        std::fs::write(&file, b"not an image").unwrap();
        assert!(theme_picture_data(&file).is_err());
    }
    #[test]
    fn cache_expires_and_evicts_oldest() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(CACHE).unwrap();
        for i in 0..513 {
            cached_metadata(&mut db, &i.to_string(), Some(json!(i))).unwrap();
        }
        assert_eq!(cached_metadata(&mut db, "0", None).unwrap(), None);
        assert_eq!(cached_metadata(&mut db, "1", None).unwrap(), Some(json!(1)));
        db.execute("UPDATE metadata SET updated=0 WHERE key='1'", [])
            .unwrap();
        assert_eq!(cached_metadata(&mut db, "1", None).unwrap(), None);
        assert_eq!(
            cached_metadata(&mut db, "512", None).unwrap(),
            Some(json!(512))
        );
    }

    #[test]
    fn reopen_large_state_and_replace_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("noxus.db");
        let mut db = open(&path, DATA).unwrap();
        let mid = device(&mut db).unwrap();
        let list = json!(vec!["界".repeat(400); 5000]).to_string();
        save(&mut db, "queue", &list).unwrap();
        save(&mut db, "shell", r#"{"rail":true}"#).unwrap();
        drop(db);
        let mut db = open(&path, DATA).unwrap();
        assert_eq!(device(&mut db).unwrap(), mid);
        assert_eq!(read(&db, "queue").unwrap(), Some(list));
        assert!(save(&mut db, "queue", "{}").is_err());
        save(&mut db, "queue", "[1,2]").unwrap();
        assert_eq!(read(&db, "queue").unwrap().as_deref(), Some("[1,2]"));
        assert_eq!(
            read(&db, "shell").unwrap().as_deref(),
            Some(r#"{"rail":true}"#)
        );
        assert_eq!(read(&db, "account").unwrap(), None);
    }
}
