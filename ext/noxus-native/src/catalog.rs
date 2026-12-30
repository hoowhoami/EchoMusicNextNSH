use crate::player::Source;
use base64::{Engine, engine::general_purpose::STANDARD};
use echo_api::{
    Request,
    error::ApiError,
    util::request::{ApiClient, Identity},
};
use nsh_core::prelude::JsObject;
use serde_json::{Value, json};
use std::io::Read;
use std::sync::{LazyLock, Mutex, OnceLock};
use uuid::Uuid;

type Response = Result<Value, String>;

static CLIENT: OnceLock<ApiClient> = OnceLock::new();
pub(super) static IDENTITY: LazyLock<Mutex<Value>> = LazyLock::new(|| {
    Mutex::new(json!({
        "mid":Uuid::new_v4().simple().to_string(), "dfid":"-", "device_name":"Noxus"
    }))
});

async fn call(op: &str, query: Value) -> Response {
    execute(|identity| {
        let mut device = IDENTITY.lock().unwrap().clone();
        device["userid"] = json!(identity.userid);
        device["token"] = json!(identity.token);
        device["t1"] = json!(identity.t1);
        let mut body = json!({"operation": op,"identity":device});
        if !query.is_null() {
            body["query"] = query.clone();
        }
        serde_json::from_value(body).map_err(|_| format!("请求参数错误 · {op}"))
    })
    .await
}

pub(super) fn request_identity(
    device_only: bool,
) -> Result<echo_api::util::request::Identity, String> {
    let mut identity = IDENTITY.lock().unwrap().clone();
    if device_only {
        identity["userid"] = json!(0);
        identity["token"] = json!("");
        identity["t1"] = json!("");
    }
    serde_json::from_value(identity).map_err(|_| "无法读取音乐服务身份".into())
}

fn preview_query(
    mode: u32,
    pool: u32,
    change_pool: bool,
) -> Result<echo_api::module::personal_fm::Query, String> {
    use echo_api::module::personal_fm::{Action, Mode, Query};
    if pool > 2 {
        return Err("未知歌曲范围".into());
    }
    Ok(Query {
        mode: match mode {
            0 => Mode::Normal,
            1 => Mode::Small,
            2 => Mode::Peak,
            3 => Mode::Radio,
            _ => return Err("未知电台模式".into()),
        },
        action: if change_pool {
            Action::ChangeSongPool
        } else {
            Action::Login
        },
        song_pool_id: pool,
        ..Query::default()
    })
}

pub async fn fm_preview(mode: u32, pool: u32, change_pool: bool) -> Response {
    execute(|identity| {
        Ok(Request::PersonalFm {
            identity,
            query: preview_query(mode, pool, change_pool)?,
        })
    })
    .await
}

#[cfg(test)]
#[test]
fn fm_home_selection() {
    use echo_api::module::personal_fm::{Action, Mode};
    let first = preview_query(0, 0, false).unwrap();
    assert!(matches!(first.action, Action::Login));
    assert!(matches!(first.mode, Mode::Normal));
    let next = preview_query(3, 2, true).unwrap();
    assert!(matches!(next.mode, Mode::Radio));
    assert!(matches!(next.action, Action::ChangeSongPool));
    assert_eq!(next.song_pool_id, 2);
    assert!(preview_query(4, 0, false).is_err());
    assert!(preview_query(0, 3, true).is_err());
}

