//! One ephemeral route for one selected private IPv4 receiver and track.
//! Never pass local paths or upstream credentials through the guest VM.
use crate::RUNTIME;
use std::{
    net::{Ipv4Addr, UdpSocket},
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    task::JoinHandle,
};
static ROUTE: Mutex<Option<JoinHandle<()>>> = Mutex::new(None);
pub(crate) fn clear() {
    if let Ok(mut route) = ROUTE.lock() {
        if let Some(task) = route.take() {
            task.abort()
        }
    }
}
pub(crate) async fn start(addr: String, src: String, fraction: f64) -> Result<String, String> {
    let ip = addr
        .parse::<Ipv4Addr>()
        .ok()
        .filter(|x| x.is_private())
        .ok_or("请选择局域网音箱")?;
    let socket = UdpSocket::bind("0.0.0.0:0").map_err(|_| "本机网络不可用")?;
    socket.connect((ip, 80)).map_err(|_| "无法访问设备")?;
    let local = socket.local_addr().map_err(|_| "无法确定中转地址")?.ip();
    let listener = TcpListener::bind((local, 0))
        .await
        .map_err(|_| "中转服务无法启动")?;
    let key = format!("/{}", uuid::Uuid::new_v4());
    let url = format!(
        "http://{}{key}",
        listener.local_addr().map_err(|_| "中转地址不可用")?
    );
    let source = Arc::new(Route {
        src,
        key,
        fraction: fraction.clamp(0., 0.999),
        client: reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(12))
            .build()
            .map_err(|_| "网络不可用")?,
    });
    let task = RUNTIME.spawn(async move {
        let mut workers = tokio::task::JoinSet::new();
        while let Ok((stream, peer)) = listener.accept().await {
            while workers.try_join_next().is_some() {}
            if peer.ip() != ip || workers.len() >= 6 {
                continue;
            }
            let source = source.clone();
            workers.spawn(async move {
                let _ = serve(stream, &source).await;
            });
        }
    });
    if let Some(old) = ROUTE.lock().map_err(|_| "中转不可用")?.replace(task) {
        old.abort()
    }
    Ok(url)
}
struct Route {
    src: String,
    key: String,
    fraction: f64,
    client: reqwest::Client,
}
type ResultIo = Result<(), Box<dyn std::error::Error + Send + Sync>>;
async fn serve(mut stream: TcpStream, route: &Route) -> ResultIo {
    let mut buffer = [0u8; 8192];
    let mut n = 0;
    loop {
        let size =
            tokio::time::timeout(Duration::from_secs(8), stream.read(&mut buffer[n..])).await??;
        if size == 0 {
            return Ok(());
        }
        n += size;
        if buffer[..n].windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let mut headers = [httparse::EMPTY_HEADER; 32];
    let mut req = httparse::Request::new(&mut headers);
    if !req.parse(&buffer[..n])?.is_complete()
        || req.path != Some(&route.key)
        || !matches!(req.method, Some("GET" | "HEAD"))
    {
        return Ok(());
    }
    let range = req
        .headers
        .iter()
        .find(|h| h.name.eq_ignore_ascii_case("range"))
        .and_then(|h| std::str::from_utf8(h.value).ok())
        .and_then(|x| x.strip_prefix("bytes="))
        .and_then(|s| s.split_once('-'));
    let remote = route.src.starts_with("https://") || route.src.starts_with("http://");
    let (size, kind) = if remote {
        let r = route
            .client
            .get(&route.src)
            .header("range", "bytes=0-0")
            .send()
            .await?
            .error_for_status()?;
        let len = r
            .headers()
            .get("content-range")
            .and_then(|x| x.to_str().ok()?.split('/').next_back()?.parse().ok())
            .or(r.content_length())
            .ok_or("unknown size")?;
        (
            len,
            r.headers()
                .get("content-type")
                .and_then(|x| x.to_str().ok())
                .unwrap_or("audio/mpeg")
                .to_string(),
        )
    } else {
        (
            tokio::fs::metadata(&route.src).await?.len(),
            if route.src.to_lowercase().ends_with(".flac") {
                "audio/flac"
            } else {
                "audio/mpeg"
            }
            .into(),
        )
    };
    let offset = (size as f64 * route.fraction) as u64;
    let total = size.saturating_sub(offset);
    let start = range.and_then(|(s, _)| s.parse::<u64>().ok()).unwrap_or(0);
    if start >= total {
        stream
            .write_all(b"HTTP/1.1 416 Range Not Satisfiable\r\nConnection: close\r\n\r\n")
            .await?;
        return Ok(());
    }
    let end = range
        .and_then(|(_, s)| s.parse::<u64>().ok())
        .unwrap_or(total - 1)
        .min(total - 1)
        .max(start);
    let mut len = end - start + 1;
    let status = if range.is_some() {
        format!("206 Partial Content\r\nContent-Range: bytes {start}-{end}/{total}")
    } else {
        "200 OK".into()
    };
    stream.write_all(format!("HTTP/1.1 {status}\r\nAccept-Ranges: bytes\r\nContent-Type: {kind}\r\nContent-Length: {len}\r\nConnection: close\r\n\r\n").as_bytes()).await?;
    if req.method == Some("HEAD") {
        return Ok(());
    }
    let first = start + offset;
    if remote {
        let mut r = route
            .client
            .get(&route.src)
            .header("range", format!("bytes={first}-{}", end + offset))
            .send()
            .await?
            .error_for_status()?;
        let mut skip = if r.status() == 206 { 0 } else { first };
        while let Some(chunk) = r.chunk().await? {
            let pos = skip.min(chunk.len() as u64);
            skip -= pos;
            let count = len.min(chunk.len() as u64 - pos);
            stream
                .write_all(&chunk[pos as usize..(pos + count) as usize])
                .await?;
            len -= count;
            if len == 0 {
                break;
            }
        }
    } else {
        let mut file = tokio::fs::File::open(&route.src).await?;
        file.seek(std::io::SeekFrom::Start(first)).await?;
        tokio::io::copy(&mut file.take(len), &mut stream).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_ranges_and_route_revocation() {
        crate::RUNTIME.block_on(async {
            let file = tempfile::NamedTempFile::new().unwrap();
            std::fs::write(file.path(), b"0123456789").unwrap();
            let route = Arc::new(Route {
                src: file.path().to_string_lossy().into_owned(),
                key: "/stream".into(),
                fraction: 0.2,
                client: reqwest::Client::new(),
            });
            for (path, range, status, body) in [
                ("/stream", "bytes=1-3", "206 Partial Content", "345"),
                ("/stream", "bytes=6-", "206 Partial Content", "89"),
                ("/stream", "bytes=20-", "416 Range Not Satisfiable", ""),
                ("/other", "bytes=1-3", "", ""),
            ] {
                let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
                let addr = listener.local_addr().unwrap();
                let route = route.clone();
                let task = RUNTIME.spawn(async move {
                    let (socket, _) = listener.accept().await.unwrap();
                    serve(socket, &route).await.unwrap()
                });
                let mut stream = TcpStream::connect(addr).await.unwrap();
                stream
                    .write_all(format!("GET {path} HTTP/1.1\r\nRange: {range}\r\n\r\n").as_bytes())
                    .await
                    .unwrap();
                let mut data = String::new();
                stream.read_to_string(&mut data).await.unwrap();
                task.await.unwrap();
                if status.is_empty() {
                    assert!(data.is_empty())
                } else {
                    assert!(data.starts_with(&format!("HTTP/1.1 {status}")));
                    assert_eq!(data.split_once("\r\n\r\n").unwrap().1, body);
                }
            }
            assert!(
                start("127.0.0.1".into(), route.src.clone(), 0.)
                    .await
                    .is_err()
            );
            assert!(
                start("203.0.113.12".into(), route.src.clone(), 0.)
                    .await
                    .is_err()
            );
        });
    }
}
