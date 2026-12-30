//! Short-lived loopback callback for the interactive Tencent widget.
use super::{QUEUE, RUNTIME, cancel, changed, failed, submit};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde_json::{Value, json};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    time::{Duration, timeout},
};
use uuid::Uuid;

enum Reply {
    Page,
    Ready,
    Proof(String),
    Cancel,
    Sdk(i64),
}

struct Page {
    host: String,
    nonce: String,
    app: String,
}
impl Page {
    fn parse(&self, bytes: &[u8]) -> Result<Option<Reply>, u16> {
        if bytes.len() > 32768 {
            return Err(413);
        }
        let mut headers = [httparse::EMPTY_HEADER; 32];
        let mut req = httparse::Request::new(&mut headers);
        let len = match req.parse(bytes).map_err(|_| 400u16)? {
            httparse::Status::Complete(n) if n <= 8192 => n,
            httparse::Status::Partial if bytes.len() <= 8192 => return Ok(None),
            _ => return Err(413),
        };
        let mut fields = std::collections::HashMap::new();
        for h in req.headers.iter() {
            if fields
                .insert(h.name.to_ascii_lowercase(), h.value)
                .is_some()
            {
                return Err(400);
            }
        }
        let field = |name: &str| {
            fields
                .get(name)
                .and_then(|v| std::str::from_utf8(v).ok())
                .unwrap_or("")
        };
        if req.version != Some(1)
            || field("host") != self.host
            || fields.contains_key("transfer-encoding")
        {
            return Err(403);
        }
        if req.method == Some("GET") && req.path == Some("/verification") {
            return Ok(Some(Reply::Page));
        }
        if req.method != Some("POST") || req.path != Some("/result") {
            return Err(404);
        }
        if field("origin") != format!("http://{}", self.host)
            || field("x-echo-verification") != self.nonce
            || field("content-type").split(';').next() != Some("application/json")
        {
            return Err(403);
        }
        let size = field("content-length")
            .parse::<usize>()
            .ok()
            .filter(|n| *n > 0 && *n <= 32768 - len)
            .ok_or(400u16)?;
        if bytes.len() < len + size {
            return Ok(None);
        }
        if bytes.len() != len + size {
            return Err(400);
        }
        let v: Value = serde_json::from_slice(&bytes[len..]).map_err(|_| 400u16)?;
        if v["event"] == "ready" {
            return Ok(Some(Reply::Ready));
        }
        if v["ret"] == 2 {
            return Ok(Some(Reply::Cancel));
        }
        let ticket = v["ticket"].as_str().unwrap_or("");
        let randstr = v["randstr"].as_str().unwrap_or("");
        let code = v.get("errorCode").and_then(Value::as_i64).unwrap_or(0);
        if code != 0 || ticket.starts_with("trerror_") {
            return Ok(Some(Reply::Sdk(code)));
        }
        if v["ret"] != 0
            || ticket.is_empty()
            || ticket.len() > 16384
            || randstr.is_empty()
            || randstr.len() > 1024
        {
            return Err(400);
        }
        Ok(Some(Reply::Proof(format!(
            "KGCodeTX|{}",
            json!({"ticket":ticket,"randstr":randstr,"txappid":self.app})
        ))))
    }
    async fn serve(&self, mut peer: TcpStream) -> Option<Reply> {
        let mut bytes = Vec::new();
        let mut buf = [0; 4096];
        let (status, body, reply) = loop {
            let n = peer.read(&mut buf).await.ok()?;
            if n == 0 {
                return None;
            }
            bytes.extend_from_slice(&buf[..n]);
            match self.parse(&bytes) {
                Ok(None) => continue,
                Err(code) => break (code, "{}".into(), None),
                Ok(Some(Reply::Page)) => {
                    break (
                        200,
                        include_str!("browser.html").replace("ECHO_CAPTCHA_APP_ID", &self.app),
                        None,
                    );
                }
                Ok(Some(Reply::Ready)) => {
                    break (
                        200,
                        json!({"accepted":true}).to_string(),
                        Some(Reply::Ready),
                    );
                }
                Ok(Some(Reply::Cancel)) => {
                    break (
                        200,
                        json!({"cancelled":true}).to_string(),
                        Some(Reply::Cancel),
                    );
                }
                Ok(Some(v @ Reply::Sdk(_))) => {
                    break (
                        200,
                        json!({"accepted":false,"sdkError":true}).to_string(),
                        Some(v),
                    );
                }
                Ok(Some(v @ Reply::Proof(_))) => {
                    break (202, json!({"accepted":true}).to_string(), Some(v));
                }
            }
        };
        let mime = if body.starts_with('<') {
            "text/html; charset=utf-8"
        } else {
            "application/json"
        };
        let response = format!(
            "HTTP/1.1 {status} Response\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        peer.write_all(response.as_bytes()).await.ok()?;
        reply
    }
    async fn listen(&self, listener: TcpListener, id: &str, generation: u32) -> Reply {
        while let Ok((peer, _)) = listener.accept().await {
            if let Ok(Some(result)) = timeout(Duration::from_secs(5), self.serve(peer)).await {
                // The widget can retry in the same tab after an SDK failure.
                let error = match result {
                    Reply::Sdk(code) => format!("浏览器验证码加载失败（{code}），请重试"),
                    Reply::Ready => String::new(),
                    _ => return result,
                };
                let mut q = QUEUE.lock().unwrap();
                let Ok(g) = q.active(id) else {
                    return Reply::Cancel;
                };
                if g.generation != generation {
                    return Reply::Cancel;
                }
                g.state = if error.is_empty() { "ready" } else { "error" };
                g.error = error;
                changed();
            }
        }
        Reply::Sdk(-1)
    }
}
pub(super) async fn start(id: String) -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|_| "无法启动本机验证服务")?;
    let host = listener
        .local_addr()
        .map_err(|_| "无法启动本机验证服务")?
        .to_string();
    let mut q = QUEUE.lock().unwrap();
    let g = q.active(&id)?;
    if g.info["provider"] != "tencent"
        || g.info["verification_type"] != 23
        || !matches!(g.state, "ready" | "error")
    {
        return Err("无法启动图形验证".into());
    }
    let nonce =
        URL_SAFE_NO_PAD.encode([Uuid::new_v4().into_bytes(), Uuid::new_v4().into_bytes()].concat());
    let url = format!("http://{host}/verification#{nonce}");
    let page = Page {
        host,
        nonce,
        app: g.info["app_id"].as_str().unwrap().into(),
    };
    g.stop_browser();
    g.error.clear();
    g.state = "ready";
    let generation = g.generation;
    g.browser = Some(
        RUNTIME
            .spawn(async move {
                let response = timeout(
                    Duration::from_secs(180),
                    page.listen(listener, &id, generation),
                )
                .await;
                {
                    let mut q = QUEUE.lock().unwrap();
                    let Ok(g) = q.active(&id) else { return };
                    if generation != g.generation {
                        return;
                    }
                    g.browser = None;
                    g.state = "received";
                }
                match response {
                    Ok(Reply::Proof(proof)) => {
                        let _ = submit(id, 23, proof).await;
                    }
                    Ok(Reply::Cancel) => cancel(&id),
                    Ok(Reply::Sdk(code)) => {
                        failed(&id, format!("浏览器验证码加载失败（{code}），请重试"))
                    }
                    _ => failed(&id, "浏览器验证已超时，请重新开始".into()),
                }
            })
            .abort_handle(),
    );
    changed();
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn page() -> Page {
        Page {
            host: "127.0.0.1:1234".into(),
            nonce: "test-window".into(),
            app: "123".into(),
        }
    }
    fn post(data: &str) -> String {
        format!(
            "POST /result HTTP/1.1\r\nHost: 127.0.0.1:1234\r\nOrigin: http://127.0.0.1:1234\r\nContent-Type: application/json\r\nX-Echo-Verification: test-window\r\nContent-Length: {}\r\n\r\n{data}",
            data.len()
        )
    }
    #[test]
    fn browser_callback_is_scoped_and_framed() {
        let p = page();
        let request = post(r#"{"event":"ready"}"#);
        assert!(matches!(
            p.parse(request.as_bytes()),
            Ok(Some(Reply::Ready))
        ));
        assert!(matches!(
            p.parse(&request.as_bytes()[..request.len() - 1]),
            Ok(None)
        ));
        for invalid in [
            request.replace("test-window", "previous-window"),
            request.replace(
                "Origin: http://127.0.0.1:1234",
                "Origin: https://example.invalid",
            ),
            request.replace("Host: 127.0.0.1:1234", "Host: example.invalid"),
            request.replace("Content-Length:", "Content-Length: 1\r\nContent-Length:"),
            request + "extra",
        ] {
            assert!(p.parse(invalid.as_bytes()).is_err())
        }
    }
    #[test]
    fn browser_rejects_empty_and_fallback_results() {
        let p = page();
        assert!(matches!(
            p.parse(post(r#"{"ret":2}"#).as_bytes()),
            Ok(Some(Reply::Cancel))
        ));
        assert!(matches!(
            p.parse(post(r#"{"ret":0,"ticket":"trerror_unavailable"}"#).as_bytes()),
            Ok(Some(Reply::Sdk(_)))
        ));
        assert!(p.parse(post(r#"{"ret":0}"#).as_bytes()).is_err());
        assert!(matches!(
            p.parse(post(r#"{"ret":0,"ticket":"fixture","randstr":"fixture"}"#).as_bytes()),
            Ok(Some(Reply::Proof(_)))
        ));
    }
}
