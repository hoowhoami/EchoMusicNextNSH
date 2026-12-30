use super::*;
use echo_api::util::request::Identity;
use std::io::Read;

fn target(input: &Value) -> Result<u64, String> {
    input["id"]
        .as_str()
        .and_then(|v| v.parse().ok())
        .filter(|id| *id > 0)
        .ok_or_else(|| "无效的用户".into())
}

fn request(identity: Identity, op: &str, input: &Value) -> Result<Request, String> {
    macro_rules! query {
        () => {
            serde_json::from_value(input.clone()).map_err(|_| "个人中心参数有误")?
        };
    }
    Ok(match op {
        "identity" => Request::UserInfo { identity },
        "products" => Request::UserBatchUnionVipinfo {
            query: api::user_batch_union_vipinfo::Query {
                user_ids: vec![identity.userid],
            },
            identity,
        },
        "rank" => Request::YouthListenLevelRank {
            identity,
            query: query!(),
        },
        "update" => Request::UserUpdate {
            identity,
            query: query!(),
        },
        "upload" => Request::UserAvatarUpload {
            identity,
            query: query!(),
        },
        "avatar" => Request::UserUpdateAvatar {
            identity,
            query: query!(),
        },
        "preferences" => Request::UserPreference { identity },
        "savePreferences" => Request::UserPreferenceUpdate {
            identity,
            query: query!(),
        },
        "blacklist" => Request::BlacklistList {
            identity,
            query: query!(),
        },
        "changeBlacklist" => Request::Blacklist {
            identity,
            query: query!(),
        },
        "devices" => Request::LoginDevice { identity },
        "kick" => Request::LoginDeviceKick {
            identity,
            query: query!(),
        },
        "friends" => Request::UserFriends { identity },
        "follows" => Request::UserFollow { identity },
        "fans" => Request::UserFans { identity },
        "visitors" => Request::UserVisitors { identity },
        "follow" => Request::UserFollowAdd {
            identity,
            id: target(input)?,
        },
        "unfollow" => Request::UserFollowDel {
            identity,
            id: target(input)?,
        },
        "followArtist" => Request::ArtistFollow {
            identity,
            id: target(input)?,
        },
        "unfollowArtist" => Request::ArtistUnfollow {
            identity,
            id: target(input)?,
        },
        "messages" => Request::UserFollowMessage {
            identity,
            query: query!(),
        },
        "send" => Request::UserFollowChat {
            identity,
            query: query!(),
        },
        _ => return Err("未知个人中心操作".into()),
    })
}

async fn send(user: u64, op: &str, input: &Value) -> Result<Value, String> {
    let result = verified(false, None, |identity| {
        if identity.userid != user || identity.token.is_empty() {
            return Err("账号已切换，请重试".into());
        }
        request(identity, op, input)
    })
    .await?;
    if request_identity(false)?.userid != user {
        return Err("账号已切换，请重试".into());
    }
    Ok(result)
}

fn removable(row: &Value) -> bool {
    row["current"] == false
        && row["id"].as_str().is_some_and(|v| !v.is_empty())
        && ["active_at_seconds", "app_id", "client_version"]
            .iter()
            .all(|key| row[key].as_u64().unwrap_or(0) > 0)
}

fn removal(devices: &Value, input: &Value) -> Result<Value, String> {
    let row = devices
        .as_array()
        .and_then(|rows| {
            rows.iter().find(|row| {
                removable(row)
                    && [
                        "id",
                        "active_at_seconds",
                        "app_id",
                        "client_version",
                        "model",
                        "platform",
                    ]
                    .iter()
                    .all(|key| row[key] == input[key])
            })
        })
        .ok_or("设备已变化，请刷新后重试")?;
    Ok(
        json!({"target_mid":row["id"],"active_at_seconds":row["active_at_seconds"],
        "app_id":row["app_id"],"client_version":row["client_version"],
        "transport_fingerprint":row["transport_fingerprint"]}),
    )
}
fn strip(row: &mut Value, keys: &[&str]) {
    if let Some(map) = row.as_object_mut() {
        for k in keys {
            map.remove(*k);
        }
    }
}
fn public(op: &str, mut value: Value) -> Value {
    match op {
        "devices" => {
            for row in value.as_array_mut().into_iter().flatten() {
                row["removable"] = json!(removable(row));
                strip(row, &["transport_fingerprint"]);
            }
        }
        "friends" | "follows" | "fans" | "visitors" => {
            if value.get("unmapped_entries").is_some_and(|v| !v.is_null()) {
                value["has_unmapped_entries"] = json!(true);
            }
            strip(&mut value, &["unmapped_entries"]);
            for row in value["users"].as_array_mut().into_iter().flatten() {
                strip(row, &["provider_extension"]);
                for k in ["user_id", "artist_id"] {
                    if let Some(n) = row[k].as_u64() {
                        row[k] = json!(n.to_string())
                    }
                }
            }
        }
        "messages" => {
            if value["unmapped_records"]
                .as_array()
                .is_some_and(|v| !v.is_empty())
            {
                value["has_unmapped_records"] = json!(true);
            }
            strip(&mut value, &["unmapped_records"]);
            for row in value["records"].as_array_mut().into_iter().flatten() {
                if let Some(id) = row["sender_id"].as_u64() {
                    row["sender_id"] = json!(id.to_string());
                }
            }
        }
        "rank" => {
            strip(&mut value, &["extension", "membership_raw", "membership"]);
            for row in value["entries"].as_array_mut().into_iter().flatten() {
                strip(row, &["extension", "membership_raw"]);
            }
        }
        "blacklist" => {
            strip(&mut value, &["provider_fields", "source"]);
            for row in value["items"].as_array_mut().into_iter().flatten() {
                strip(row, &["source_record"]);
            }
        }
        "products" => {
            for author in value.as_array_mut().into_iter().flatten() {
                for row in author["products"].as_array_mut().into_iter().flatten() {
                    strip(row, &["extension"])
                }
            }
        }
        "preferences" => {
            for key in ["languages", "styles", "recommendation"] {
                strip(&mut value[key], &["raw"])
            }
        }
        _ => {}
    }
    value
}

