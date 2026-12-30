use super::*;
use crate::catalog::{error_text, raw};

// Only inactive sessions live here. The active row and the archive change in
// one transaction, so logout cannot silently select a different user.
pub(super) fn activate(
    c: &mut Connection,
    uid: String,
    token: &str,
    profile: Value,
) -> rusqlite::Result<()> {
    let tx = c.transaction()?;
    tx.execute(
        "INSERT OR REPLACE INTO saved_accounts(uid,token,profile)
         SELECT uid,token,profile FROM account WHERE uid<>?1",
        [&uid],
    )?;
    tx.execute("DELETE FROM saved_accounts WHERE uid=?1", [&uid])?;
    tx.execute(
        "INSERT OR REPLACE INTO account VALUES(1,?1,?2,?3)",
        params![uid, token, profile.to_string()],
    )?;
    tx.commit()
}

pub(super) fn public(uid: String, profile: &Value) -> Value {
    json!({"id":uid,"nickname":profile["nickname"],"avatar_url":profile["avatar_url"],"badge":profile["badge"]})
}

pub(super) fn list(c: &mut Connection) -> rusqlite::Result<Value> {
    let mut rows = c.prepare(
        "SELECT uid,profile,1 AS active,0 AS seq FROM account
         UNION ALL SELECT uid,profile,0,seq FROM saved_accounts
         ORDER BY active DESC,seq DESC",
    )?;
    let items = rows
        .query_map([], |r| {
            let data: String = r.get(1)?;
            let profile = serde_json::from_str(&data).map_err(|_| rusqlite::Error::InvalidQuery)?;
            Ok(public(r.get(0)?, &profile))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(Value::Array(items))
}

pub(super) fn forget(c: &mut Connection, uid: &str) -> rusqlite::Result<()> {
    if c.execute("DELETE FROM saved_accounts WHERE uid=?1", [uid])? != 1 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
}

fn candidate(c: &mut Connection, uid: &str) -> rusqlite::Result<Value> {
    c.query_row(
        "SELECT token,profile FROM saved_accounts WHERE uid=?1",
        [uid],
        |r| {
            let data: String = r.get(1)?;
            let profile: Value =
                serde_json::from_str(&data).map_err(|_| rusqlite::Error::InvalidQuery)?;
            Ok(json!({
                "token":r.get::<_,String>(0)?,
                "refresh_credential":profile["refresh"],
                "avatar_url":profile["avatar_url"],
                "nickname":profile["nickname"]
            }))
        },
    )
}

fn badge(v: &Value) -> &'static str {
    if v["identity"]["singer"] == true {
        "singer"
    } else if v["identity"]["talent_bits"].as_u64().unwrap_or_default() != 0 {
        "talent"
    } else {
        ""
    }
}

// Never publish candidate credentials to IDENTITY, even during a challenge.
pub(super) async fn validate(id: String, uid: String) -> Result<Value, String> {
    let user = uid
        .parse::<u64>()
        .ok()
        .filter(|n| *n > 0)
        .ok_or("无效账号")?;
    let mut auth = background(move || run(false, |c| candidate(c, &uid))).await?;
    let mut identity = request_identity(true)?;
    identity.userid = user;
    identity.token = auth["token"].as_str().unwrap_or_default().into();
    identity.t1 = auth["refresh_credential"]
        .as_str()
        .unwrap_or_default()
        .into();
    for retried in [false, true] {
        check_attempt(&id)?;
        let result = tokio::time::timeout(
            std::time::Duration::from_secs(15),
            raw(Request::UserDetail {
                identity: identity.clone(),
            }),
        )
        .await
        .map_err(|_| "账号验证超时，请重试")?;
        check_attempt(&id)?;
        match result {
            Ok(data) => {
                if data["id"].as_u64() != Some(user) {
                    return Err("账号验证失败，请重试".into());
                }
                auth["user_id"] = json!(user);
                auth["badge"] = json!(badge(&data));
                for key in ["nickname", "avatar_url"] {
                    if data[key].as_str().is_some_and(|s| !s.is_empty()) {
                        auth[key] = data[key].clone()
                    }
                }
                stage(&id, auth)?;
                return Ok(json!({"expired":false}));
            }
            Err(e) if matches!(e.kind, "authentication" | "login_required") => {
                return Ok(json!({"expired":true}));
            }
            Err(e) if !retried && e.kind == "challenge" && e.challenge.is_some() => {
                verification::suspend(e.challenge.unwrap().event_id, identity.clone(), Some(&id))
                    .await?;
            }
            Err(e) => return Err(error_text(e)),
        }
    }
    Err("账号验证失败，请重试".into())
}

fn memberships(data: &Value) -> Value {
    let mut items = Vec::new();
    if data["user_type_code"].as_u64().unwrap_or_default() & 16 != 0 {
        items.push(json!({"kind":"super","begin":data["super_begins_at"],"expires":data["super_expires_at"]}));
    }
    if data["vip_type_code"] == 6 {
        items.push(json!({"kind":"deluxe","begin":data["deluxe_begins_at"],"expires":data["deluxe_expires_at"]}));
    }
    for product in data["products"].as_array().into_iter().flatten() {
        if product["active"] != true || product["business"] != "concept" {
            continue;
        }
        let kind = match product["product"].as_str() {
            Some("svip") => "concept",
            Some("tvip") => "music",
            _ => continue,
        };
        items.push(json!({"kind":kind,"begin":product["begins_at"],"year":product["year_code"],"expires":product["expires_at"]}));
    }
    let concept = data["products"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|p| p["business"] == "concept" && p["product"] == "svip")
        .unwrap_or(&Value::Null);
    json!({"memberships":items,"annual":data["annual_type_code"],"vipGrade":data["membership_grade"],
       "vipScore":data["membership_score"],"quota":concept["daily_quota"],"concept":concept["active"]})
}

pub(super) async fn panel(uid: String, part: String) -> Result<Value, String> {
    let user = uid
        .parse::<u64>()
        .ok()
        .filter(|n| *n > 0)
        .ok_or("无效账号")?;
    let data = if part == "duration" {
        execute(Request::UserGradeInfo {
            identity: request_identity(true)?,
            query: api::user_grade_info::Query {
                user_id: Some(user),
            },
        })
        .await?
    } else {
        verified(false, None, |identity| {
            if identity.userid != user {
                return Err("账号已切换".into());
            }
            Ok(match part.as_str() {
                "detail" => Request::UserDetail { identity },
                "vip" => Request::UserVipDetail { identity },
                "grade" => Request::UserGradeInfo {
                    identity,
                    query: api::user_grade_info::Query { user_id: None },
                },
                _ => return Err("未知账号信息".into()),
            })
        })
        .await?
    };
    if data["user_id"].as_u64().is_some_and(|n| n != user) {
        return Err("账号信息不匹配".into());
    }
    Ok(match part.as_str() {
        "detail" => {
            let kind = badge(&data);
            let profile = json!({
                "gender":data["gender"],"ip":data["ip_location"],"province":data["province"],"city":data["city"],
                "registered":data["registered_at_seconds"],"birthday":data["birthday"],"visitors":data["visitors"],
                "identity":data["identity"],"badge":kind, "nickname":data["nickname"], "avatar_url":data["avatar_url"],
                "biography":data["biography"], "friends":data["friends"], "follows":data["follows"],
                "fans":data["fans"], "minutes":data["listening_minutes"], "level":data["grade"]
            });
            // Refresh only display fields. A concurrent token renewal must survive.
            let _ = background(move || {
                run(false,|c|{
                    c.execute(
                        "UPDATE account SET profile=json_set(profile,
                           '$.badge',?1,
                           '$.nickname',coalesce(nullif(?2,''),json_extract(profile,'$.nickname')),
                           '$.avatar_url',coalesce(nullif(?3,''),json_extract(profile,'$.avatar_url')))
                         WHERE uid=?4",
                        params![kind,data["nickname"].as_str(),data["avatar_url"].as_str(),uid],
                    )?;
                    Ok(())
                })
            }).await;
            profile
        }
        "vip" => memberships(&data),
        _ => {
            json!({"seconds":data["listening_seconds"],"grade":data["grade"],"speed":data["listening_speed"],
        "points":data["current_points"],"base":data["grade_points"],"next":data["next_grade_points"],"nextGrade":data["next_grade"]})
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn membership_precedence_and_public_fields() {
        let data = memberships(&json!({
            "user_type_code":16,"vip_type_code":6,"extension":"private",
            "products":[
              {"business":"concept","product":"svip","active":true},
              {"business":"concept","product":"tvip","active":false},
              {"business":"other","product":"tvip","active":true}
            ]
        }));
        assert_eq!(data["memberships"].as_array().unwrap().len(), 3);
        assert_eq!(data["memberships"][0]["kind"], "super");
        assert_eq!(data["memberships"][1]["kind"], "deluxe");
        assert_eq!(data["memberships"][2]["kind"], "concept");
        assert!(!data.to_string().contains("private"));
    }

    #[test]
    fn storage_failure_rolls_back_both_accounts() {
        let dir = tempfile::tempdir().unwrap();
        let mut c =
            crate::storage::open(&dir.path().join("rollback.db"), crate::storage::DATA).unwrap();
        for uid in [1, 2] {
            save(&mut c, &json!({"user_id":uid,"token":"mock"})).unwrap();
        }
        c.execute_batch(
            "CREATE TRIGGER fail_insert BEFORE INSERT ON account
                         BEGIN SELECT RAISE(ABORT,'mock storage failure'); END;",
        )
        .unwrap();
        assert!(save(&mut c, &json!({"user_id":1,"token":"new"})).is_err());
        assert_eq!(load(&mut c).unwrap().1["id"], "2");
        assert_eq!(candidate(&mut c, "1").unwrap()["token"], "mock");
        assert!(candidate(&mut c, "2").is_err());
    }

    #[test]
    fn switch_reopen_logout_and_remove() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("accounts.db");
        let mut c = crate::storage::open(&path, crate::storage::DATA).unwrap();
        for user in [1, 2, 3, 3] {
            save(&mut c,&json!({"user_id":user,"nickname":format!("用户{user}"),"token":format!("secret{user}"),"refresh_credential":"secret-refresh"})).unwrap();
        }
        drop(c);
        let mut c = crate::storage::open(&path, crate::storage::DATA).unwrap();
        let rows = list(&mut c).unwrap();
        assert!(!rows.to_string().contains("secret"));
        assert_eq!(rows.as_array().unwrap().len(), 3);
        assert_eq!(rows[0]["id"], "3");
        assert_eq!(rows[1]["id"], "2");
        assert!(forget(&mut c, "3").is_err());
        let mut auth = candidate(&mut c, "1").unwrap();
        assert_eq!(auth["token"], "secret1");
        assert_eq!(auth["refresh_credential"], "secret-refresh");
        auth["user_id"] = json!(1);
        assert_eq!(load(&mut c).unwrap().1["id"], "3");
        save(&mut c, &auth).unwrap();
        assert!(candidate(&mut c, "1").is_err());
        assert_eq!(list(&mut c).unwrap()[1]["id"], "3");
        c.execute("DELETE FROM account", []).unwrap();
        assert_eq!(load(&mut c).unwrap().1, Value::Null);
        forget(&mut c, "3").unwrap();
        assert_eq!(list(&mut c).unwrap()[0]["id"], "2");
    }
}