pub(super) fn client() -> Result<&'static ApiClient, ApiError> {
    if CLIENT.get().is_none() {
        let _ = CLIENT.set(ApiClient::new()?);
    }
    Ok(CLIENT.get().unwrap())
}
pub(super) async fn raw(request: Request) -> Result<Value, ApiError> {
    let bytes = Box::pin(echo_api::execute(request, client()?)).await?;
    serde_json::from_slice(&bytes).map_err(|_| ApiError::decode())
}
pub(super) fn error_text(e: ApiError) -> String {
    if let Some(code) = e.code {
        format!("{} ({code})", e.message)
    } else {
        e.message
    }
}
pub(super) async fn direct(request: Request) -> Response {
    raw(request).await.map_err(error_text)
}
pub(super) async fn execute(make: impl Fn(Identity) -> Result<Request, String>) -> Response {
    verified(false, None, make).await
}
pub(super) async fn verified(
    device: bool,
    login: Option<&str>,
    make: impl Fn(Identity) -> Result<Request, String>,
) -> Response {
    dispatch(device, login, make, raw).await
}
async fn dispatch<F: Future<Output = Result<Value, ApiError>>>(
    device: bool,
    login: Option<&str>,
    make: impl Fn(Identity) -> Result<Request, String>,
    send: impl Fn(Request) -> F,
) -> Response {
    let original = request_identity(device)?;
    let mut identity = original.clone();
    for retried in [false, true] {
        if let Some(id) = login {
            crate::account::check_attempt(id)?
        }
        let e = match send(make(identity.clone())?).await {
            Ok(data) => return Ok(data),
            Err(e) if e.kind == "challenge" && e.challenge.is_some() => e,
            Err(e) => {
                if !device && e.kind == "authentication" {
                    crate::verification::expired(&identity);
                }
                return Err(error_text(e));
            }
        };
        if retried {
            return Err("验证后原请求仍被拒绝，请稍后重试".into());
        }
        if let Some(id) = login {
            crate::account::check_attempt(id)?
        }
        let event = e.challenge.unwrap().event_id;
        crate::verification::suspend(event, identity, login).await?;
        identity = request_identity(device)?;
        if original.mid != identity.mid
            || original.dfid != identity.dfid
            || (original.userid != 0 && original.userid != identity.userid)
        {
            return Err("账号已切换，请重试".into());
        }
    }
    unreachable!()
}

#[derive(JsObject)]
pub struct SongComment {
    id: String,
    author: String,
    avatar: String,
    content: String,
    created_at: String,
    location: String,
    likes: u32,
    replies: u32,
    images: Vec<String>,
}

#[derive(JsObject)]
pub struct CommentPage {
    comments: Vec<SongComment>,
    total: Option<u32>,
    more: bool,
}

pub(super) fn comment_page(result: &Value, page: u32, size: u32) -> Result<CommentPage, String> {
    let number = |v: &Value| v.as_u64().and_then(|n| u32::try_from(n).ok());
    let text = |v: &Value| v.as_str().unwrap_or_default().to_owned();
    let rows = result["comments"].as_array().ok_or("无法读取评论")?;
    let total = number(&result["total"]);
    let more = !rows.is_empty()
        && number(&result["maximum_page"])
            .filter(|n| *n > 0)
            .map_or_else(
                || {
                    total.map_or(rows.len() == size as usize, |n| {
                        page.saturating_mul(size) < n
                    })
                },
                |last| page < last,
            );
    let comments = rows
        .iter()
        .map(|row| SongComment {
            id: text(&row["id"]),
            author: text(&row["user_name"]),
            avatar: text(&row["avatar_url"]),
            content: text(&row["content"]),
            created_at: text(&row["created_at"]),
            location: text(&row["location"]),
            likes: number(&row["likes"]["count"])
                .or_else(|| number(&row["likes"]["likenum"]))
                .unwrap_or_default(),
            replies: number(&row["reply_count"]).unwrap_or_default(),
            images: row["images"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|item| item["url"].as_str())
                .filter(|url| url.starts_with("https://") || url.starts_with("http://"))
                .map(str::to_owned)
                .collect(),
        })
        .collect();
    Ok(CommentPage {
        comments,
        total,
        more,
    })
}

pub async fn song_comments(
    id: String,
    hash: String,
    page: u32,
    order: String,
) -> Result<CommentPage, String> {
    if page == 0 || !matches!(id.parse::<u64>(), Ok(n) if n > 0) {
        return Err("无效的歌曲或页码".into());
    }
    use echo_api::{Request, module::comment_music_main::Query};
    let size = 20;
    let result = execute(|identity| {
        let query = Query {
            id: id.clone(),
            hash: hash.clone(),
            page,
            page_size: size,
            mix_song_id: None,
            resource: None,
        };
        Ok(match order.as_str() {
            "all" => Request::CommentMusicMain { query, identity },
            "newest" if !query.hash.is_empty() => Request::CommentRankNewest { query, identity },
            "liked" if !query.hash.is_empty() => Request::CommentRankTopliked { query, identity },
            _ => return Err("当前歌曲不支持该评论排序".into()),
        })
    })
    .await?;
    comment_page(&result, page, size)
}

