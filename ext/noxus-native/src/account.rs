mod preferences;
mod profile;
mod saved;
pub(crate) const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS saved_accounts(seq INTEGER PRIMARY KEY AUTOINCREMENT,uid TEXT NOT NULL UNIQUE,token TEXT NOT NULL,profile TEXT NOT NULL);";
use crate::{
    RUNTIME,
    catalog::{IDENTITY, direct as execute, request_identity, verified},
    storage::{background, device, run},
    verification,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use echo_api::{Request, module as api};
use nsh_core::prelude::*;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::sync::Mutex;
use uuid::Uuid;

struct Attempt {
    id: String,
    qr: Option<(u32, Value)>,
    candidates: Vec<u64>,
    authorization: Option<Value>,
}
static LOGIN: Mutex<Option<Attempt>> = Mutex::new(None);
fn attempt<T>(id: &str, f: impl FnOnce(&mut Attempt) -> T) -> Result<T, String> {
    LOGIN
        .lock()
        .unwrap()
        .as_mut()
        .filter(|v| v.id == id)
        .map(f)
        .ok_or_else(|| "登录已取消".into())
}
pub(crate) fn check_attempt(id: &str) -> Result<(), String> {
    attempt(id, |_| ())
}
fn stage(id: &str, auth: Value) -> Result<(), String> {
    if auth["user_id"].as_u64().unwrap_or(0) == 0 || auth["token"].as_str().unwrap_or("").is_empty()
    {
        return Err("登录服务未返回有效账号".into());
    }
    attempt(id, |v| v.authorization = Some(auth))
}
fn qr_image(data: &Value, provider: u32) -> Result<String, String> {
    let prefix = if provider == 4 {
        "data:image/jpeg;base64,"
    } else {
        "data:image/png;base64,"
    };
    let image = data["image_data_url"]
        .as_str()
        .filter(|s| s.len() <= 256 * 1024)
        .ok_or("二维码图片无效")?;
    let bytes = STANDARD
        .decode(image.strip_prefix(prefix).ok_or("二维码图片无效")?)
        .map_err(|_| "二维码图片无效")?;
    if !(if provider == 4 {
        bytes.starts_with(&[0xff, 0xd8])
    } else {
        bytes.starts_with(b"\x89PNG\r\n\x1a\n")
    }) {
        return Err("二维码图片无效".into());
    }
    let format = if provider == 4 {
        image::ImageFormat::Jpeg
    } else {
        image::ImageFormat::Png
    };
    let mut reader = image::ImageReader::with_format(std::io::Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(1024);
    limits.max_image_height = Some(1024);
    reader.limits(limits);
    let pixels = reader.decode().map_err(|_| "二维码图片无效")?.into_rgba8();
    let canvas = quiet_zone(&pixels)?;
    let mut png = std::io::Cursor::new(Vec::new());
    canvas
        .write_to(&mut png, image::ImageFormat::Png)
        .map_err(|_| "无法显示二维码")?;
    Ok(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(png.into_inner())
    ))
}

// The three providers pad their images differently. Match Next's 162:204
// content ratio without resampling any code pixels.
fn quiet_zone(pixels: &image::RgbaImage) -> Result<image::RgbImage, String> {
    let (mut left, mut top) = pixels.dimensions();
    let (mut right, mut bottom) = (0, 0);
    for (x, y, pixel) in pixels.enumerate_pixels() {
        let [r, g, b, a] = pixel.0.map(u32::from);
        if a > 0 && (11 * r + 16 * g + 5 * b) < 128 * 32 {
            left = left.min(x);
            top = top.min(y);
            right = right.max(x + 1);
            bottom = bottom.max(y + 1);
        }
    }
    if right <= left || bottom <= top {
        return Err("二维码图片无效".into());
    }
    let (w, h) = (right - left, bottom - top);
    let side = w.max(h);
    let edge = side + 2 * ((side * 21 + 81) / 162);
    let mut canvas = image::RgbImage::from_pixel(edge, edge, image::Rgb([255; 3]));
    for y in 0..h {
        for x in 0..w {
            let [r, g, b, a] = pixels.get_pixel(left + x, top + y).0.map(u32::from);
            let rgb = [r, g, b].map(|v| ((v * a + 255 * (255 - a) + 127) / 255) as u8);
            canvas.put_pixel((edge - w) / 2 + x, (edge - h) / 2 + y, image::Rgb(rgb));
        }
    }
    Ok(canvas)
}
async fn create(id: String, provider: u32) -> Result<String, String> {
    let data = verified(true, Some(&id), |identity| {
        Ok(match provider {
            0 => Request::LoginQrKey { identity },
            3 => Request::LoginQqQrCreate,
            4 => Request::LoginWxCreate,
            _ => return Err("未知登录方式".into()),
        })
    })
    .await?;
    let key = if provider == 3 {
        &data["session"]["qrsig"]
    } else {
        &data["key"]
    };
    if key.as_str().unwrap_or("").is_empty() {
        return Err("二维码不可用".into());
    }
    let image = qr_image(&data, provider)?;
    let session = if provider == 3 {
        data["session"].clone()
    } else {
        data["key"].clone()
    };
    attempt(&id, |v| v.qr = Some((provider, session)))?;
    Ok(image)
}
async fn poll(id: String) -> Result<String, String> {
    let (provider, key) = attempt(&id, |v| v.qr.clone())?.ok_or("二维码已过期")?;
    let data = verified(true, Some(&id), |identity| {
        Ok(match provider {
            3 => Request::LoginQqQrCheck {
                identity,
                query: serde_json::from_value(json!({"session":key}))
                    .map_err(|_| "QQ 登录已失效")?,
            },
            4 => Request::LoginWxCheck {
                query: api::login_wx_check::Query {
                    key: key.as_str().unwrap_or("").into(),
                },
            },
            _ => Request::LoginQrCheck {
                identity,
                query: api::login_qr_check::Query {
                    key: key.as_str().unwrap_or("").into(),
                },
            },
        })
    })
    .await?;
    check_attempt(&id)?;
    match data["state"].as_str().unwrap_or("") {
        s @ ("waiting" | "scanned" | "expired") => return Ok(s.into()),
        "authorized" if provider == 0 => stage(&id, data["authorization"].clone())?,
        "provider_authorized" if provider == 3 => {
            attempt(&id, |v| {
                v.qr = Some((provider, data["authorization"].clone()))
            })?;
            return Ok("authorizing".into());
        }
        "provider_code" if provider == 4 => {
            attempt(&id, |v| v.qr = Some((provider, data["code"].clone())))?;
            return Ok("authorizing".into());
        }
        _ => return Err("登录授权已失效，请重新扫码".into()),
    }
    Ok("authorized".into())
}
async fn exchange(id: String) -> Result<(), String> {
    let (provider, mut auth) = attempt(&id, |v| v.qr.take())?.ok_or("授权已失效")?;
    if provider == 4 {
        let code = auth.as_str().ok_or("微信授权已失效")?.to_owned();
        auth = execute(Request::LoginOpenplat {
            identity: request_identity(true)?,
            query: api::login_openplat::Query::Authorize { code },
        })
        .await?;
    }
    let auth = verified(true, Some(&id), |identity| {
        let authorization = serde_json::from_value(auth.clone()).map_err(|_| "登录授权已失效")?;
        Ok(match provider {
            3 => Request::LoginQq {
                identity,
                query: api::login_qq::Query { authorization },
            },
            4 => Request::LoginOpenplat {
                identity,
                query: api::login_openplat::Query::Finish { authorization },
            },
            _ => return Err("登录方式无效".into()),
        })
    })
    .await?;
    stage(&id, auth)
}
fn candidates(id: &str, data: &Value) -> Result<Value, String> {
    let rows = data["candidates"]
        .as_array()
        .filter(|a| !a.is_empty())
        .ok_or("账号列表无效，请重新获取验证码")?;
    let mut ids = Vec::new();
    let mut out = Vec::new();
    for row in rows {
        let uid = row["user_id"]
            .as_u64()
            .filter(|n| *n != 0)
            .ok_or("账号列表无效")?;
        ids.push(uid);
        out.push(
            json!({"id":uid.to_string(),"nickname":row["nickname"],"avatar":row["avatar_url"],"username":row["username"]}),
        );
    }
    attempt(id, |v| v.candidates = ids)?;
    Ok(Value::Array(out))
}
fn registered(identity: &Value) -> bool {
    identity["dfid"]
        .as_str()
        .is_some_and(|id| !id.trim().is_empty() && id != "-")
}

// Never persist account fields with the device or overwrite a newer registration.
fn store_registration(c: &mut Connection, mid: &str, dfid: &str) -> rusqlite::Result<()> {
    let tx = c.transaction()?;
    let mut data = device(&tx)?;
    if data["mid"] != mid || registered(&data) || dfid.trim().is_empty() || dfid == "-" {
        return Err(rusqlite::Error::InvalidQuery);
    }
    data["dfid"] = json!(dfid);
    tx.execute("UPDATE device SET value=?1 WHERE id=1", [data.to_string()])?;
    tx.commit()
}
fn load(c: &mut Connection) -> rusqlite::Result<(Value, Value)> {
    let mut identity = device(c)?;
    let row = c
        .query_row(
            "SELECT uid,token,profile FROM account WHERE id=1",
            [],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )
        .optional()?;
    if let Some((uid, token, data)) = row {
        let user = uid
            .parse::<u64>()
            .map_err(|_| rusqlite::Error::InvalidQuery)?;
        let profile: Value =
            serde_json::from_str(&data).map_err(|_| rusqlite::Error::InvalidQuery)?;
        identity["userid"] = json!(user);
        identity["token"] = json!(token);
        identity["t1"] = json!(profile["refresh"].as_str().unwrap_or(""));
        return Ok((identity, saved::public(uid, &profile)));
    }
    Ok((identity, Value::Null))
}
fn save(c: &mut Connection, v: &Value) -> rusqlite::Result<()> {
    let uid = v["user_id"]
        .as_u64()
        .filter(|id| *id != 0)
        .ok_or(rusqlite::Error::InvalidQuery)?;
    let token = v["token"]
        .as_str()
        .filter(|t| !t.is_empty())
        .ok_or(rusqlite::Error::InvalidQuery)?;
    let profile = json!({
        "nickname": v["nickname"].as_str().unwrap_or_default(),
        "avatar_url": v["avatar_url"].as_str().unwrap_or_default(),
        "badge":v["badge"],
        "refresh": v["refresh_credential"].as_str().unwrap_or_default()
    });
    saved::activate(c, uid.to_string(), token, profile)
}
fn publish(c: &mut Connection) -> rusqlite::Result<Value> {
    let (identity, profile) = load(c)?;
    *IDENTITY.lock().unwrap() = identity;
    Ok(profile)
}
fn clear(c: &mut Connection) -> rusqlite::Result<Value> {
    c.execute("DELETE FROM account", [])?;
    let profile = publish(c)?;
    let _ = c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)");
    Ok(profile)
}
#[module]
/// Local login lifecycle. The UI only receives a public profile.
pub struct Session;
#[module]
impl Session {
    /// Copy the signed-in user's credentials only for the explicit diagnostics action.
    pub async fn copy_account_info(uid: String, header: bool) -> Result<(), String> {
        background(move || preferences::copy(uid, header)).await
    }
    /// Public account and device values for the settings panel.
    pub async fn device_details() -> Result<Value, String> {
        background(|| run(false, preferences::visible)).await
    }
    /// Import the supplied session only after confirmation of an existing account.
    pub async fn import_account(input: String, overwrite: bool) -> Result<Value, String> {
        preferences::import(input, overwrite).await
    }
    /// Forget the current device and its active login after local confirmation.
    pub async fn reset_device() -> Result<(), String> {
        background(|| run(false, preferences::reset)).await
    }

