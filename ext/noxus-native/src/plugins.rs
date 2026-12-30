//! Open .echomod archives and installation state share one SQLite transaction.
mod archive;
mod engine;
pub(crate) mod relay;
mod services;
use crate::storage::{background, open, root};
use nsh_core::prelude::*;

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};

const MAX: u64 = 64 << 20;
const SCHEMA: &str = "
CREATE TABLE preferences(k TEXT PRIMARY KEY,v TEXT NOT NULL);
CREATE TABLE private_data(owner TEXT, k TEXT, v TEXT NOT NULL,
 PRIMARY KEY(owner,k)) WITHOUT ROWID;";
static DB: Mutex<Option<Connection>> = Mutex::new(None);

async fn database<T: Send + 'static>(
    f: impl FnOnce(&mut Connection) -> rusqlite::Result<T> + Send + 'static,
) -> Result<T, String> {
    background(move || {
        let mut lock = DB.lock().map_err(|_| "插件数据库不可用")?;
        let error = |e: rusqlite::Error| format!("插件数据库异常 · {e}");
        if lock.is_none() {
            let connection=open(&root(false)?.join("plugins.db"), SCHEMA).map_err(error)?;
            connection.execute_batch("CREATE TABLE IF NOT EXISTS archives(digest TEXT PRIMARY KEY, bytes BLOB NOT NULL);").map_err(error)?;
            *lock=Some(connection);
        }
        f(lock.as_mut().unwrap()).map_err(error)
    })
    .await
}

fn inbox() -> Result<PathBuf, String> {
    let dir = root(false)?.with_file_name("plugins");
    fs::create_dir_all(&dir).map_err(|_| "无法创建插件目录")?;
    Ok(dir)
}

fn package_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("echomod"))
}