#[cfg(test)]
#[test]
fn map_comment_pages() {
    let result = json!({"total":21,"maximum_page":2,"comments":[{"id":"12","user_name":"读者","content":"示例","likes":{"likenum":8},"images":[{"url":"https://example.invalid/a"},{"url":"file:///a"}]}]});
    let first = comment_page(&result, 1, 20).unwrap();
    assert!(first.more);
    assert_eq!(first.comments[0].author, "读者");
    assert_eq!(first.comments[0].likes, 8);
    assert_eq!(first.comments[0].images, ["https://example.invalid/a"]);
    assert!(!comment_page(&result, 2, 20).unwrap().more);
    assert!(
        !comment_page(&json!({"comments":[], "total":30}), 1, 20)
            .unwrap()
            .more
    );
    assert!(comment_page(&json!({}), 1, 20).is_err());
}

fn purchased_request(
    op: &str,
    query: &Value,
    identity: echo_api::util::request::Identity,
) -> Result<echo_api::Request, String> {
    if identity.userid == 0 || query["user"] != identity.userid.to_string() {
        return Err("已购音乐登录状态已变更".into());
    }
    let page = query["page"]
        .as_u64()
        .and_then(|n| u32::try_from(n).ok())
        .filter(|n| *n > 0)
        .ok_or("已购音乐页码无效")?;
    match op {
        "user_purchased_songs" => Ok(echo_api::Request::UserPurchasedSongs {
            identity,
            query: echo_api::module::user_purchased_songs::Query {
                page,
                page_size: 30,
            },
        }),
        "user_purchased_albums" => Ok(echo_api::Request::UserPurchasedAlbums {
            identity,
            query: echo_api::module::user_purchased_albums::Query {
                page,
                page_size: 30,
            },
        }),
        _ => Err("不支持的已购类型".into()),
    }
}

pub async fn query(op: &str, query: Value) -> Response {
    match op {
        "top_song"
        | "top_playlist"
        | "playlist_tags"
        | "top_ip"
        | "top_album"
        | "everyday_style_recommend"
        | "everyday_recommend"
        | "everyday_history"
        | "everyday_more"
        | "search"
        | "rank_list"
        | "rank_audio"
        | "playlist_track_all"
        | "artist_audios_new"
        | "album_songs"
        | "comment_music"
        | "user_playlist"
        | "playlist_track_all_new"
        | "user_cloud"
        | "video_url"
        | "images_audio"
        | "ktv_bg_video"
        | "search_hot"
        | "ai_recommend_song"
        | "ai_free_scene"
        | "discovery_card_single"
        | "artist_lists"
        | "ai_free_scene_recommend" => call(op, query).await,
        "user_purchased_songs" | "user_purchased_albums" => {
            execute(|identity| purchased_request(op, &query, identity)).await
        }
        "home_discover" => {
            verified(true, None, |identity| {
                Ok(Request::HomeDiscover {
                    identity,
                    query: echo_api::module::home_discover::Query { page_size: 4 },
                })
            })
            .await
        }
        "personal_fm" => {
            let mode = if query["mode"] == "small" {
                "small"
            } else {
                "normal"
            };
            call(op, json!({"mode":mode})).await
        }
        "fm_advance" => {
            use echo_api::module::personal_fm::{Action, Query};
            let identity = request_identity(false)?;
            if identity.userid == 0 || query["user"] != identity.userid.to_string() {
                return Err("私人 FM 登录状态已变更".into());
            }
            execute(|identity| {
                let query: Query = serde_json::from_value(query["query"].clone())
                    .map_err(|_| "私人 FM 的歌曲参数无效")?;
                if !matches!(query.action, Action::Play | Action::Garbage)
                    || query.song_pool_id > 2
                    || !query.client_playlist.is_empty()
                {
                    return Err("不支持的私人 FM 操作".into());
                }
                Ok(Request::PersonalFm { identity, query })
            })
            .await
        }
        "lyrics" => lyrics(query).await,
        "lyric_candidates" => call("search_lyric", query).await,
        "lyric_document" => lyric_document(&query).await,
        _ => Err("不支持的操作".into()),
    }
}

pub async fn source(track: &Source, quality: &str) -> Result<String, String> {
    resolve_source(track, quality, None, 1080)
        .await
        .map(|s| s.0)
}

