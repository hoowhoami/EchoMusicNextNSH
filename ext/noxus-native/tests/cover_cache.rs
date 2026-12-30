//! Exercise the same NSH loader used by Image, without a server or GUI.
//! This integration test has its own process and isolated disk cache.
use nsh_core::{
    ByteSize,
    image::{
        CacheHeaders, DiskCache, Fetched, ImageData,
        loader::{Context, Get, Location, Priority, Ticket, Transport, loader},
    },
};
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc,
    },
    time::{Duration, Instant},
};

const WAIT: Duration = Duration::from_secs(5);
struct Origin {
    calls: AtomicUsize,
    release: AtomicBool,
    started: mpsc::Sender<String>,
    cancelled: mpsc::Sender<()>,
}
impl Transport for Origin {
    fn get(&self, req: Get<'_>) -> Result<Fetched, String> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.started.send(req.url.to_owned()).unwrap();
        let start = Instant::now();
        while !self.release.load(Ordering::SeqCst) {
            if req.cancelled.load(Ordering::SeqCst) {
                self.cancelled.send(()).unwrap();
                return Err("retired".into());
            }
            if start.elapsed() > WAIT {
                return Err("test timeout".into());
            }
            std::thread::sleep(Duration::from_millis(1));
        }
        let mut headers = CacheHeaders::default();
        headers.cache_control = Some("public, max-age=3600".into());
        Ok(Fetched::new(200, headers, req.url.as_bytes().to_vec()))
    }
}

fn request(ctx: &Context, url: &str) -> (Ticket, mpsc::Receiver<Result<ImageData, String>>) {
    let (tx, rx) = mpsc::channel();
    let ticket = loader().read(
        Location::Url(url.into()),
        ctx,
        Priority::Visible,
        None,
        Box::new(move |v| {
            let _ = tx.send(v);
        }),
    );
    (ticket, rx)
}

#[test]
fn shared_cover_cancels_only_on_last_release_and_reuses_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let (sent, started) = mpsc::channel();
    let (stopped, cancelled) = mpsc::channel();
    let origin = Arc::new(Origin {
        calls: 0.into(),
        release: false.into(),
        started: sent,
        cancelled: stopped,
    });
    let ctx = Context {
        transport: Some(origin.clone()),
        disk: DiskCache::open(dir.path(), ByteSize::mib(1)),
        ..Default::default()
    };
    let url = "https://example.invalid/stdmusic/100/a.jpg";
    let (old, _) = request(&ctx, url);
    assert_eq!(started.recv_timeout(WAIT).unwrap(), url);
    let (_other, rx) = request(&ctx, url);
    drop(old);
    origin.release.store(true, Ordering::SeqCst);
    assert_eq!(&*rx.recv_timeout(WAIT).unwrap().unwrap(), url.as_bytes());
    for cold in [false, true] {
        if cold {
            loader().clear();
        }
        // First forbid disk reads to prove the in-memory hit. Then clear
        // the loader's memory to force the same key through the disk cache.
        let mut lookup = ctx.clone();
        if !cold {
            lookup.disk = None;
        }
        let (_ticket, result) = request(&lookup, url);
        assert_eq!(
            &*result.recv_timeout(WAIT).unwrap().unwrap(),
            url.as_bytes()
        );
    }
    assert_eq!(origin.calls.load(Ordering::SeqCst), 1);
    origin.release.store(false, Ordering::SeqCst);
    let other = "https://example.invalid/stdmusic/400/a.jpg";
    let (last, _) = request(&ctx, other);
    assert_eq!(started.recv_timeout(WAIT).unwrap(), other);
    drop(last);
    cancelled.recv_timeout(WAIT).unwrap();
}