    /// Probe the local API runtime and check for a previously assigned device.
    pub async fn prepare() -> Result<bool, String> {
        RUNTIME
            .spawn(async {
                execute(Request::Capabilities).await?;
                run(false, |c| device(c).map(|data| registered(&data)))
            })
            .await
            .map_err(|_| "基础服务初始化失败，请重试")?
    }

    /// Submit only the persisted device identity. The account is restored separately.
    pub async fn register_device() -> Result<(), String> {
        RUNTIME
            .spawn(async {
                let data = run(false, |c| device(c))?;
                if registered(&data) {
                    return Ok(());
                }
                let mid = data["mid"].as_str().ok_or("无法读取设备信息")?;
                let identity =
                    serde_json::from_value(data.clone()).map_err(|_| "无法读取设备信息")?;
                let result = tokio::time::timeout(
                    std::time::Duration::from_secs(30),
                    execute(Request::RegisterDev { identity }),
                )
                .await
                .map_err(|_| "正在注册设备信息...超时，请重试")??;
                let dfid = result["dfid"]
                    .as_str()
                    .ok_or("设备服务未返回有效设备身份，请重试")?;
                run(false, |c| store_registration(c, mid, dfid))
                    .map_err(|_| "设备信息保存失败，请重试".to_string())
            })
            .await
            .map_err(|_| "设备注册失败")?
    }