fn read_package(path: &Path) -> Result<Vec<u8>, String> {
    if !package_path(path)
        || !path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= MAX)
    {
        return Err("请选择 64 MiB 以内的 .echomod 普通文件".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .and_then(|f| f.take(MAX + 1).read_to_end(&mut bytes))
        .map_err(|_| "读取插件包失败")?;
    if bytes.len() as u64 > MAX {
        return Err("插件包过大".into());
    }
    Ok(bytes)
}

fn inspect_package(bytes: &[u8]) -> Result<Value, String> {
    let package = archive::parse(bytes)?;
    engine::syntax(package.source)?;
    let mut info = serde_json::to_value(package.manifest).map_err(|_| "插件声明错误")?;
    info["digest"] = json!(package.digest);
    if let Some(signer) = package.signer {
        info["signer"] = json!(signer);
    }
    Ok(info)
}

#[module]
/// Open package preflight and application-owned extension state.
pub struct PluginStore;
#[module]
impl PluginStore {
    /// Local inbox for open .echomod packages.
    pub async fn directory() -> Result<String, String> {
        background(|| Ok(inbox()?.to_string_lossy().into_owned())).await
    }
    /// Choose files or scan the inbox without running them.
    pub async fn packages(pick: bool) -> Result<Vec<String>, String> {
        if pick {
            return Ok(rfd::AsyncFileDialog::new()
                .add_filter("Noxus", &["echomod"])
                .pick_files()
                .await
                .unwrap_or_default()
                .into_iter()
                .map(|f| f.path().to_string_lossy().into_owned())
                .collect());
        }
        background(|| {
            let mut files = fs::read_dir(inbox()?)
                .map_err(|_| "无法打开插件目录")?
                .flatten()
                .map(|f| f.path())
                .filter(|p| package_path(p))
                .map(|p| p.to_string_lossy().into_owned())
                .take(100)
                .collect::<Vec<_>>();
            files.sort();
            Ok(files)
        })
        .await
    }
    /// Read one bounded regular file.
    pub async fn read_package(path: String) -> Result<Vec<u8>, String> {
        background(move || {
            let file = if path.starts_with("file:") {
                url::Url::parse(&path)
                    .ok()
                    .and_then(|u| u.to_file_path().ok())
                    .ok_or("无效文件路径")?
            } else {
                PathBuf::from(path)
            };
            read_package(&file)
        })
        .await
    }
    /// Read metadata and check syntax. This never executes plugin code.
    pub async fn inspect(bytes: Vec<u8>) -> Result<Value, String> {
        background(move || inspect_package(&bytes)).await
    }
    /// Commit the active manifest, optional trial snapshot and archive atomically.
    pub async fn commit(value: String, bytes: Vec<u8>) -> Result<(), String> {
        let digest = if bytes.is_empty() {
            None
        } else {
            if bytes.len() as u64 > MAX {
                return Err("插件包过大".into());
            }
            Some(background(move || Ok((archive::hash(&bytes), bytes))).await?)
        };
        database(move |db| {
            let tx = db.transaction()?;
            if let Some((hash, bytes)) = digest {
                tx.execute(
                    "INSERT OR REPLACE INTO archives VALUES(?,?)",
                    params![hash, bytes],
                )?;
            }
            tx.execute(
                "INSERT OR REPLACE INTO preferences VALUES('open-mods',?)",
                [&value],
            )?;
            // A trial keeps its predecessor until the first successful activation.
            tx.execute(
                "DELETE FROM archives WHERE digest NOT IN (
              SELECT json_extract(value,'$.digest') FROM json_each(?1,'$.items')
              UNION SELECT json_extract(value,'$.previous.digest') FROM json_each(?1,'$.items')
              WHERE json_extract(value,'$.previous.digest') IS NOT NULL)",
                [&value],
            )?;
            tx.commit()
        })
        .await
    }
    /// Start a new isolated runtime only for a checked, installed archive.
    pub async fn launch(id: String, digest: String) -> Result<String, String> {
        let (bytes, digest) = database(move |db| {
            db.query_row(
                "SELECT bytes FROM archives WHERE digest=?",
                [&digest],
                |r| r.get(0),
            )
            .map(|b: Vec<u8>| (b, digest))
        })
        .await?;
        background(move || {
            let mut pkg = archive::parse(&bytes)?;
            if pkg.digest != digest {
                return Err("已安装插件内容损坏".into());
            }
            if pkg.manifest.id != id {
                return Err("插件身份不匹配".into());
            }
            let token = engine::start(std::mem::take(&mut pkg.source))?;
            services::register(&token, pkg)?;
            Ok(token)
        })
        .await
    }
    /// Perform a bounded HTTP operation for one active installation.
    pub async fn request(token: String, id: String, options: Value) -> Result<Value, String> {
        services::request(token, id, options).await
    }
    /// Cancel only the matching operation.
    pub fn cancel_request(token: String, id: String) {
        services::cancel(&token, &id)
    }
    /// Return a dimension-checked packaged image.
    pub async fn asset(token: String, key: String) -> Result<String, String> {
        background(move || services::image(&token, &key)).await
    }
    /// Prompt for the exact native executable before launch.
    pub async fn helper_start(token: String) -> Result<(), String> {
        services::launch(token).await
    }
    /// Exchange bounded JSON lines with the current helper.
    pub async fn helper(token: String, op: String, data: String) -> Result<Vec<String>, String> {
        background(move || services::exchange(&token, &op, data)).await
    }
    /// Deliver one bounded event to the worker.
    pub async fn dispatch(token: String, event: String) -> Result<String, String> {
        background(move || engine::send(token, event)).await
    }
    /// Dropping the channel also drops the plugin VM, its heap and pending jobs.
    pub async fn terminate(token: String) -> Result<(), String> {
        background(move || {
            services::release(&token);
            engine::stop(token);
            Ok(())
        })
        .await
    }
    /// Platform and CPU of the current host.
    pub fn target() -> String {
        let arch = match std::env::consts::ARCH {
            "aarch64" => "arm64",
            "x86_64" => "x64",
            s => s,
        };
        format!("{}-{arch}", std::env::consts::OS)
    }
    /// Allocate an opaque installation or data identity.
    pub fn identity() -> String {
        uuid::Uuid::new_v4().to_string()
    }
    /// Read a host policy record.
    pub async fn get(key: String) -> Result<Option<String>, String> {
        database(move |db| {
            db.query_row("SELECT v FROM preferences WHERE k=?", [key], |r| r.get(0))
                .optional()
        })
        .await
    }
    /// Replace a host policy record atomically.
    pub async fn put(key: String, value: String) -> Result<(), String> {
        database(move |db| {
            db.execute(
                "INSERT OR REPLACE INTO preferences VALUES(?,?)",
                params![key, value],
            )
            .map(|_| ())
        })
        .await
    }
    /// Export an installed package for a user-selected portable backup.
    pub async fn archive_data(digest: String) -> Result<String, String> {
        use base64::{Engine, engine::general_purpose::STANDARD};
        let bytes: Vec<u8> = database(move |db| {
            db.query_row("SELECT bytes FROM archives WHERE digest=?", [digest], |r| {
                r.get(0)
            })
        })
        .await?;
        background(move || Ok(STANDARD.encode(bytes))).await
    }
    /// Stage a restored package in the inbox. It still needs normal user installation and grants.
    pub async fn stage_archive(id: String, digest: String, data: String) -> Result<(), String> {
        use base64::{Engine, engine::general_purpose::STANDARD};
        background(move || {
            if data.len() > 90 << 20 {
                return Err("安装包过大".into());
            }
            let bytes = STANDARD.decode(data).map_err(|_| "备份中的安装包损坏")?;
            let package = archive::parse(&bytes)?;
            if package.digest != digest || package.manifest.id != id {
                return Err("备份中的插件与摘要不一致".into());
            }
            engine::syntax(package.source)?;
            let dir = inbox()?;
            let file = dir.join(format!("{id}-{}.echomod", &digest[..16]));
            let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|_| "无法写入插件目录")?;
            std::io::Write::write_all(&mut tmp, &bytes).map_err(|_| "无法暂存插件")?;
            if let Err(e) = tmp.persist_noclobber(file) {
                if e.error.kind() != std::io::ErrorKind::AlreadyExists {
                    return Err("无法暂存插件".into());
                }
            }
            Ok(())
        })
        .await
    }
    /// Export one installed plugin's private values after an explicit selection.
    pub async fn export_values(owner: String) -> Result<Value, String> {
        database(move |db| {
            let mut statement = db
                .prepare("SELECT k,v FROM private_data WHERE owner=? AND k NOT LIKE 'account.%'")?;
            let mut data = serde_json::Map::new();
            let mut size = 0;
            for pair in statement.query_map([owner], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })? {
                let (key, value) = pair?;
                size += key.len() + value.len();
                if size > 16 << 20 {
                    return Err(rusqlite::Error::InvalidQuery);
                }
                data.insert(key, Value::String(value));
            }
            Ok(Value::Object(data))
        })
        .await
    }

    /// Merge selected data into host-resolved identities in one transaction.
    pub async fn import_values(data: String) -> Result<(), String> {
        type Rows = std::collections::BTreeMap<String, std::collections::BTreeMap<String, String>>;
        if data.len() > 16 << 20 {
            return Err("插件数据过大".into());
        }
        let owners: Rows = serde_json::from_str(&data).map_err(|_| "插件数据无效")?;
        database(move |db| {
            let tx = db.transaction()?;
            for (owner, values) in owners {
                for (key, value) in values {
                    if key.starts_with("account.") {
                        continue;
                    }
                    if key.is_empty() || key.len() > 256 || value.len() > 1 << 20 {
                        return Err(rusqlite::Error::InvalidQuery);
                    }
                    tx.execute(
                        "INSERT OR REPLACE INTO private_data VALUES(?,?,?)",
                        params![owner, key, value],
                    )?;
                }
            }
            tx.commit()
        })
        .await
    }
    /// Read one private value.
    pub async fn data_read(owner: String, key: String) -> Result<Option<String>, String> {
        database(move |db| {
            db.query_row(
                "SELECT v FROM private_data WHERE owner=? AND k=?",
                params![owner, key],
                |r| r.get(0),
            )
            .optional()
        })
        .await
    }
    /// Write one private value or remove it with null.
    pub async fn data_write(
        owner: String,
        key: String,
        value: Option<String>,
    ) -> Result<(), String> {
        if key.is_empty()
            || key.len() > 256
            || value.as_ref().is_some_and(|s| s.len() > 1024 * 1024)
        {
            return Err("键名或插件数据超出限制".into());
        }
        database(move |db| {
            if let Some(v) = value {
                db.execute(
                    "INSERT OR REPLACE INTO private_data VALUES(?,?,?)",
                    params![owner, key, v],
                )?;
            } else {
                db.execute(
                    "DELETE FROM private_data WHERE owner=? AND k=?",
                    params![owner, key],
                )?;
            }
            Ok(())
        })
        .await
    }
    /// Count private entries and bytes.
    pub async fn data_size(owner: String) -> Result<Value, String> {
        database(move |db| {
            db.query_row(
                "SELECT count(*),coalesce(sum(length(cast(v AS blob))),0) FROM private_data WHERE owner=?",
                [owner],
                |r| Ok(json!({"keys":r.get::<_,i64>(0)?,"bytes":r.get::<_,i64>(1)?})),
            )
        }).await
    }
    /// Clear one data partition.
    pub async fn data_clear(owner: String) -> Result<(), String> {
        database(move |db| {
            db.execute("DELETE FROM private_data WHERE owner=?", [owner])
                .map(|_| ())
        })
        .await
    }
    /// Snapshot a partition for a trial build.
    pub async fn data_copy(owner: String, destination: String) -> Result<(), String> {
        database(move |db| {
            db.execute(
                "INSERT INTO private_data SELECT ?,k,v FROM private_data WHERE owner=?",
                params![destination, owner],
            )
            .map(|_| ())
        })
        .await
    }
}

#[cfg(test)]
mod tests;
