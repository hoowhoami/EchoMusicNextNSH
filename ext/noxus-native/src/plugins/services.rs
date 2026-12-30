//! Session-owned resources. Only the host has a token. No paths or shell commands
//! are accepted from extensions. A native helper is a separate trust decision.
use super::archive::Package;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap},
    io::{BufRead, BufReader, Read, Write},
    process::{Child, Command, Stdio},
    sync::{LazyLock, Mutex, mpsc},
};
const CLOSED: &str = "插件会话已结束";
static LIVE: LazyLock<Mutex<HashMap<String, Session>>> = LazyLock::new(Default::default);
struct Session {
    files: BTreeMap<String, Vec<u8>>,
    permissions: Vec<String>,
    request: Option<(String, tokio::sync::oneshot::Sender<()>)>,
    helper: Option<Helper>,
    launch_id: u64,
    digest: String,
    id: String,
}
struct Helper {
    child: Child,
    rx: mpsc::Receiver<String>,
    tx: Option<mpsc::SyncSender<String>>,
    _dir: tempfile::TempDir,
}
impl Drop for Helper {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Helper {
    fn shutdown(mut self) {
        // EOF gives a remote output time to stop playback. Never hold LIVE while waiting.
        self.tx.take();
        std::thread::spawn(move || {
            for _ in 0..40 {
                if !matches!(self.child.try_wait(), Ok(None)) {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            // Drop terminates a helper that ignored EOF and removes its temporary files.
            drop(self);
        });
    }
}
pub(super) fn register(token: &str, pkg: Package) -> Result<(), String> {
    let s = Session {
        files: pkg.files,
        permissions: pkg.manifest.requires,
        request: None,
        helper: None,
        launch_id: 0,
        digest: pkg.digest,
        id: pkg.manifest.id,
    };
    LIVE.lock()
        .map_err(|_| CLOSED)?
        .insert(token.to_string(), s);
    Ok(())
}
pub(super) fn release(token: &str) {
    let s = LIVE.lock().ok().and_then(|mut m| m.remove(token));
    if let Some(helper) = s.and_then(|session| session.helper) {
        helper.shutdown();
    }
}
fn access<T>(
    token: &str,
    permission: &str,
    f: impl FnOnce(&mut Session) -> Result<T, String>,
) -> Result<T, String> {
    let mut live = LIVE.lock().map_err(|_| CLOSED)?;
    let s = live.get_mut(token).ok_or(CLOSED)?;
    if !s.permissions.iter().any(|p| p == permission) {
        return Err("插件未授权".into());
    }
    f(s)
}
pub(super) fn image(token: &str, key: &str) -> Result<String, String> {
    let data = access(token, "assets", |s| {
        s.files
            .get(key)
            .filter(|data| key.starts_with("assets/") && data.len() <= 8 << 20)
            .cloned()
            .ok_or("无效资源".into())
    })?;
    let reader = image::ImageReader::new(std::io::Cursor::new(&data))
        .with_guessed_format()
        .map_err(|_| "图片格式错误")?;
    let format = reader.format().ok_or("图片格式错误")?;
    let (w, h) = reader.into_dimensions().map_err(|_| "图片尺寸错误")?;
    if u64::from(w) * u64::from(h) > 16_777_216 {
        return Err("图片过大".into());
    }
    Ok(format!(
        "data:{};base64,{}",
        format.to_mime_type(),
        STANDARD.encode(data)
    ))
}
pub(super) async fn launch(token: String) -> Result<(), String> {
    let (id, digest, launch_id) = access(&token, "process", |s| {
        if s.helper.is_some() {
            return Err("程序已启动".into());
        }
        s.launch_id = s.launch_id.wrapping_add(1);
        Ok((s.id.clone(), s.digest.clone(), s.launch_id))
    })?;
    use rfd::{AsyncMessageDialog, MessageButtons, MessageDialogResult, MessageLevel};
    let prompt = format!(
        "{id}\n安装包 SHA-256：{digest}\n该程序将以你的系统账号运行，可以访问文件和网络，且不受 JS 权限限制。仅在信任作者时允许。"
    );
    let result = AsyncMessageDialog::new()
        .set_title("允许运行原生辅助程序？")
        .set_level(MessageLevel::Warning)
        .set_description(prompt)
        .set_buttons(MessageButtons::YesNo)
        .show()
        .await;
    if result != MessageDialogResult::Yes {
        return Err("已取消运行辅助程序".into());
    }
    crate::storage::background(move || {
        let bytes = access(&token, "process", |s| {
            if launch_id != s.launch_id {
                return Err("已取消运行辅助程序".into());
            }
            s.files
                .get("native/helper")
                .cloned()
                .ok_or("安装包没有适用的辅助程序".into())
        })?;
        let helper = spawn(bytes).map_err(|e| format!("启动辅助程序失败 · {e}"))?;
        access(&token, "process", |s| {
            if launch_id != s.launch_id {
                return Err("已取消运行辅助程序".into());
            }
            if s.helper.is_some() {
                return Err("程序已启动".into());
            }
            s.helper = Some(helper);
            Ok(())
        })
    })
    .await
}
fn spawn(bytes: Vec<u8>) -> std::io::Result<Helper> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join(if cfg!(windows) {
        "helper.exe"
    } else {
        "helper"
    });
    std::fs::write(&path, bytes)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700))?;
    }
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .current_dir(dir.path())
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    let (tx, commands) = mpsc::sync_channel::<String>(32);
    let (events, rx) = mpsc::sync_channel(64);
    std::thread::spawn(move || {
        for line in commands {
            if writeln!(input, "{line}").is_err() {
                break;
            }
        }
    });
    std::thread::spawn(move || {
        loop {
            let mut line = String::new();
            if !matches!(
                output.by_ref().take(131073).read_line(&mut line),
                Ok(1..=131072)
            ) || events.send(line).is_err()
            {
                break;
            }
        }
    });
    Ok(Helper {
        child,
        tx: Some(tx),
        rx,
        _dir: dir,
    })
}
pub(super) fn exchange(token: &str, op: &str, data: String) -> Result<Vec<String>, String> {
    access(token, "process", |s| {
        if op == "close" {
            s.launch_id = s.launch_id.wrapping_add(1);
            if let Some(helper) = s.helper.take() {
                helper.shutdown();
            }
            return Ok(vec![]);
        }
        let h = s.helper.as_mut().ok_or("辅助程序未启动")?;
        match op {
            "send" => {
                if data.len() > 65536
                    || data.contains(['\r', '\n'])
                    || serde_json::from_str::<Value>(&data).is_err()
                {
                    return Err("消息无效".into());
                }
                h.tx.as_ref()
                    .ok_or(CLOSED)?
                    .try_send(data)
                    .map_err(|_| "消息发送失败")?;
                Ok(vec![])
            }
            "poll" => {
                let mut out = vec![];
                for _ in 0..8 {
                    match h.rx.try_recv() {
                        Ok(line) => out.push(line),
                        Err(mpsc::TryRecvError::Disconnected) if out.is_empty() => {
                            return Err("辅助程序已退出".into());
                        }
                        Err(_) => break,
                    }
                }
                Ok(out)
            }
            _ => Err("未知操作".into()),
        }
    })
}

