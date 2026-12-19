use crate::{RUNTIME, catalog};
use echo_audio as audio;
use lofty::{prelude::*, probe::Probe};
use nsh_core::prelude::*;
use std::{
    path::Path,
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicU32, Ordering},
    },
};

static CURRENT: AtomicU32 = AtomicU32::new(0);
static SEEK_REQUESTS: SeekRequests = SeekRequests(AtomicU32::new(0));
static ENDED: AtomicU32 = AtomicU32::new(0);
static FAILED: AtomicU32 = AtomicU32::new(0);
static READY: OnceLock<Result<(), String>> = OnceLock::new();
static TRANSPORT: Mutex<()> = Mutex::new(());

struct SeekRequests(AtomicU32);

impl SeekRequests {
    fn admit(&self) -> u32 {
        loop {
            let id = self.0.fetch_add(1, Ordering::AcqRel).wrapping_add(1);
            if id != 0 {
                return id;
            }
        }
    }

    fn owns(&self, id: u32) -> bool {
        id != 0 && self.0.load(Ordering::Acquire) == id
    }

    fn run(&self, id: u32, work: impl FnOnce() -> audio::Result<()>) -> audio::Result<bool> {
        if !self.owns(id) {
            return Ok(false);
        }
        let result = work();
        if !self.owns(id) {
            return Ok(false);
        }
        result.map(|()| true)
    }
}

fn initialize() -> Result<(), String> {
    audio::initialize(None).map_err(|e| e.reason)?;
    audio::register_event_handler(Box::new(|event| {
        let seq = event.track_seq.unwrap_or_default() as u32;
        if seq != 0 && seq == CURRENT.load(Ordering::Acquire) {
            match event.event.as_str() {
                "playback-end" if event.reason.as_deref() == Some("eof") => {
                    ENDED.store(seq, Ordering::Release)
                }
                "error" => FAILED.store(seq, Ordering::Release),
                _ => {}
            }
        }
    }))
    .map_err(|e| e.reason)
}

#[derive(JsObject)]
pub struct Playback {
    position: f64,
    duration: f64,
    playing: bool,
    ended: bool,
    failed: bool,
}

#[derive(JsObject)]
pub struct OutputDevice {
    name: String,
    description: String,
    is_default: bool,
}

#[derive(JsObject)]
pub struct Source {
    pub path: Option<String>,
    pub id: f64,
    pub album_id: f64,
    pub audio_id: Option<f64>,
    pub title: String,
    pub hash: String,
    pub cloud: Option<bool>,
}

#[derive(JsObject)]
pub struct LoadOptions {
    offset: f64,
    volume: f64,
    speed: f64,
    quality: String,
    gains: Vec<f64>,
}

// Keep blocking decoder/device calls off NSH's task thread. Check the
// generation after acquiring the lock so queued work cannot touch a new track.
async fn run<T: Send + 'static>(
    seq: u32,
    work: impl FnOnce() -> audio::Result<T> + Send + 'static,
) -> Result<T, String> {
    RUNTIME
        .spawn_blocking(move || {
            READY.get_or_init(initialize).clone()?;
            let _guard = TRANSPORT.lock().map_err(|_| "音频线程已退出")?;
            if seq != 0 && seq != CURRENT.load(Ordering::Acquire) {
                return Err("已切换歌曲".to_string());
            }
            work().map_err(|e| e.reason)
        })
        .await
        .map_err(|_| "播放服务不可用")?
}

/// Playback on the process-local Echo audio engine.
#[module]
pub struct Player;

#[module]
impl Player {
    /// Invalidate outstanding source requests before starting a new selection.
    pub fn select(seq: u32) {
        SEEK_REQUESTS.admit();
        CURRENT.store(seq, Ordering::Release);
        if READY.get().is_some() {
            let _ = audio::cancel_source_replacement();
        }
    }

