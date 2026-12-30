use super::*;

// Only an explicit copy operation may access the current credential. The
// settings page, app snapshots and exported diagnostics use the public fields.
pub(super) fn visible(c: &mut Connection) -> rusqlite::Result<Value> {
    let (mut identity, profile) = load(c)?;
    if let Some(data) = identity.as_object_mut() {
        data.remove("token");
        data.remove("t1");
    }
    identity["userid"] = profile["id"].clone();
    identity["nickname"] = profile["nickname"].clone();
    Ok(identity)
}

fn parse(input: &str) -> Result<Value, String> {
    let raw = input.trim();
    if raw.len() > 32768 {
        return Err("用户信息过长".into());
    }
    let mut value = if raw.starts_with('{') {
        serde_json::from_str(raw).map_err(|_| "用户信息 JSON 格式无效")?
    } else {
        let mut data = json!({});
        for entry in raw.split([';', '\n']) {
            if let Some((k, v)) = entry.split_once('=') {
                data[k.trim()] = json!(v.trim())
            }
        }
        data
    };
    let userid = value
        .get("userid")
        .or_else(|| value.get("user_id"))
        .ok_or("缺少用户 ID")?;
    let id = userid
        .as_u64()
        .or_else(|| userid.as_str()?.parse().ok())
        .filter(|v| *v > 0)
        .ok_or("用户 ID 无效")?;
    let token = value["token"].as_str().unwrap_or_default().trim();
    if token.is_empty() || token.chars().any(char::is_control) {
        return Err("缺少有效的 token".into());
    }
    value["token"] = json!(token);
    value["userid"] = json!(id.to_string());
    Ok(value)
}

fn write(
    c: &mut Connection,
    data: &Value,
    overwrite: bool,
    publish: fn(&mut Connection) -> rusqlite::Result<Value>,
) -> rusqlite::Result<Value> {
    let uid = data["userid"].as_str().unwrap();
    let existing=c.query_row("SELECT profile,1 FROM account WHERE uid=?1 UNION ALL SELECT profile,0 FROM saved_accounts WHERE uid=?1",[uid],|r|Ok((r.get::<_,String>(0)?,r.get::<_,bool>(1)?))).optional()?;
    if existing.is_some() && !overwrite {
        return Ok(json!({"confirm":uid}));
    }
    let current = existing.as_ref().is_some_and(|(_, active)| *active);
    let mut profile = existing
        .and_then(|(p, _)| serde_json::from_str::<Value>(&p).ok())
        .unwrap_or(json!({}));
    for (src, dst) in [
        ("nickname", "nickname"),
        ("avatar_url", "avatar_url"),
        ("t1", "refresh"),
        ("refresh_credential", "refresh"),
    ] {
        if let Some(v) = data[src].as_str() {
            profile[dst] = json!(v)
        }
    }
    if !current && data["t1"].is_null() && data["refresh_credential"].is_null() {
        profile["refresh"] = json!("")
    }
    let token = data["token"].as_str().unwrap();
    let activate = current
        || !c.query_row("SELECT EXISTS(SELECT 1 FROM account)", [], |r| {
            r.get::<_, bool>(0)
        })?;
    if activate {
        saved::activate(c, uid.to_string(), token, profile)?;
        return Ok(json!({"user":publish(c)?}));
    }
    c.execute(
        "INSERT OR REPLACE INTO saved_accounts(uid,token,profile) VALUES(?1,?2,?3)",
        params![uid, token, profile.to_string()],
    )?;
    Ok(json!({"added":true}))
}
pub(super) async fn import(input: String, overwrite: bool) -> Result<Value, String> {
    let data = parse(&input)?;
    background(move || run(false, |c| write(c, &data, overwrite, publish))).await
}

fn reset_rows(c: &mut Connection) -> rusqlite::Result<()> {
    let tx = c.transaction()?;
    tx.execute("DELETE FROM account", [])?;
    tx.execute("DELETE FROM device", [])?;
    tx.commit()
}

pub(super) fn reset(c: &mut Connection) -> rusqlite::Result<()> {
    reset_rows(c)?;
    *IDENTITY.lock().unwrap() = json!({});
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn current_and_inactive_import_are_separate() {
        // Exercise the real DB writes without replacing the service identity
        // used by concurrent catalog and playlist requests.
        let write = |db: &mut Connection, data: &Value, overwrite| {
            super::write(db, data, overwrite, |c| load(c).map(|(_, profile)| profile))
        };
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(crate::storage::DATA).unwrap();
        db.execute_batch(SCHEMA).unwrap();
        assert!(parse("userid=123").is_err());
        let data = parse("userid=42;token=fixture").unwrap();
        write(&mut db, &data, false).unwrap();
        let other = parse(r#"{"userid":"18446744073709551615","token":"fixture2"}"#).unwrap();
        assert_eq!(write(&mut db, &other, false).unwrap()["added"], true);
        assert_eq!(
            write(&mut db, &other, false).unwrap()["confirm"],
            u64::MAX.to_string()
        );
        assert_eq!(write(&mut db, &data, false).unwrap()["confirm"], "42");
        assert_eq!(visible(&mut db).unwrap()["userid"], "42");
        assert!(!visible(&mut db).unwrap().to_string().contains("fixture"));
        reset_rows(&mut db).unwrap();
        assert_eq!(saved::list(&mut db).unwrap().as_array().unwrap().len(), 1);
    }
}

// Never put credentials in the renderer's profile or a command argument.
pub(super) fn copy(uid: String, header: bool) -> Result<(), String> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    if std::env::var_os("NOXUS_TEST_ROOT").is_some() {
        return Err("隔离运行时不写入系统剪贴板".into());
    }
    let data = IDENTITY.lock().map_err(|_| "无法读取账号")?.clone();
    if uid.is_empty()
        || data["userid"].as_u64().map(|id| id.to_string()) != Some(uid.clone())
        || data["token"].as_str().unwrap_or_default().is_empty()
    {
        return Err("当前登录状态已更改，请重新打开".into());
    }
    let text = if header {
        let mut parts = vec![format!("userid={uid}")];
        for (k, name) in [
            ("token", "token"),
            ("t1", "t1"),
            ("dfid", "dfid"),
            ("mid", "KUGOU_API_MID"),
            ("guid", "KUGOU_API_GUID"),
            ("mac", "KUGOU_API_MAC"),
            ("device_name", "KUGOU_API_DEV"),
        ] {
            if let Some(v) = data[k].as_str().filter(|v| !v.is_empty()) {
                parts.push(format!("{name}={v}"))
            }
        }
        parts.join(";")
    } else {
        json!({"userid":uid,"token":data["token"],"t1":data["t1"]}).to_string()
    };
    #[cfg(target_os = "macos")]
    let mut tool = Command::new("/usr/bin/pbcopy");
    #[cfg(target_os = "windows")]
    let mut tool = Command::new("clip.exe");
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let mut tool = if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        Command::new("wl-copy")
    } else {
        let mut c = Command::new("xclip");
        c.args(["-selection", "clipboard"]);
        c
    };
    let mut child = tool
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|_| "系统剪贴板暂不可用")?;
    let result = child.stdin.take().unwrap().write_all(text.as_bytes());
    if !child.wait().is_ok_and(|s| s.success()) || result.is_err() {
        return Err("复制失败".into());
    }
    Ok(())
}
