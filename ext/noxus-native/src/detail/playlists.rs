//! Cloud-library commands. Keep large IDs exact across JS, including task IDs.
use super::*;
use crate::storage::background;
use api::{
    import_playlist::Query as Import,
    playlist_sort::{Kind, Position},
    playlist_tracks_add::Track as AddTrack,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use std::{collections::HashSet, fs::File, io::Read, time::UNIX_EPOCH};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    AddTracks {
        cloud: String,
        token: String,
        slots: Vec<u32>,
    },
    Create {
        title: String,
        private: bool,
    },
    Order {
        revision: String,
        kind: Kind,
        ids: Vec<String>,
    },
    Link {
        url: String,
    },
    Cover {
        path: String,
    },
    Inspect {
        paths: Vec<String>,
    },
    Upload {
        serial: String,
        path: String,
        stamp: String,
    },
    Screenshot {
        serial: String,
        cloud: String,
        title: String,
    },
    Status {
        task: String,
    },
    Result {
        cloud: String,
        page: u32,
    },
}

fn positions(
    snapshot: &Value,
    revision: &str,
    kind: Kind,
    ids: &[String],
) -> Result<Vec<Position>, String> {
    if snapshot["total_revision"] != revision || ids.is_empty() {
        return Err("列表已在其他位置更新，请重新加载后排序".into());
    }
    let label = json!(kind);
    let mut rows: Vec<_> = snapshot["items"]
        .as_array()
        .ok_or("列表数据不完整")?
        .iter()
        .filter(|v| v["kind"] == label && v["deleted"] != true && v["dropped"] != true)
        .collect();
    rows.sort_by_key(|v| v["sort_index"].as_i64().unwrap_or_default());
    let fixed = |v: &Value| {
        v["source_code"] == 2
            || (kind == Kind::Owned && v["default_kind"].as_u64().unwrap_or(0) > 0)
    };
    let id = |v: &Value| number(v["cloud_list_id"].as_str().unwrap_or_default());
    let expected = rows
        .iter()
        .filter(|v| !fixed(v))
        .map(|v| id(v))
        .collect::<Result<HashSet<_>, _>>()?;
    let order = ids
        .iter()
        .map(|s| number(s))
        .collect::<Result<Vec<_>, _>>()?;
    if expected.len() != order.len() || expected != order.iter().copied().collect() {
        return Err("歌单已变化，请重新加载后排序".into());
    }
    // Fixed slots must be sent as well, in their original positions.
    let mut iter = order.into_iter();
    rows.into_iter()
        .enumerate()
        .map(|(i, v)| {
            Ok(Position {
                cloud_list_id: if fixed(v) {
                    id(v)?
                } else {
                    iter.next().ok_or("歌单编号重复，请刷新")?
                },
                kind,
                position: i as u32,
            })
        })
        .collect()
}

const LIMIT: u64 = 10 * 1024 * 1024;
fn screenshot(path: &str, expected: Option<&str>) -> Result<String, String> {
    let mut file = File::open(path).map_err(|_| "截图无法读取")?;
    let meta = file.metadata().map_err(|_| "截图无法读取")?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > LIMIT {
        return Err("截图无法读取或超过 10 MB".into());
    }
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .ok_or("无法读取截图修改时间")?;
    let stamp = format!("{}-{}", meta.len(), modified.as_nanos());
    if expected.is_some_and(|s| s != stamp) {
        return Err("截图已变化，请重新选择".into());
    }
    let mut bytes = Vec::new();
    file.by_ref()
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "截图无法读取")?;
    if bytes.len() as u64 != meta.len() {
        return Err("读取截图时文件发生变化".into());
    }
    if !matches!(
        image::guess_format(&bytes),
        Ok(image::ImageFormat::Png | image::ImageFormat::Jpeg)
    ) || image::ImageReader::new(std::io::Cursor::new(&bytes))
        .with_guessed_format()
        .ok()
        .and_then(|reader| reader.into_dimensions().ok())
        .is_none()
    {
        return Err("仅支持 JPEG / PNG 截图".into());
    }
    Ok(if expected.is_some() {
        STANDARD.encode(bytes)
    } else {
        stamp
    })
}

fn public_ids(value: &mut Value) {
    if let Some(list) = value.as_array_mut() {
        for item in list {
            public_ids(item)
        }
    }
    if let Some(map) = value.as_object_mut() {
        for key in [
            "cloud_list_id",
            "task_id",
            "user_id",
            "total_revision",
            "previous_total_revision",
        ] {
            if let Some(v) = map.get_mut(key)
                && v.is_number()
            {
                *v = json!(v.to_string())
            }
        }
        if let Some(task) = map.get_mut("task") {
            public_ids(task)
        }
    }
}

