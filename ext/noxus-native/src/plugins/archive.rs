//! The only package reader. Never extract user-controlled paths to disk.
use super::MAX;
use base64::{Engine, engine::general_purpose::STANDARD};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read},
};
use zip::ZipArchive;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Manifest {
    format: String,
    runtime: String,
    api: String,
    pub id: String,
    name: String,
    version: String,
    pub build: u64,
    #[serde(default)]
    features: Vec<String>,
    entry: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    changelog: String,
    #[serde(default)]
    platforms: Vec<String>,
    #[serde(default)]
    min_host_version: String,
    #[serde(default)]
    pub requires: Vec<String>,
    #[serde(default)]
    dependencies: Vec<String>,
    #[serde(default)]
    optional_dependencies: Vec<String>,
    #[serde(default)]
    conflicts: Vec<String>,
}

#[derive(Deserialize)]
struct Proof {
    key: String,
    signature: String,
}

pub(super) struct Package {
    pub manifest: Manifest,
    pub source: String,
    pub files: BTreeMap<String, Vec<u8>>,
    pub digest: String,
    pub signer: Option<String>,
}

fn id(value: &str) -> bool {
    value.len() <= 150
        && value.contains('.')
        && value.split('.').all(|part| {
            part.starts_with(|c: char| c.is_ascii_lowercase())
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}

fn path(name: &str) -> bool {
    name.len() <= 240
        && name.split('/').all(|s| {
            !s.is_empty()
                && !s.starts_with('.')
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
}

fn check(m: &Manifest) -> Result<(), String> {
    if m.format != "echomod" || m.runtime != "noxus-js" || m.api != "1.0" {
        return Err("插件运行环境或 API 不兼容".into());
    }
    if !id(&m.id)
        || m.name.trim().is_empty()
        || m.name.len() > 256
        || m.version.trim().is_empty()
        || m.version.len() > 64
        || m.build == 0
        || m.build > 9_007_199_254_740_991
        || !m.entry.ends_with(".js")
        || m.author.len() > 512
        || m.platforms.len() > 32
        || [&m.dependencies, &m.optional_dependencies, &m.conflicts]
            .iter()
            .any(|v| v.len() > 32 || v.iter().any(|s| !id(s) || *s == m.id))
    {
        return Err("插件声明无效，请检查 ID、版本、入口和依赖".into());
    }
    if m.features.iter().any(|key| {
        !matches!(
            key.as_str(),
            "ui.forms"
                | "ui.themes"
                | "ui.spectrum"
                | "backups.providers"
                | "net.request"
                | "process.messages"
                | "playback.remoteOutput"
                | "assets.images"
                | "storage.account"
        )
    }) {
        return Err("当前宿主缺少插件所需的 SDK 功能".into());
    }
    for (i, key) in m.requires.iter().enumerate() {
        if !matches!(
            key.as_str(),
            "playback.read"
                | "playback.control"
                | "lyrics.read"
                | "storage"
                | "audio.spectrum"
                | "assets"
                | "themes"
                | "network"
                | "backups"
                | "process"
                | "remoteOutput"
                | "remoteDirect"
        ) || m.requires[..i].contains(key)
        {
            return Err("插件申请了未知或重复的权限".into());
        }
    }
    Ok(())
}

pub(super) fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

pub(super) fn parse(bytes: &[u8]) -> Result<Package, String> {
    const INVALID: &str = "插件包格式错误";
    if bytes.len() as u64 > MAX || !bytes.starts_with(b"PK\x03\x04") {
        return Err(INVALID.into());
    }
    // Small single-disk ZIPs only. Bound directory allocation before opening,
    // and compare counts because ZIP readers may coalesce duplicate names.
    let eocd = bytes.len().checked_sub(22).ok_or(INVALID)?;
    let tail = &bytes[eocd..];
    if !tail.starts_with(b"PK\x05\x06") || tail[4..8] != [0; 4] || tail[20..] != [0; 2] {
        return Err(INVALID.into());
    }
    let count = u16::from_le_bytes([tail[10], tail[11]]) as usize;
    if count > 256 || tail[8..10] != tail[10..12] {
        return Err(INVALID.into());
    }
    let mut zip = ZipArchive::new(Cursor::new(bytes)).map_err(|_| INVALID)?;
    if zip.len() != count || zip.has_overlapping_files().map_err(|_| INVALID)? {
        return Err(INVALID.into());
    }
    let mut files = BTreeMap::new();
    let mut seen = std::collections::HashSet::new();
    let mut left = MAX;
    for i in 0..zip.len() {
        let file = zip.by_index(i).map_err(|_| INVALID)?;
        let name = file.name().trim_end_matches('/').to_owned();
        if file.is_symlink()
            || file.encrypted()
            || !path(&name)
            || !seen.insert(name.to_ascii_lowercase())
        {
            return Err("插件包包含重复或不安全的路径".into());
        }
        if file.is_dir() {
            continue;
        }
        let limit = left.min(match name.as_str() {
            "manifest.json" => 64 * 1024,
            "signature.json" => 1024,
            _ if name.ends_with(".js") => 1024 * 1024,
            _ => MAX,
        });
        let size = file.size();
        if size > limit {
            return Err("插件内容超出大小限制".into());
        }
        let mut data = Vec::new();
        file.take(limit + 1)
            .read_to_end(&mut data)
            .map_err(|_| INVALID)?;
        if data.len() as u64 != size {
            return Err(INVALID.into());
        }
        left -= size;
        files.insert(name, data);
    }
    let manifest: Manifest =
        serde_json::from_slice(files.get("manifest.json").ok_or("缺少 manifest.json")?)
            .map_err(|_| "插件清单格式错误")?;
    check(&manifest)?;
    // An optional self-signature pins the key on updates. It conveys no extra privileges.
    let signer = if let Some(proof) = files.remove("signature.json") {
        let proof: Proof = serde_json::from_slice(&proof).map_err(|_| "签名格式错误")?;
        let key: [u8; 32] = STANDARD
            .decode(proof.key)
            .map_err(|_| INVALID)?
            .try_into()
            .map_err(|_| INVALID)?;
        let sig = Signature::from_slice(&STANDARD.decode(proof.signature).map_err(|_| INVALID)?)
            .map_err(|_| INVALID)?;
        let index = files
            .iter()
            .map(|(name, data)| format!("{}  {name}\n", hash(data)))
            .collect::<String>();
        VerifyingKey::from_bytes(&key)
            .map_err(|_| INVALID)?
            .verify_strict(index.as_bytes(), &sig)
            .map_err(|_| "作者签名校验失败")?;
        Some(hash(&key))
    } else {
        None
    };
    let source = String::from_utf8(files.remove(&manifest.entry).ok_or("找不到插件 JS 入口")?)
        .map_err(|_| "入口必须为 UTF-8")?;
    Ok(Package {
        manifest,
        source,
        files,
        digest: hash(bytes),
        signer,
    })
}