    /// Resolve a local or online source and start it with the current DSP settings.
    pub async fn load(seq: u32, track: Source, options: LoadOptions) -> Result<(), String> {
        let url = RUNTIME
            .spawn(async move { catalog::source(&track, &options.quality).await })
            .await
            .map_err(|_| "获取音源失败")??;
        run(seq, move || {
            ENDED.store(0, Ordering::Release);
            FAILED.store(0, Ordering::Release);
            audio::load_file(url, Some(seq as f64))
                .execute()
                .map_err(|_| {
                    audio::EngineError::from_reason("无法打开音源，请检查文件、网络或播放权限")
                })?;
            if seq != CURRENT.load(Ordering::Acquire) {
                return Ok(());
            }
            audio::set_volume(options.volume)?;
            audio::set_speed(options.speed).execute()?;
            audio::set_equalizer(options.gains).execute()?;
            if options.offset > 0.0 {
                audio::seek(options.offset).execute()?;
            }
            audio::play().execute()
        })
        .await
    }
    /// Resume the selected track.
    pub async fn play(seq: u32) -> Result<(), String> {
        run(seq, || audio::play().execute()).await
    }
    /// Pause playback without unloading the decoder.
    pub async fn pause(seq: u32) -> Result<(), String> {
        run(seq, audio::pause).await
    }
    /// Release the current playback session.
    pub async fn stop(seq: u32) -> Result<(), String> {
        run(seq, || audio::stop().execute()).await
    }
    /// Claim the latest seek before starting any asynchronous transport work.
    pub fn begin_seek() -> u32 {
        SEEK_REQUESTS.admit()
    }
    /// Whether a seek may still publish its result on the current timeline.
    pub fn is_seek_current(request: u32) -> bool {
        SEEK_REQUESTS.owns(request)
    }
    /// Seek in seconds. False means a newer seek superseded this command.
    pub async fn seek(seq: u32, request: u32, seconds: f64) -> Result<bool, String> {
        run(seq, move || {
            SEEK_REQUESTS.run(request, || audio::seek(seconds).execute())
        })
        .await
    }
    /// Resume playback only for the active lyric seek request.
    pub async fn resume_seek(seq: u32, request: u32) -> Result<bool, String> {
        run(seq, move || {
            SEEK_REQUESTS.run(request, || audio::play().execute())
        })
        .await
    }
    /// Set the output volume in percent.
    pub async fn volume(percent: f64) -> Result<(), String> {
        run(0, move || audio::set_volume(percent)).await
    }
    /// Set the tempo multiplier.
    pub async fn speed(rate: f64) -> Result<(), String> {
        run(0, move || audio::set_speed(rate).execute()).await
    }
    /// Apply ten band gains in decibels.
    pub async fn equalizer(gains: Vec<f64>) -> Result<(), String> {
        run(0, move || audio::set_equalizer(gains).execute()).await
    }
    /// Switch to a named output device.
    pub async fn output(name: String, exclusive: bool) -> Result<(), String> {
        run(0, move || {
            audio::set_audio_output(name, exclusive).execute()
        })
        .await
    }
    /// Enumerate audio outputs on a worker.
    pub async fn devices() -> Result<Vec<OutputDevice>, String> {
        run(0, || {
            Ok(audio::get_audio_devices()
                .execute()?
                .into_iter()
                .map(|device| OutputDevice {
                    name: device.name,
                    description: device.description,
                    is_default: device.is_default.unwrap_or_default(),
                })
                .collect())
        })
        .await
    }
    /// Read the playback clock and consume end or failure events once.
    pub async fn state(seq: u32) -> Result<Playback, String> {
        run(seq, move || {
            let state = audio::get_state()?;
            Ok(Playback {
                position: state.time_pos,
                duration: state.duration,
                playing: state.playing,
                ended: ENDED
                    .compare_exchange(seq, 0, Ordering::AcqRel, Ordering::Acquire)
                    .is_ok(),
                failed: FAILED
                    .compare_exchange(seq, 0, Ordering::AcqRel, Ordering::Acquire)
                    .is_ok(),
            })
        })
        .await
    }
    /// Read lyrics from the current decoder without reopening the media.
    pub async fn embedded_lyrics(seq: u32) -> Result<Option<String>, String> {
        run(seq, move || {
            Ok(audio::get_embedded_metadata(seq as u64, "")?.and_then(|m| m.lyric))
        })
        .await
    }
}

