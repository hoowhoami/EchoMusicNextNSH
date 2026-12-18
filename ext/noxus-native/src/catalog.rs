use crate::player::Source;
use base64::{Engine, engine::general_purpose::STANDARD};
use echo_api::util::request::ApiClient;
use serde_json::{Value, json};
use std::io::Read;
use std::sync::{LazyLock, Mutex, OnceLock};
use uuid::Uuid;

type Response = Result<Value, String>;

static CLIENT: OnceLock<ApiClient> = OnceLock::new();
// Credentials are session-only. Never forward authorization objects to the UI.
static IDENTITY: LazyLock<Mutex<Value>> = LazyLock::new(|| {
    Mutex::new(json!({
        "mid":Uuid::new_v4().simple().to_string(), "dfid":"-", "device_name":"Noxus"
    }))
});

async fn call(op: &str, query: Value) -> Response {
    let mut body = json!({"operation": op, "identity": IDENTITY.lock().unwrap().clone()});
    if !query.is_null() {
        body["query"] = query;
    }
    let request = serde_json::from_value(body).map_err(|_| format!("请求参数错误 · {op}"))?;
    if CLIENT.get().is_none() {
        let _ = CLIENT.set(ApiClient::new().map_err(|e| e.message)?);
    }
    let bytes = Box::pin(echo_api::execute(request, CLIENT.get().unwrap()))
        .await
        .map_err(|e| {
            if let Some(code) = e.code {
                format!("{} ({code})", e.message)
            } else {
                e.message
            }
        })?;
    serde_json::from_slice(&bytes).map_err(|_| "无法读取音乐服务响应".into())
}

pub fn logout() {
    let mut identity = IDENTITY.lock().unwrap();
    identity["userid"] = json!(0);
    identity["token"] = json!("");
}

pub async fn query(op: &str, query: Value) -> Response {
    match op {
        "top_song"
        | "top_playlist"
        | "everyday_style_recommend"
        | "everyday_recommend"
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
        | "login_qr_key"
        | "search_hot"
        | "ai_free_scene"
        | "discovery_card_single"
        | "artist_lists"
        | "ai_free_scene_recommend" => call(op, query).await,
        "personal_fm" => call(op, json!({})).await,
        "login_qr_check" => {
            let mut result = call(op, query).await?;
            if let Some(auth) = result
                .as_object_mut()
                .and_then(|r| r.remove("authorization"))
            {
                let mut identity = IDENTITY.lock().unwrap();
                identity["userid"] = auth["user_id"].clone();
                identity["token"] = auth["token"].clone();
                result["nickname"] = auth["nickname"].clone();
                result["avatar_url"] = auth["avatar_url"].clone();
            }
            Ok(result)
        }
        "lyrics" => lyrics(query).await,
        _ => Err("不支持的操作".into()),
    }
}

pub async fn source(track: &Source, quality: &str) -> Result<String, String> {
    if let Some(path) = track.path.as_deref() {
        if !std::path::Path::new(path).is_file() {
            return Err("本地文件已移动或不可用".into());
        }
        return Ok(path.to_owned());
    }
    let result = if track.cloud == Some(true) {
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
    result["urls"][0]
        .as_str()
        .filter(|v| v.starts_with("https://") || v.starts_with("http://"))
        .map(str::to_owned)
        .ok_or_else(|| "没有可播放的地址，请检查账号权限或音质".into())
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