pub(super) async fn resolve_source(
    track: &Source,
    quality: &str,
    mv: Option<String>,
    resolution: u32,
) -> Result<(String, Value), String> {
    if let Some(id) = mv {
        let hash = crate::discovery::song_mv(id, resolution).await?;
        let result = call("video_url", json!({"hash":hash})).await?;
        let url = result["url"]
            .as_str()
            .filter(|v| v.starts_with("https://") || v.starts_with("http://"))
            .ok_or("暂无可用的 MV 音频")?;
        return Ok((url.to_owned(), Value::Null));
    }
    if let Some(path) = track.path.as_deref() {
        if !std::path::Path::new(path).is_file() {
            return Err("本地文件已移动或不可用".into());
        }
        return Ok((path.to_owned(), Value::Null));
    }
    let mut result = if track.cloud == Some(true) {
        call(
            "user_cloud_url",
            json!({"hash":track.hash,"album_audio_id":track.id as u64,
            "audio_id":track.audio_id.unwrap_or_default() as u64,"name":track.title}),
        )
        .await?
    } else {
        call(
            "song_url_auth_merge",
            json!({"hash":track.hash,"album_id":track.album_id as u64,
            "song_id":track.id as u64,"quality":quality}),
        )
        .await?
    };
    if track.cloud != Some(true)
        && quality != "standard"
        && result["urls"][0].as_str().is_none_or(str::is_empty)
    {
        result=call("song_url_auth_merge",json!({"hash":track.hash,"album_id":track.album_id as u64,"song_id":track.id as u64,"quality":"standard"})).await?;
    }
    let url = result["urls"][0]
        .as_str()
        .filter(|v| v.starts_with("https://") || v.starts_with("http://"))
        .map(str::to_owned)
        .ok_or_else(|| "没有可播放的地址，请检查账号权限或音质".to_owned())?;
    Ok((url, result))
}

const LYRIC_LIMIT: u64 = 4 * 1024 * 1024;
fn decode(bytes: Vec<u8>) -> Result<String, String> {
    // KRC document framing matches EchoMusicNext/services/lyrics/LyricParser.cpp.
    let data = if let Some(packed) = bytes.strip_prefix(b"krc1") {
        let key = [
            0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2,
            0x6e, 0x69,
        ];
        let compressed: Vec<u8> = packed
            .iter()
            .zip(key.iter().cycle())
            .map(|(x, y)| x ^ y)
            .collect();
        let mut out = Vec::new();
        flate2::read::ZlibDecoder::new(&compressed[..])
            .take(LYRIC_LIMIT + 1)
            .read_to_end(&mut out)
            .map_err(|_| "歌词文件损坏")?;
        out
    } else {
        bytes
    };
    if data.len() as u64 > LYRIC_LIMIT {
        return Err("歌词文件过大".into());
    }
    String::from_utf8(data).map_err(|_| "歌词编码不支持".into())
}
async fn lyrics(query: Value) -> Response {
    if let Some(path) = query["path"].as_str() {
        let audio = std::path::Path::new(path);
        for ext in ["lrc", "krc", "LRC"] {
            if let Ok(file) = std::fs::File::open(audio.with_extension(ext)) {
                let mut bytes = Vec::new();
                file.take(LYRIC_LIMIT + 1)
                    .read_to_end(&mut bytes)
                    .map_err(|_| "歌词读取失败")?;
                return Ok(json!(decode(bytes)?));
            }
        }
        return Ok(json!(""));
    }
    let list = call("search_lyric", query).await?;
    let Some(first) = list.get(0) else {
        return Ok(json!(""));
    };
    lyric_document(first).await
}

