mod cover;
pub(crate) mod playlists;
use crate::catalog::{CommentPage, comment_page, execute, request_identity};
use echo_api::{
    Request, module as api,
    util::{
        comment::{Query, Resource},
        detail_protocol::PageQuery,
        request::Identity,
    },
};
use serde_json::{Value, json};

type Response = Result<Value, String>;
fn number(id: &str) -> Result<u64, String> {
    id.parse::<u64>()
        .ok()
        .filter(|id| *id != 0)
        .ok_or("无效的资源编号".into())
}
fn global(id: &str) -> Result<String, String> {
    if id.trim().is_empty() || id.len() > 256 || id.contains(',') {
        return Err("无效的歌单编号".into());
    }
    Ok(id.to_owned())
}
fn info_request(kind: &str, id: &str, identity: Identity) -> Result<Request, String> {
    Ok(match kind {
        "playlist" => Request::PlaylistDetail {
            identity,
            query: api::playlist_detail::Query::Global {
                global_ids: vec![global(id)?],
            },
        },
        "album" => Request::AlbumDetail {
            id: number(id)?,
            identity,
        },
        "artist" => Request::ArtistDetail {
            id: number(id)?,
            identity,
        },
        "profile" => Request::ArtistInfo {
            id: number(id)?,
            identity,
        },
        "author" => Request::ArtistAuthor {
            id: number(id)?,
            identity,
        },
        "words" => Request::ArtistSongHotword {
            id: number(id)?,
            identity,
        },
        "memory" => Request::ArtistMemory {
            id: number(id)?,
            identity,
        },
        _ => return Err("未知详情类型".into()),
    })
}
fn trim(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            fields.remove("provider_extension");
            for (key, child) in fields {
                if matches!(
                    key.as_str(),
                    "file_id"
                        | "revision"
                        | "creator_id"
                        | "creator_list_id"
                        | "cloud_list_id"
                        | "total_revision"
                ) && child.is_number()
                {
                    *child = Value::String(child.to_string())
                } else {
                    trim(child)
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(trim),
        _ => (),
    }
}
pub async fn info(kind: String, id: String) -> Response {
    let public = matches!(
        kind.as_str(),
        "album" | "artist" | "author" | "profile" | "words"
    );
    let key = format!("{kind}/{id}");
    let mut data = match execute(|identity| info_request(&kind, &id, identity)).await {
        Ok(data) => data,
        Err(err) if public => return crate::storage::metadata(key, None).await.ok_or(err),
        Err(err) => return Err(err),
    };
    if kind == "playlist" {
        data = data.get_mut(0).map(Value::take).unwrap_or_default()
    }
    if kind == "author" {
        data = data
            .get_mut("profiles")
            .and_then(|v| v.get_mut(0))
            .map(Value::take)
            .unwrap_or_default()
    }
    trim(&mut data);
    if public && !data.is_null() {
        crate::storage::metadata(key, Some(data.clone())).await;
    }
    Ok(data)
}
fn page_request(
    section: &str,
    key: &str,
    page: u32,
    order: String,
    identity: Identity,
) -> Result<Request, String> {
    if page == 0 {
        return Err("无效的页码".into());
    }
    if section == "playlist" {
        return Ok(Request::PlaylistTrackAll {
            identity,
            query: api::playlist_track_all::Query {
                global_id: global(key)?,
                page,
                page_size: 200,
            },
        });
    }
    let id = number(key)?;
    let sort = || match order.as_str() {
        "hot" | "new" => Ok(order.clone()),
        _ => Err("无效的排序".to_string()),
    };
    Ok(match section {
        "cloud" => Request::PlaylistTrackAllNew {
            identity,
            query: api::playlist_track_all_new::Query {
                cloud_list_id: id,
                page,
                page_size: 300,
            },
        },
        "artist" => Request::ArtistSongs {
            identity,
            query: api::artist_audios_new::Query {
                id,
                page,
                page_size: 100,
                sort: sort()?,
            },
        },
        "albums" => Request::ArtistAlbums {
            identity,
            query: api::artist_albums::Query {
                id,
                page,
                page_size: 30,
                sort: sort()?,
            },
        },
        "word" if !order.trim().is_empty() => Request::ArtistSongHotwordSongs {
            identity,
            query: api::artist_song_hotword_songs::Query {
                id,
                page,
                page_size: 100,
                word: order,
            },
        },
        "listened" => Request::ArtistMemoryListened {
            identity,
            query: PageQuery {
                id,
                page,
                page_size: 50,
            },
        },
        "album" => Request::AlbumAudios {
            identity,
            query: PageQuery {
                id,
                page,
                page_size: 30,
            },
        },
        "episodes" => Request::AlbumSongs {
            identity,
            query: api::album_songs::Query {
                id,
                page,
                page_size: 30,
            },
        },
        _ => return Err("未知详情分区".into()),
    })
}
pub async fn page(section: String, key: String, page: u32, order: String) -> Response {
    let mut result =
        execute(|identity| page_request(&section, &key, page, order.clone(), identity)).await;
    if matches!(&result,Err(e) if e.contains("验证") || e.contains("账号已切换")) {
        return result;
    }
    // A failed union page falls back independently. Never replace a successful
    // earlier page or ask for album metadata on every page.
    if section == "album"
        && !result.as_ref().is_ok_and(|v| {
            v["page"]["items"].is_array() && (page > 1 || v["detail"]["id"].as_u64().is_some())
        })
    {
        let mut legacy =
            execute(|identity| page_request("episodes", &key, page, String::new(), identity))
                .await?;
        if page == 1 {
            legacy["detail"] = execute(|identity| info_request("album", &key, identity))
                .await
                .unwrap_or(Value::Null)
        }
        result = Ok(legacy)
    }
    let mut value = result?;
    trim(&mut value);
    Ok(value)
}
pub async fn comments(id: String, album: bool, page: u32) -> Result<CommentPage, String> {
    if page == 0 {
        return Err("无效的页码".into());
    }
    let data = execute(|identity| {
        let resource = if album {
            number(&id)?;
            Resource::Album
        } else {
            global(&id)?;
            Resource::Playlist
        };
        let query = Query {
            code: None,
            id: id.clone(),
            page,
            page_size: 20,
            category_id: None,
            hot_word: None,
            thread_id: None,
            mix_song_id: None,
            resource: Some(resource),
        };
        Ok(if album {
            Request::CommentAlbum { identity, query }
        } else {
            Request::CommentPlaylist { identity, query }
        })
    })
    .await?;
    comment_page(&data, page, 20)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn details_use_provider_sections() {
        let build = |section: &str, id: &str, order: &str| {
            page_request(
                section,
                id,
                1,
                order.into(),
                request_identity(false).unwrap(),
            )
        };
        assert!(
            matches!(build("artist","7","hot"),Ok(Request::ArtistSongs{query,..}) if query.page_size==100&&query.sort=="hot")
        );
        assert!(matches!(
            build("album", "5", ""),
            Ok(Request::AlbumAudios { .. })
        ));
        assert!(matches!(
            build("episodes", "5", ""),
            Ok(Request::AlbumSongs { .. })
        ));
        assert!(
            matches!(build("playlist","collection_3_55_9_0",""),Ok(Request::PlaylistTrackAll{query,..}) if query.page_size==200)
        );
        assert!(build("word", "5", "").is_err());
        assert!(build("playlist", "a,b", "").is_err());
        assert!(build("artist", "1", "other").is_err());
    }
    #[test]
    fn order_uses_the_current_track_version_and_complete_length() {
        let page = json!({"revision":9007199254740995_u64,"page":{"total":604}});
        assert_eq!(
            verify_track_order(&page, "9007199254740995", 604).unwrap(),
            9007199254740995
        );
        assert!(verify_track_order(&page, "9007199254740994", 604).is_err());
        assert!(verify_track_order(&page, "9007199254740995", 603).is_err());
        assert!(verify_track_order(&json!({}), "0", 0).is_err());
        assert_eq!(
            verify_track_order(&json!({"revision":0}), "0", 1).unwrap(),
            0
        );
    }
    #[test]
    fn preserve_cloud_keys() {
        let mut data = json!({"page":{"items":[{"file_id":u64::MAX,"metadata":{"provider_extension":{"data":"x"}}}]}});
        trim(&mut data);
        assert_eq!(data["page"]["items"][0]["file_id"], u64::MAX.to_string());
        assert_eq!(data["page"]["items"][0]["metadata"], json!({}));
    }
}

fn account(owner: &str) -> Result<Identity, String> {
    let identity = request_identity(false)?;
    same_account(&identity, owner)?;
    Ok(identity)
}
fn same_account(identity: &Identity, owner: &str) -> Result<(), String> {
    if identity.userid == 0 || identity.token.is_empty() {
        return Err("请先登录".into());
    }
    if owner != identity.userid.to_string() {
        return Err("账号已变更，请刷新".into());
    }
    Ok(())
}
pub async fn library() -> Response {
    let identity = request_identity(false)?;
    if identity.userid == 0 {
        return Err("请先登录".into());
    }
    let owner = identity.userid.to_string();
    let mut all = Vec::new();
    let mut seen = std::collections::HashMap::new();
    let mut revision = Value::Null;
    for page in 1..=100 {
        let mut result = execute(|identity| {
            same_account(&identity, &owner)?;
            Ok(Request::UserPlaylist {
                identity,
                query: api::user_playlist::Query {
                    page,
                    page_size: 200,
                },
            })
        })
        .await?;
        if page > 1 && revision != result["total_revision"] {
            return Err("歌单已变更，请刷新".into());
        }
        revision = result["total_revision"].take();
        let rows = result["page"]["items"]
            .as_array_mut()
            .ok_or("无法读取歌单")?;
        // A provider may cap the page size or repeat a boundary row. A
        // partial snapshot must never be used to replace the cloud order.
        let count = rows.len();
        let before = all.len();
        for row in rows.drain(..) {
            let Some(id) = row["cloud_list_id"].as_u64().filter(|id| *id != 0) else {
                continue;
            };
            if let Some(&slot) = seen.get(&id) {
                all[slot] = row;
            } else {
                seen.insert(id, all.len());
                all.push(row);
            }
        }
        let more = result["page"]["total"]
            .as_u64()
            .map_or(count >= 200, |n| n > all.len() as u64);
        if more && before == all.len() {
            return Err("歌单列表不完整，请刷新".into());
        }
        if !more {
            account(&owner)?;
            let mut value =
                json!({"owner":identity.userid.to_string(),"total_revision":revision,"items":all});
            trim(&mut value);
            return Ok(value);
        }
    }
    Err("歌单过多，请稍后重试".into())
}

pub async fn relationship(key: String) -> Response {
    let id = number(&key)?;
    let identity = request_identity(false)?;
    if identity.userid == 0 {
        return Err("请先登录".into());
    }
    let owner = identity.userid.to_string();
    let follow = execute(|identity| {
        same_account(&identity, &owner)?;
        Ok(Request::UserFollow { identity })
    })
    .await?;
    let following = follow["users"]
        .as_array()
        .ok_or("无法读取关注")?
        .iter()
        .any(|item| item["artist_id"].as_u64() == Some(id));
    for page in 1..=100 {
        let list = execute(|identity| {
            same_account(&identity, &owner)?;
            Ok(Request::BlacklistList {
                identity,
                query: api::blacklist_list::Query {
                    label: api::blacklist_list::Label::Singer,
                    page,
                    page_size: 500,
                },
            })
        })
        .await?;
        let rows = list["items"].as_array().ok_or("无法读取屏蔽列表")?;
        let blocked = rows.iter().any(|item| item["key"] == key);
        if blocked
            || rows.len() < 500
            || list["total"]
                .as_u64()
                .is_some_and(|n| n <= page as u64 * 500)
        {
            return Ok(
                json!({"owner":identity.userid.to_string(),"following":following,"blocked":blocked}),
            );
        }
    }
    Err("屏蔽列表过长".into())
}
pub async fn artist_change(
    owner: String,
    key: String,
    name: String,
    block: bool,
    enable: bool,
) -> Response {
    account(&owner)?;
    let id = number(&key)?;
    execute(|identity| {
        same_account(&identity, &owner)?;
        Ok(if block {
            Request::Blacklist {
                identity,
                query: api::blacklist::Query {
                    label: api::blacklist_list::Label::Singer,
                    key: key.clone(),
                    name: name.clone(),
                    mix_song_id: None,
                    remove: !enable,
                },
            }
        } else if enable {
            Request::ArtistFollow { identity, id }
        } else {
            Request::ArtistUnfollow { identity, id }
        })
    })
    .await
}

#[derive(nsh_core::prelude::JsObject)]
pub struct CollectionTarget {
    owner: String,
    title: String,
    album: bool,
    creator: String,
    list: String,
    global: String,
}
pub async fn collect(target: CollectionTarget) -> Response {
    let identity = account(&target.owner)?;
    let creator_id = if target.album && target.creator.is_empty() {
        None
    } else {
        Some(number(&target.creator)?)
    };
    if !target.album && creator_id == Some(identity.userid) {
        return Err("不能收藏自己的歌单".into());
    }
    execute(|identity| {
        same_account(&identity, &target.owner)?;
        Ok(Request::PlaylistAdd {
            identity,
            query: api::playlist_add::Query {
                title: target.title.clone(),
                private: false,
                collection: Some(api::playlist_add::Collection {
                    source: if target.album { 2 } else { 1 },
                    creator_id,
                    creator_list_id: number(&target.list)?,
                    creator_global_id: target.global.clone(),
                }),
            },
        })
    })
    .await
}
#[derive(nsh_core::prelude::JsObject)]
pub struct ListEdit {
    owner: String,
    cloud: String,
    command: String,
    revision: String,
    title: String,
    description: String,
    tags: String,
    files: Vec<String>,
    cover: String,
    date: u32,
    position: i32,
}
// The directory revision and the song order revision are independent.
fn verify_track_order(page: &Value, revision: &str, expected: usize) -> Result<u64, String> {
    let revision = revision
        .parse::<u64>()
        .map_err(|_| "列表数据不完整，请刷新后重试")?;
    if page["revision"].as_u64() != Some(revision)
        || page["page"]["total"]
            .as_u64()
            .is_some_and(|n| n != expected as u64)
    {
        return Err("列表已在其他位置更新，请重新加载后排序".into());
    }
    Ok(revision)
}
pub async fn change(edit: ListEdit) -> Response {
    account(&edit.owner)?;
    let cloud_list_id = number(&edit.cloud)?;
    // Always resolve the account's own cloud ID. Public and creator IDs are
    // separate namespaces, including when removing a collected album.
    let snapshot = library().await?;
    account(&edit.owner)?;
    if edit.command == "edit" {
        return cover::save(edit, &snapshot).await;
    }
    let row = snapshot["items"]
        .as_array()
        .and_then(|rows| rows.iter().find(|r| r["cloud_list_id"] == edit.cloud))
        .ok_or("歌单不存在")?;
    let owned = playlists::writable(row, &edit.owner);
    let normal = row["default_kind"].as_u64().unwrap_or_default() == 0;
    let files = edit
        .files
        .iter()
        .map(|v| number(v))
        .collect::<Result<Vec<_>, _>>()?;
    let order_revision = if edit.command == "sort" && owned && !files.is_empty() {
        let page = execute(|identity| {
            same_account(&identity, &edit.owner)?;
            Ok(Request::PlaylistTrackAllNew {
                identity,
                query: api::playlist_track_all_new::Query {
                    cloud_list_id,
                    page: 1,
                    page_size: 1,
                },
            })
        })
        .await?;
        Some(verify_track_order(&page, &edit.revision, files.len())?)
    } else {
        None
    };
    execute(|identity| {
        same_account(&identity, &edit.owner)?;
        Ok(match edit.command.as_str() {
            "uncollect" if row["kind"] == "collected" => Request::PlaylistDel {
                identity,
                query: api::playlist_del::Query { cloud_list_id },
            },
            "delete" if owned && normal && row["editable"] != false => Request::PlaylistDel {
                identity,
                query: api::playlist_del::Query { cloud_list_id },
            },
            "remove" if owned && !files.is_empty() && files.len() <= 300 => {
                Request::PlaylistTracksDel {
                    identity,
                    query: api::playlist_tracks_del::Query {
                        cloud_list_id,
                        file_ids: files.clone(),
                    },
                }
            }
            "sort" => {
                let revision = order_revision.ok_or("歌单已变更或当前操作不可用，请刷新")?;
                Request::PlaylistTracksSort {
                    identity,
                    query: api::playlist_tracks_sort::Query {
                        cloud_list_id,
                        revision,
                        positions: files
                            .iter()
                            .copied()
                            .enumerate()
                            .map(|(i, file_id)| api::playlist_tracks_sort::Position {
                                file_id,
                                position: i as u32,
                            })
                            .collect(),
                    },
                }
            }
            _ => return Err("歌单已变更或当前操作不可用，请刷新".into()),
        })
    })
    .await
}