fn read_avatar(path: &str) -> Result<String, String> {
    let file = std::fs::File::open(path).map_err(|_| "图片读取失败")?;
    let mut data = Vec::new();
    const LIMIT: u64 = 8 * 1024 * 1024;
    file.take(LIMIT + 1)
        .read_to_end(&mut data)
        .map_err(|_| "图片读取失败")?;
    if data.len() > LIMIT as usize {
        return Err("头像图片不能超过 8 MB".into());
    }
    if !matches!(
        image::guess_format(&data),
        Ok(image::ImageFormat::Jpeg | image::ImageFormat::Png | image::ImageFormat::Gif)
    ) {
        return Err("请选择 JPEG、PNG 或 GIF 图片".into());
    }
    Ok(STANDARD.encode(data))
}

pub(super) async fn action(uid: String, op: String, mut input: Value) -> Result<Value, String> {
    let user = uid
        .parse::<u64>()
        .ok()
        .filter(|n| *n > 0)
        .ok_or("请先登录")?;
    if request_identity(false)?.userid != user {
        return Err("账号已切换，请重试".into());
    }
    if op == "upload" {
        return Err("未知个人中心操作".into());
    }
    if op == "avatar" {
        let path = input["path"].as_str().ok_or("请选择本地图片")?.to_owned();
        let image = background(move || read_avatar(&path)).await?;
        let data = send(
            user,
            "upload",
            &json!({"image_base64":image,"local_date":input["date"]}),
        )
        .await?;
        input = json!({"file_name":data["file_name"]});
    } else if op == "kick" {
        // Re-read on confirmation. Fingerprints never leave the Rust side.
        input = removal(&send(user, "devices", &Value::Null).await?, &input)?;
    } else if op == "messages" || op == "send" {
        let id = target(&input)?;
        if user == id {
            return Err("不能给自己发私信".into());
        }
        strip(&mut input, &["id"]);
        input["target"] = json!(id);
    }
    let data = send(user, &op, &input).await?;
    if op == "update" || op == "avatar" {
        let nickname = input["nickname"].as_str().map(String::from);
        let avatar = data["avatar_url"].as_str().map(String::from);
        let _ = background(move || {
            run(false, |c| {
                c.execute(
                    "UPDATE account SET profile=json_set(profile,
                '$.nickname',coalesce(nullif(?1,''),json_extract(profile,'$.nickname')),
                '$.avatar_url',coalesce(nullif(?2,''),json_extract(profile,'$.avatar_url')))
                WHERE uid=?3",
                    params![nickname, avatar, uid],
                )?;
                Ok(())
            })
        })
        .await;
    }
    Ok(public(&op, data))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn device_removal_rechecks_target_and_keeps_fingerprint_private() {
        let devices = json!([{"id":"other","current":false,"transport_fingerprint":"private","active_at_seconds":123,"app_id":1,"client_version":2}]);
        let mut row = public("devices", devices.clone())[0].clone();
        assert!(!row.to_string().contains("private"));
        assert_eq!(
            removal(&devices, &row).unwrap()["transport_fingerprint"],
            "private"
        );
        row["active_at_seconds"] = json!(124);
        assert!(removal(&devices, &row).is_err());
        row["current"] = json!(true);
        assert!(!removable(&row));
    }
    #[test]
    fn profile_rows_strip_wire_data_and_preserve_ids() {
        let users = public(
            "fans",
            json!({"users":[{"user_id":u64::MAX,"provider_extension":"private"}]}),
        );
        assert_eq!(users["users"][0]["user_id"], u64::MAX.to_string());
        assert!(!users.to_string().contains("private"));
        let messages = public(
            "messages",
            json!({"records":[{"sender_id":u64::MAX}],"unmapped_records":["private"]}),
        );
        assert_eq!(messages["records"][0]["sender_id"], u64::MAX.to_string());
        assert_eq!(messages["has_unmapped_records"], true);
        assert!(!messages.to_string().contains("private"));
        let list = public(
            "blacklist",
            json!({"items":[{"key":"song","source_record":"private"}]}),
        );
        assert_eq!(list["items"][0], json!({"key":"song"}));
    }
}