async fn lyric_document(first: &Value) -> Response {
    let doc = call(
        "lyric",
        json!({"id":first["source_id"],"accesskey":first["access_key"]}),
    )
    .await?;
    let bytes = STANDARD
        .decode(doc["content"].as_str().unwrap_or_default())
        .map_err(|_| "歌词解码失败")?;
    Ok(json!(decode(bytes)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn purchased_uses_the_requested_account_and_page() {
        let build = |op, user, page| {
            let mut identity = request_identity(true).unwrap();
            identity.userid = user;
            purchased_request(op, &json!({"user":"42","page":page}), identity)
        };
        assert!(build("user_purchased_songs", 0, 1).is_err());
        assert!(build("user_purchased_albums", 43, 1).is_err());
        assert!(build("user_purchased_songs", 42, 0).is_err());
        assert!(
            matches!(build("user_purchased_songs",42,2),Ok(echo_api::Request::UserPurchasedSongs{query,..}) if query.page_size==30 && query.page==2)
        );
        assert!(
            matches!(build("user_purchased_albums",42,1),Ok(echo_api::Request::UserPurchasedAlbums{query,..}) if query.page_size==30 && query.page==1)
        );
    }

    #[test]
    fn lyric_bounds() {
        assert_eq!(decode(b"[00:01]line".to_vec()).unwrap(), "[00:01]line");
        assert!(decode(vec![b'a'; LYRIC_LIMIT as usize + 1]).is_err());
        assert!(decode(b"krc1broken".to_vec()).is_err());
    }

    #[test]
    #[ignore = "contacts the live catalog as a guest"]
    fn live_catalog() {
        crate::RUNTIME.block_on(crate::RUNTIME.spawn(async {
            let result=query("search",json!({"kind":"song","keyword":"晴天","page":1,"page_size":10})).await.unwrap();
            let song=&result["page"]["items"][0];
            assert!(song["title"].is_string());
            println!("search: {}",song["title"]);
            let id=song["id"].as_str().unwrap().parse::<u64>().unwrap();
            let lyrics=query("lyrics",json!({"hash":song["hash"],"song_id":id,"duration_ms":song["duration_ms"],"all_candidates":false})).await;
            println!("lyrics: {:?}",lyrics.map(|v|v.as_str().unwrap().len()));
            let url=source(&Source{path:None,id:id as f64,album_id:song["album_id"].as_str().unwrap().parse().unwrap_or_default(),audio_id:None,title:String::new(),hash:song["hash"].as_str().unwrap().into(),cloud:None},"standard").await;
            println!("playback: {:?}",url.map(|s|!s.is_empty()));
            for (op,q) in [("everyday_style_recommend",json!({})),("top_song",Value::Null),("top_playlist",json!({"category_id":"660"})),("rank_list",Value::Null),("personal_fm",json!({}))] {
                println!("{op}: {:?}",query(op,q).await.map(|v|v.as_array().or(v["songs"].as_array()).map(Vec::len)));
            }
        })).unwrap();
    }
}

#[cfg(test)]
#[test]
fn suspended_request_only_resumes_once_and_cancellation_never_replays() {
    use crate::verification::{Verification, complete};
    use echo_api::util::verification::Challenge;
    use std::sync::atomic::{AtomicUsize, Ordering};
    crate::RUNTIME.block_on(async {
        for (cancel, reject_again) in [(false, false), (false, true), (true, false)] {
            let count = std::sync::Arc::new(AtomicUsize::new(0));
            let calls = count.clone();
            let request = tokio::spawn(async move {
                dispatch(
                    false,
                    None,
                    |_| Ok(Request::Capabilities),
                    move |_| {
                        let first = calls.fetch_add(1, Ordering::SeqCst) == 0;
                        async move {
                            if first || reject_again {
                                Err(ApiError::challenge(Challenge {
                                    event_id: "synthetic".into(),
                                }))
                            } else {
                                Ok(json!({"done":true}))
                            }
                        }
                    },
                )
                .await
            });
            let mut state = Verification::next(0).await.unwrap();
            while state["prompt"].is_null() {
                state = tokio::time::timeout(
                    std::time::Duration::from_secs(2),
                    Verification::next(state["version"].as_u64().unwrap() as u32),
                )
                .await
                .unwrap()
                .unwrap();
            }
            let id = state["prompt"]["id"].as_str().unwrap();
            assert_eq!(count.load(Ordering::SeqCst), 1);
            if cancel {
                Verification::cancel(id.into())
            } else {
                complete(id).unwrap()
            }
            let result = request.await.unwrap();
            assert_eq!(count.load(Ordering::SeqCst), if cancel { 1 } else { 2 });
            if cancel || reject_again {
                assert!(result.is_err())
            } else {
                assert_eq!(result.unwrap()["done"], true)
            }
            assert!(Verification::next(0).await.unwrap()["prompt"].is_null());
        }
    });
}