// The desktop fetch transport rejects extension verbs such as PROPFIND.
pub(super) fn cancel(token: &str, id: &str) {
    let _ = access(token, "network", |s| {
        if s.request.as_ref().is_some_and(|(key, _)| key == id) {
            s.request.take();
        }
        Ok(())
    });
}
pub(super) async fn request(token: String, id: String, options: Value) -> Result<Value, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    access(&token, "network", |s| {
        s.request = Some((id.clone(), tx));
        Ok(())
    })?;
    let task = crate::RUNTIME.spawn(async move { http(options).await });
    let handle = task.abort_handle();
    let watchdog = crate::RUNTIME.spawn(async move {
        let _ = rx.await;
        handle.abort()
    });
    let result = task
        .await
        .map_err(|_| "请求已取消".to_string())
        .and_then(|r| r);
    watchdog.abort();
    cancel(&token, &id);
    result
}
async fn http(options: Value) -> Result<Value, String> {
    let method = options["method"].as_str().ok_or("无效方法")?;
    if !matches!(
        method,
        "GET" | "HEAD" | "POST" | "PROPFIND" | "MKCOL" | "DELETE" | "PUT"
    ) {
        return Err("不支持的请求方法".into());
    }
    let url =
        url::Url::parse(options["url"].as_str().unwrap_or_default()).map_err(|_| "无效地址")?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("无效地址".into());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|_| "网络服务不可用")?;
    let mut request = client.request(
        reqwest::Method::from_bytes(method.as_bytes()).map_err(|_| "无效方法")?,
        url,
    );
    if let Some(headers) = options["headers"].as_object() {
        for (k, v) in headers {
            if !matches!(
                k.to_ascii_lowercase().as_str(),
                "authorization"
                    | "accept"
                    | "depth"
                    | "content-type"
                    | "if-match"
                    | "if-none-match"
            ) {
                return Err("不支持的请求头".into());
            }
            request = request.header(k, v.as_str().ok_or("请求头无效")?);
        }
    }
    if let Some(body) = options["body"].as_str() {
        request = request.body(body.to_string())
    }
    let mut response = request.send().await.map_err(|e| {
        if e.is_timeout() {
            "请求超时"
        } else {
            "请求失败，请检查地址和网络"
        }
    })?;
    let status = response.status().as_u16();
    let mut bytes = vec![];
    while let Some(chunk) = response.chunk().await.map_err(|_| "读取响应失败")? {
        if bytes.len() + chunk.len()
            > if options["archive"] == "download" {
                128 << 20
            } else {
                192 * 1024
            }
        {
            return Err("响应过大".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(
        serde_json::json!({"status":status,"data":String::from_utf8(bytes).map_err(|_|"服务未返回 UTF-8 数据")?}),
    )
}
