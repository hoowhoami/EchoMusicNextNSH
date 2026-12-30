use crate::catalog::execute;
use echo_api::Request;
use nsh_core::prelude::JsObject;
use serde_json::Value;

#[derive(JsObject)]
pub struct RankOption {
    id: String,
    title: String,
    cover_url: String,
    description: String,
    frequency: String,
    published_at: String,
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().trim().to_owned()
}

fn options(rows: &Value) -> Result<Vec<RankOption>, String> {
    let list = rows.as_array().ok_or("无法读取榜单目录")?;
    Ok(list
        .iter()
        .filter_map(|row| {
            let id = row["id"].as_u64().filter(|&n| n > 0)?;
            Some(RankOption {
                id: id.to_string(),
                title: text(&row["title"]),
                cover_url: text(&row["cover_url"]),
                description: text(&row["description"]),
                frequency: text(&row["update_frequency"]),
                published_at: text(&row["published_at"]),
            })
        })
        .collect())
}

pub async fn ranks(recommended: bool) -> Result<Vec<RankOption>, String> {
    let result = execute(|identity| {
        Ok(if recommended {
            Request::RankTop { identity }
        } else {
            Request::RankList { identity }
        })
    })
    .await?;
    options(&result)
}

fn resource_id(id: &str) -> Result<u64, String> {
    id.parse::<u64>()
        .ok()
        .filter(|&n| n > 0)
        .ok_or_else(|| "无效的资源编号".into())
}

pub async fn rank_tracks(id: String) -> Result<Value, String> {
    execute(|identity| {
        Ok(Request::RankAudio {
            query: echo_api::module::rank_audio::Query {
                rank_id: resource_id(&id)?,
            },
            identity,
        })
    })
    .await
}

// Match MvDetailContext's default 1080p preference. If all sources exceed
// the limit, take the smallest. Prefer AVC and then bitrate at a tie.
#[cfg(test)]
fn preferred_hash(versions: &Value) -> Option<String> {
    select_hash(versions, 1080)
}
fn select_hash(versions: &Value, resolution_limit: u32) -> Option<String> {
    let limit = match resolution_limit {
        1080 | 720 | 540 | 432 | 270 => resolution_limit as u64,
        _ => 1080,
    };
    let rows = versions.as_array()?;
    let mut unknown = None;
    for row in rows {
        let Some(sources) = row["sources"].as_array() else {
            continue;
        };
        let mut best = None;
        for source in sources {
            let hash = text(&source["hash"]);
            if hash.is_empty() {
                continue;
            }
            let width = source["width"].as_u64().unwrap_or_default();
            let height = source["height"].as_u64().unwrap_or_default();
            let resolution = match (width, height) {
                (_, 0) => match source["quality"].as_str().unwrap_or_default() {
                    "fhd" => 1080,
                    "hd" => 720,
                    "qhd" => 540,
                    "sd" => 432,
                    "ld" => 270,
                    _ => 0,
                },
                (0, h) => h,
                (w, h) => w.min(h),
            };
            if resolution == 0 {
                unknown.get_or_insert(hash);
                continue;
            }
            let score = (
                resolution <= limit,
                if resolution <= limit {
                    resolution
                } else {
                    u64::MAX - resolution
                },
                source["codec"] == "H.264",
                source["bit_rate"].as_u64().unwrap_or_default(),
            );
            if best.as_ref().is_none_or(|(old, _)| score > *old) {
                best = Some((score, hash));
            }
        }
        if let Some((_, hash)) = best {
            return Some(hash);
        }
    }
    unknown
}

pub async fn song_mv(id: String, resolution: u32) -> Result<String, String> {
    let versions = execute(|identity| {
        Ok(Request::KmrAudioMv {
            query: echo_api::module::kmr_audio_mv::Query {
                album_audio_id: resource_id(&id)?,
            },
            identity,
        })
    })
    .await?;
    select_hash(&versions, resolution).ok_or_else(|| "该歌曲暂无可播放的 MV".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn directory_preserves_ids_and_omits_invalid_entries() {
        let list = options(
            &json!([{"id":null},{"id":0},{"id":u64::MAX,"title":" 热门 ","published_at":null}]),
        )
        .unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].title, "热门");
        assert_eq!(resource_id(&list[0].id).unwrap(), u64::MAX);
        assert!(resource_id("0").is_err());
        assert!(options(&json!({})).is_err());
    }
    #[test]
    fn mv_resolution_prefers_compatible_sources() {
        let versions = json!([{"sources":[{"height":2160,"hash":"hi"},{"quality":"hd","hash":"hd"},{"height":1080,"codec":"H.265","hash":"hevc"},{"width":1080,"height":1920,"codec":"H.264","hash":"avc"}]}]);
        assert_eq!(select_hash(&versions, 720).as_deref(), Some("hd"));
        assert_eq!(preferred_hash(&versions).as_deref(), Some("avc"));
        assert_eq!(
            preferred_hash(
                &json!([{"sources":[{"height":2160,"hash":"hi"},{"height":1440,"hash":"lower"}]}])
            )
            .as_deref(),
            Some("lower")
        );
        assert!(preferred_hash(&json!([])).is_none());
    }
}