    /// Restore the device and signed-in profile before requesting user data.
    pub async fn restore() -> Result<Value, String> {
        background(|| run(false, publish)).await
    }
    /// Run a profile request bound to the currently displayed user.
    pub async fn profile(uid: String, operation: String, input: Value) -> Result<Value, String> {
        RUNTIME
            .spawn(profile::action(uid, operation, input))
            .await
            .map_err(|_| "个人中心请求失败")?
    }
    /// List saved public profiles, current first and then most recently used.
    pub async fn saved() -> Result<Value, String> {
        background(|| run(false, saved::list)).await
    }
    /// Remove one inactive account without changing the active session.
    pub async fn forget(uid: String) -> Result<(), String> {
        background(move || run(false, |c| saved::forget(c, &uid))).await
    }
    /// Verify a saved account and stage it for acceptance by the same attempt.
    pub async fn validate(id: String, uid: String) -> Result<Value, String> {
        RUNTIME
            .spawn(saved::validate(id, uid))
            .await
            .map_err(|_| "账号验证失败，请重试")?
    }
    /// Read public account details, membership, grade or listening duration.
    pub async fn panel(uid: String, part: String) -> Result<Value, String> {
        RUNTIME
            .spawn(saved::panel(uid, part))
            .await
            .map_err(|_| "读取账号信息失败")?
    }
    /// Start a login attempt, superseding any earlier one.
    pub fn begin() -> String {
        let id = Uuid::new_v4().to_string();
        let old = LOGIN.lock().unwrap().replace(Attempt {
            id: id.clone(),
            qr: None,
            candidates: Vec::new(),
            authorization: None,
        });
        if let Some(v) = old {
            verification::cancel_attempt(&v.id)
        }
        id
    }
    /// Cancel only the matching attempt.
    pub fn cancel(id: String) {
        let mut active = LOGIN.lock().unwrap();
        if active.as_ref().is_some_and(|v| v.id == id) {
            *active = None;
            verification::cancel_attempt(&id);
        }
    }
    /// Return the QR image without exposing its poll key.
    pub async fn code(id: String, provider: u32) -> Result<String, String> {
        RUNTIME
            .spawn(create(id, provider))
            .await
            .map_err(|_| "获取二维码失败")?
    }
    /// Check the active QR session without exposing provider credentials.
    pub async fn poll(id: String) -> Result<String, String> {
        RUNTIME
            .spawn(poll(id))
            .await
            .map_err(|_| "查询登录状态失败")?
    }
    /// Complete an authorized QQ or WeChat exchange.
    pub async fn exchange(id: String) -> Result<(), String> {
        RUNTIME
            .spawn(exchange(id))
            .await
            .map_err(|_| "无法完成授权登录")?
    }
    /// Stage a password login for this attempt.
    pub async fn password(id: String, username: String, password: String) -> Result<(), String> {
        RUNTIME
            .spawn(async move {
                let result = verified(true, Some(&id), |identity| {
                    Ok(Request::Login {
                        identity,
                        query: api::login::Query {
                            username: username.clone(),
                            password: password.clone(),
                            code: String::new(),
                        },
                    })
                })
                .await?;
                stage(&id, result)
            })
            .await
            .map_err(|_| "登录失败")?
    }
    /// Request the login code for the supplied mobile number.
    pub async fn send_sms(id: String, mobile: String) -> Result<(), String> {
        RUNTIME
            .spawn(async move {
                verified(true, Some(&id), |identity| {
                    Ok(Request::CaptchaSent {
                        identity,
                        query: api::captcha_sent::Query {
                            mobile: mobile.clone(),
                        },
                    })
                })
                .await?;
                check_attempt(&id)
            })
            .await
            .map_err(|_| "发送验证码失败")?
    }
    /// Stage a mobile login or return public account choices.
    pub async fn sms(
        id: String,
        mobile: String,
        code: String,
        selected: String,
    ) -> Result<Value, String> {
        RUNTIME
            .spawn(async move {
                let user_id = if selected.is_empty() {
                    None
                } else {
                    Some(
                        attempt(&id, |v| {
                            v.candidates
                                .iter()
                                .copied()
                                .find(|uid| uid.to_string() == selected)
                        })?
                        .ok_or("账号选择无效")?,
                    )
                };
                let result = verified(true, Some(&id), |identity| {
                    Ok(Request::LoginCellphone {
                        identity,
                        query: api::login_cellphone::Query {
                            mobile: mobile.clone(),
                            code: code.clone(),
                            user_id,
                        },
                    })
                })
                .await?;
                if result["state"] == "select_account" {
                    return candidates(&id, &result);
                }
                stage(&id, result)?;
                Ok(json!([]))
            })
            .await
            .map_err(|_| "验证码登录失败")?
    }
    /// Commit an active attempt. A nonempty expected ID pins reauthentication to its target.
    pub async fn accept(id: String, expected: String) -> Result<Value, String> {
        background(move || {
            let mut lock = LOGIN.lock().unwrap();
            let auth = lock
                .as_ref()
                .filter(|a| a.id == id)
                .and_then(|a| a.authorization.as_ref())
                .ok_or("登录已取消")?;
            if !expected.is_empty()
                && auth["user_id"]
                    .as_u64()
                    .map(|uid| uid.to_string())
                    .as_deref()
                    != Some(expected.as_str())
            {
                return Err("登录的账号与目标账号不一致，请登录目标账号".into());
            }
            let result = run(false, |c| {
                save(c, auth)?;
                publish(c)
            })?;
            *lock = None;
            verification::session_changed(true);
            Ok(result)
        })
        .await
    }
    /// Remove the local account while keeping the device identity.
    pub async fn logout() -> Result<Value, String> {
        background(|| {
            let mut lock = LOGIN.lock().unwrap();
            *lock = None;
            let profile = run(false, clear)?;
            verification::session_changed(false);
            Ok(profile)
        })
        .await
    }
    /// Refresh the active account. Transient errors retain the local session.
    pub async fn renew() -> Result<Value, String> {
        let identity = request_identity(false)?;
        if identity.userid == 0 {
            return Ok(Value::Null);
        }
        let guard = identity.token.clone();
        let result = RUNTIME
            .spawn(async move {
                verified(false, None, |current| {
                    if current.userid != identity.userid || current.token != identity.token {
                        return Err("登录状态已变更".into());
                    }
                    Ok(Request::LoginToken { identity: current })
                })
                .await
            })
            .await
            .map_err(|_| "账号刷新失败")?;
        background(move || {
            run(false, |c| {
                if IDENTITY.lock().unwrap()["token"] != guard {
                    return load(c).map(|v| v.1);
                }
                match result {
                    Ok(mut updated) => {
                        let (_, old) = load(c)?;
                        for key in ["nickname", "avatar_url", "badge"] {
                            if updated[key].as_str().unwrap_or("").is_empty() {
                                updated[key] = old[key].clone()
                            }
                        }
                        save(c, &updated)?;
                        publish(c)
                    }

                    Err(_) => load(c).map(|v| v.1),
                }
            })
        })
        .await
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn qr_padding_is_provider_independent() {
        let mut image = image::RgbaImage::new(190, 180);
        assert!(quiet_zone(&image).is_err());
        for (x, y) in [(7, 3), (168, 164)] {
            image.put_pixel(x, y, image::Rgba([0, 0, 0, 255]));
        }
        let result = quiet_zone(&image).unwrap();
        assert_eq!(result.dimensions(), (204, 204));
        assert_eq!(result.get_pixel(21, 21).0, [0; 3]);
        assert_eq!(result.get_pixel(182, 182).0, [0; 3]);
        assert_eq!(result.get_pixel(22, 22).0, [255; 3]);
        assert!(qr_image(&json!({"image_data_url":"data:image/png;base64,AA=="}), 0).is_err());
    }
    #[test]
    fn device_registration_requires_a_matching_unassigned_device() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(crate::storage::DATA).unwrap();
        let initial = device(&db).unwrap();
        let mid = initial["mid"].as_str().unwrap();
        assert!(!registered(&initial));
        assert!(store_registration(&mut db, mid, "-").is_err());
        assert!(store_registration(&mut db, "obsolete", "assigned").is_err());
        store_registration(&mut db, mid, "assigned").unwrap();
        assert!(store_registration(&mut db, mid, "late").is_err());
        let (identity, _) = load(&mut db).unwrap();
        assert!(registered(&identity));
        assert_eq!(identity["dfid"], "assigned");
        assert_eq!(identity["mid"], mid);
    }