#[derive(JsObject)]
pub struct LocalTrack {
    path: String,
    key: String,
    title: String,
    artist: String,
    album: String,
    duration: f64,
    cover: String,
    id: u32,
    hash: String,
    album_id: u32,
}
pub fn local_track(path: &Path) -> LocalTrack {
    let file = Probe::open(path).ok().and_then(|p| p.read().ok());
    let tag = file
        .as_ref()
        .and_then(|f| f.primary_tag().or_else(|| f.first_tag()));
    let title = tag
        .and_then(|t| t.title())
        .map(|s| s.into_owned())
        .unwrap_or_else(|| {
            path.file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned()
        });
    LocalTrack {
        path: path.to_string_lossy().into_owned(),
        key: format!("file:{}", path.display()),
        title,
        artist: tag
            .and_then(|t| t.artist())
            .unwrap_or_default()
            .into_owned(),
        album: tag.and_then(|t| t.album()).unwrap_or_default().into_owned(),
        duration: file
            .map(|f| f.properties().duration().as_secs_f64())
            .unwrap_or_default(),
        cover: String::new(),
        id: 0,
        hash: String::new(),
        album_id: 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, thread, time::Duration};

    #[test]
    fn latest_seek_claims_execution_and_completion() {
        let requests = SeekRequests(AtomicU32::new(0));
        let first = requests.admit();
        let second = requests.admit();
        assert!(
            !requests
                .run(first, || panic!("obsolete seek executed"))
                .unwrap()
        );
        assert!(requests.run(second, || Ok(())).unwrap());
        let result = requests.run(second, || {
            requests.admit();
            Err(audio::EngineError::from_reason("obsolete seek failed"))
        });
        assert!(!result.unwrap());
        assert!(!requests.owns(second));
    }

    #[test]
    #[ignore = "opens the system audio device with digital silence"]
    fn silent_transport() {
        let path = std::env::temp_dir().join(format!("{}.wav", uuid::Uuid::new_v4()));
        struct TestFile(std::path::PathBuf);
        impl Drop for TestFile {
            fn drop(&mut self) {
                let _ = fs::remove_file(&self.0);
            }
        }
        let _file = TestFile(path.clone());
        let size = 48000u32 * 2 * 3;
        let mut bytes = b"RIFF".to_vec();
        bytes.extend((size + 36).to_le_bytes());
        bytes.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
        bytes.extend(48000u32.to_le_bytes());
        bytes.extend(96000u32.to_le_bytes());
        bytes.extend(b"\x02\0\x10\0data");
        bytes.extend(size.to_le_bytes());
        bytes.resize(size as usize + 44, 0);
        fs::write(&path, bytes).unwrap();
        assert_eq!(local_track(&path).duration, 3.0);
        RUNTIME.block_on(async {
            Player::select(7);
            Player::load(
                7,
                Source {
                    path: Some(path.to_string_lossy().into_owned()),
                    id: 0.,
                    album_id: 0.,
                    audio_id: None,
                    title: "silent".into(),
                    hash: String::new(),
                    cloud: None,
                },
                LoadOptions {
                    offset: 0.,
                    volume: 0.,
                    speed: 1.,
                    quality: "standard".into(),
                    gains: vec![0.; 10],
                },
            )
            .await
            .unwrap();
            thread::sleep(Duration::from_millis(450));
            let state = audio::get_state().unwrap();
            assert!(
                state.playing && state.time_pos > 0.0 && state.duration >= 2.99,
                "{state:?}"
            );
            Player::pause(7).await.unwrap();
            assert!(audio::get_state().unwrap().paused);
            assert!(Player::seek(7, Player::begin_seek(), 1.8).await.unwrap());
            Player::speed(1.25).await.unwrap();
            Player::equalizer(vec![0.; 10]).await.unwrap();
            Player::play(7).await.unwrap();
            for _ in 0..60 {
                thread::sleep(Duration::from_millis(50));
                if ENDED.load(Ordering::Acquire) == 7 {
                    break;
                }
            }
            assert!(Player::state(7).await.unwrap().ended);
            assert!(!Player::state(7).await.unwrap().ended);
            Player::select(8);
            assert!(Player::play(7).await.is_err());
            Player::stop(8).await.unwrap();
            audio::destroy().unwrap();
        });
    }
}