pub(super) fn writable(row: &Value, owner: &str) -> bool {
    row["creator_id"] == owner
        && row["kind"] == "owned"
        && row["source_code"] == 1
        && row["deleted"] != true
        && row["dropped"] != true
}
fn writable_ids(snapshot: &Value, owner: &str) -> Vec<String> {
    if snapshot["owner"] != owner {
        return vec![];
    }
    snapshot["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|row| writable(row, owner))
        .filter_map(|row| row["cloud_list_id"].as_str().map(str::to_owned))
        .collect()
}
fn cloud_track(t: &AddTrack) -> bool {
    t.hash.len() == 32
        && t.hash.bytes().all(|b| b.is_ascii_hexdigit())
        && !t.title.trim().is_empty()
}
// Only online tracks have provider outcomes. Keep positions relative to the
// original chunk, including any local files skipped before submission.
fn rejected_positions(tracks: &[AddTrack], result: &Value) -> Vec<usize> {
    let mut outcomes = result["outcomes"].as_array().into_iter().flatten();
    tracks
        .iter()
        .enumerate()
        .filter_map(|(slot, track)| {
            let rejected = !cloud_track(track)
                || outcomes
                    .next()
                    .and_then(|v| v["resource_code"].as_i64())
                    .is_some_and(|code| code != 1);
            rejected.then_some(slot)
        })
        .collect()
}
async fn add_tracks(owner: &str, cloud: String, token: String, slots: Vec<u32>) -> Response {
    use crate::library::queues::prepared;
    use api::playlist_tracks_add::{Query, Track};
    let cloud_list_id = number(&cloud)?;
    let user = owner.to_owned();
    let id = cloud.clone();
    let (tracks, known, token) = crate::library::query(move |c| {
        let tracks = prepared::inputs(c, &token, &slots)?;
        let known = prepared::known_target(c, &token, &user, &id)?;
        Ok((tracks, known, token))
    })
    .await?;
    let result = if tracks.iter().any(cloud_track) {
        if !known {
            let ids = writable_ids(&library().await?, owner);
            if !ids.contains(&cloud) {
                return Err("添加目标已不存在".into());
            }
            let user = owner.to_owned();
            crate::library::query(move |c| prepared::remember_targets(c, &token, &user, &ids))
                .await?;
        }
        account(owner)?;
        let result = execute(|identity| {
            same_account(&identity, owner)?;
            Ok(Request::PlaylistTracksAdd {
                identity,
                query: Query {
                    cloud_list_id,
                    tracks: tracks
                        .iter()
                        .filter(|t| cloud_track(t))
                        .map(|t| Track {
                            title: t.title.clone(),
                            hash: t.hash.clone(),
                            song_id: t.song_id,
                            album_id: t.album_id,
                        })
                        .collect(),
                },
            })
        })
        .await?;
        account(owner)?;
        result
    } else {
        Value::Null
    };
    Ok(json!({"failed":rejected_positions(&tracks,&result)}))
}

pub(crate) async fn run(owner: String, input: Value) -> Response {
    let command: Command = serde_json::from_value(input).map_err(|_| "歌单操作参数有误")?;
    account(&owner)?;
    if let Command::AddTracks {
        cloud,
        token,
        slots,
    } = command
    {
        return add_tracks(&owner, cloud, token, slots).await;
    }
    let mut order = None;
    let mut image = None;
    match &command {
        Command::Order {
            revision,
            kind,
            ids,
        } => {
            let snapshot = library().await?;
            account(&owner)?;
            order = Some(positions(&snapshot, revision, *kind, ids)?)
        }
        Command::Cover { path } => {
            let result = super::cover::prepare(path.clone()).await?;
            account(&owner)?;
            return Ok(result);
        }
        Command::Inspect { paths } => {
            if paths.is_empty() || paths.len() > 9 {
                return Err("请选择 1 至 9 张截图".into());
            }
            let paths = paths.clone();
            return background(move || {
                paths
                    .iter()
                    .map(|p| screenshot(p, None))
                    .collect::<Result<Vec<_>, _>>()
                    .map(|v| json!(v))
            })
            .await;
        }
        Command::Upload { path, stamp, .. } => {
            let (path, stamp) = (path.clone(), stamp.clone());
            image = Some(background(move || screenshot(&path, Some(&stamp))).await?)
        }
        _ => {}
    }
    let mut result = execute(|identity| {
        same_account(&identity, &owner)?;
        let query = match &command {
            Command::Create { title, private } => {
                if title.trim().is_empty() {
                    return Err("请输入歌单名称".into());
                }
                return Ok(Request::PlaylistAdd {
                    identity,
                    query: api::playlist_add::Query {
                        title: title.trim().into(),
                        private: *private,
                        collection: None,
                    },
                });
            }
            Command::Order { revision, .. } => {
                return Ok(Request::PlaylistSort {
                    identity,
                    query: api::playlist_sort::Query {
                        total_revision: revision.parse().map_err(|_| "缺少列表版本")?,
                        positions: order.clone().ok_or("缺少歌单顺序")?,
                    },
                });
            }
            Command::Link { url } => Import::Link {
                url: url.trim().into(),
            },
            Command::Upload { serial, .. } => Import::SubmitImage {
                task_sn: serial.clone(),
                image_base64: image.clone().ok_or("请选择截图")?,
            },
            Command::Screenshot {
                serial,
                cloud,
                title,
            } => Import::Screenshot {
                task_sn: serial.clone(),
                cloud_list_id: number(cloud)?,
                title: title.clone(),
            },
            Command::Status { task } => Import::Status {
                task_ids: vec![number(task)?],
            },
            Command::Result { cloud, page } => Import::Result {
                cloud_list_id: number(cloud)?,
                page: *page,
                page_size: 100,
            },
            Command::AddTracks { .. } | Command::Inspect { .. } | Command::Cover { .. } => {
                return Err("歌单操作参数有误".into());
            }
        };
        Ok(Request::ImportPlaylist { identity, query })
    })
    .await?;
    account(&owner)?;
    public_ids(&mut result);
    if let Command::Order { .. } = command {
        return Ok(json!({"saved":true}));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn order_preserves_fixed_slots_and_rejects_partial_or_stale_writes() {
        let data = json!({"total_revision":"9","items":[{"kind":"owned","cloud_list_id":"1","default_kind":2},{"kind":"owned","cloud_list_id":"2","sort_index":1},{"kind":"owned","cloud_list_id":"3","sort_index":3},{"kind":"owned","cloud_list_id":"4","sort_index":2,"source_code":2},{"kind":"collected","cloud_list_id":"8"}]});
        let ids = ["3".into(), "2".into()];
        let rows = positions(&data, "9", Kind::Owned, &ids).unwrap();
        assert_eq!(
            rows.iter().map(|r| r.cloud_list_id).collect::<Vec<_>>(),
            vec![1, 3, 4, 2]
        );
        assert!(positions(&data, "8", Kind::Owned, &ids).is_err());
        assert!(positions(&data, "9", Kind::Owned, &ids[..1]).is_err());
        assert!(positions(&data, "9", Kind::Collected, &ids).is_err());
        assert!(positions(&data, "9", Kind::Owned, &["3".into(), "3".into()]).is_err());
    }
    #[test]
    fn screenshot_is_checked_before_upload() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("list.png");
        let path = file.to_str().unwrap();
        std::fs::write(&file, b"not a picture").unwrap();
        assert!(screenshot(path, None).is_err());
        image::RgbImage::new(2, 2).save(&file).unwrap();
        let stamp = screenshot(path, None).unwrap();
        assert_eq!(
            screenshot(path, Some(&stamp)).unwrap(),
            STANDARD.encode(std::fs::read(&file).unwrap())
        );
        assert!(screenshot(path, Some("stale")).is_err());
        File::create(&file).unwrap().set_len(LIMIT + 1).unwrap();
        assert!(screenshot(path, None).is_err());
    }
    #[test]
    fn provider_positions_skip_local_files_and_allow_missing_codes() {
        let mut tracks = (0..6)
            .map(|song_id| AddTrack {
                title: "曲目".into(),
                hash: "a".repeat(32),
                album_id: 1,
                song_id,
            })
            .collect::<Vec<_>>();
        tracks[1].hash.clear();
        tracks[2].hash = "z".repeat(32);
        let result = json!({"outcomes":[{"resource_code":1},{"resource_code":42},{}]});
        assert_eq!(rejected_positions(&tracks, &result), [1, 2, 3]);
    }
    #[test]
    fn only_current_users_own_song_lists_accept_tracks() {
        let mut snapshot = json!({"owner":"42","items":[{"cloud_list_id":"123","creator_id":"42","kind":"owned","source_code":1}]});
        assert_eq!(writable_ids(&snapshot, "42"), ["123"]);
        assert!(writable_ids(&snapshot, "11").is_empty());
        for (field, bad) in [
            ("creator_id", json!("7")),
            ("kind", json!("collected")),
            ("source_code", json!(2)),
            ("deleted", json!(true)),
            ("dropped", json!(true)),
        ] {
            let old = snapshot["items"][0][field].take();
            snapshot["items"][0][field] = bad;
            assert!(writable_ids(&snapshot, "42").is_empty());
            snapshot["items"][0][field] = old;
        }
    }
    #[test]
    fn import_task_keeps_full_precision() {
        let mut value = json!([{"task_id":u64::MAX,"cloud_list_id":42}]);
        public_ids(&mut value);
        assert_eq!(value[0]["task_id"], u64::MAX.to_string());
        assert_eq!(value[0]["cloud_list_id"], "42");
    }
}