    #[test]
    fn restore_logout_and_cancel() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("noxus.db");
        let mut c = crate::storage::open(&path, crate::storage::DATA).unwrap();
        let auth = json!({"user_id":u64::MAX,"nickname":"测试","token":"test-only","refresh_credential":"next-only"});
        save(&mut c, &auth).unwrap();
        drop(c);
        let mut c = crate::storage::open(&path, crate::storage::DATA).unwrap();
        let (identity, profile) = load(&mut c).unwrap();
        assert_eq!(identity["token"], "test-only");
        assert_eq!(identity["t1"], "next-only");
        assert_eq!(profile["id"], u64::MAX.to_string());
        assert!(!profile.to_string().contains("only"));
        assert!(save(&mut c, &json!({"user_id":1,"token":""})).is_err());
        clear(&mut c).unwrap();
        drop(c);
        let mut c = crate::storage::open(&path, crate::storage::DATA).unwrap();
        let (device, profile) = load(&mut c).unwrap();
        assert!(profile.is_null());
        assert_eq!(device["mid"], identity["mid"]);
        assert!(device.get("token").is_none());
        let old = Session::begin();
        let new = Session::begin();
        Session::cancel(old.clone());
        assert!(attempt(&old, |a| a.authorization = Some(auth)).is_err());
        assert!(attempt(&new, |_| ()).is_ok());
        let choice = candidates(&new,&json!({"candidates":[{"user_id":u64::MAX,"username":"abc","token":"private","password":"secret"}]})).unwrap();
        assert_eq!(choice[0]["id"], u64::MAX.to_string());
        assert_eq!(choice[0]["username"], "abc");
        assert!(choice[0].get("token").is_none() && choice[0].get("password").is_none());
        stage(&new, json!({"user_id":1,"token":"test-only"})).unwrap();
        let mismatch = RUNTIME
            .block_on(Session::accept(new.clone(), "2".into()))
            .unwrap_err();
        assert!(mismatch.contains("不一致"));
        assert!(check_attempt(&new).is_ok());
        Session::cancel(new.clone());
        assert!(check_attempt(&new).is_err());
    }
}
