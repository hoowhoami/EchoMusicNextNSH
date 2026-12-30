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

#[derive(Default, Clone, Copy)]
struct Normalization {
    target: Option<f64>,
    source: Option<(f64, f64)>,
}
impl Normalization {
    fn gain(self) -> f64 {
        match (self.target, self.source) {
            (Some(target), Some((lufs, peak))) => (target - lufs)
                .min(-0.5 - peak)
                .clamp(-40., 20. * 3f64.log10()),
            _ => 0.,
        }
    }
    fn metadata(data: &serde_json::Value) -> Option<(f64, f64)> {
        let loudness = data["loudness"].as_f64()?;
        let peak = data["peak"].as_f64()?;
        let gain = data["gain"].as_f64()?;
        (loudness > -70.
            && loudness < 0.
            && (-120. ..=24.).contains(&peak)
            && (-24. ..=24.).contains(&gain))
        .then_some((loudness, peak))
    }
}
static NORMALIZATION: Mutex<Normalization> = Mutex::new(Normalization {
    target: None,
    source: None,
});
#[test]
fn normalization_preserves_headroom_and_ignores_incomplete_tracks() {
    let mut n = Normalization {
        target: Some(-14.),
        source: Normalization::metadata(&serde_json::json!({"loudness":-20,"peak":-1,"gain":4})),
    };
    assert_eq!(n.gain(), 0.5);
    n.source = Normalization::metadata(&serde_json::json!({"loudness":-20,"peak":-1}));
    assert_eq!(n.gain(), 0.);
    n.source = Some((-9., -1.));
    assert_eq!(n.gain(), -5.);
    n.target = None;
    assert_eq!(n.gain(), 0.);
}
static CURRENT: AtomicU32 = AtomicU32::new(0);
static ENDED: AtomicU32 = AtomicU32::new(0);
static SEEKABLE: AtomicU32 = AtomicU32::new(0);
static SWITCHED: AtomicU32 = AtomicU32::new(0);
static UPCOMING: Mutex<Option<(u32, Option<(f64, f64)>)>> = Mutex::new(None);
static STALLED: AtomicU32 = AtomicU32::new(0);
static FAILED: AtomicU32 = AtomicU32::new(0);
static READY: OnceLock<()> = OnceLock::new();
static TRANSPORT: Mutex<()> = Mutex::new(());

fn initialize() -> Result<(), String> {
    audio::initialize(None).map_err(|e| e.reason)?;
    audio::register_event_handler(Box::new(|event| {
        let seq = event.track_seq.unwrap_or_default() as u32;
        let current = CURRENT.load(Ordering::Acquire);
        if event.event == "file-loaded" && seq != 0 && seq == current.wrapping_add(1) {
            let upcoming = UPCOMING.lock().unwrap();
            if upcoming.as_ref().is_some_and(|(from, _)| *from == current) {
                SWITCHED.store(seq, Ordering::Release);
            }
        }
        if seq != 0 && (seq == current || seq == SWITCHED.load(Ordering::Acquire)) {
            if let Some(media) = event.capabilities {
                SEEKABLE.store(if media.seekable { seq } else { 0 }, Ordering::Release);
            }
            match event.event.as_str() {
                "playback-end" if event.reason.as_deref() == Some("eof") => {
                    ENDED.store(seq, Ordering::Release)
                }
                "stalled" => STALLED.store(seq, Ordering::Release),
                "error" => FAILED.store(seq, Ordering::Release),
                _ => {}
            }
        }
    }))
    .map_err(|e| e.reason)
}

#[derive(JsObject)]
pub struct Embedded {
    lyric: Option<String>,
    cover: Option<String>,
}

#[derive(JsObject)]
pub struct Playback {
    position: f64,
    duration: f64,
    playing: bool,
    seekable: bool,
    ended: bool,
    failed: bool,
    stalled: bool,
    switched: bool,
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
    mv: Option<String>,
    resolution: Option<u32>,
    fade_ms: Option<f64>,
    offset: f64,
    volume: f64,
    output_gain_db: f64,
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
            let _guard = TRANSPORT.lock().map_err(|_| "音频线程已退出")?;
            // Only successful initialization is sticky. Serialize retries with playback.
            if READY.get().is_none() {
                initialize()?;
                let _ = READY.set(());
            }
            if seq != 0 && seq != CURRENT.load(Ordering::Acquire) {
                return Err("已切换歌曲".to_string());
            }
            work().map_err(|e| e.reason)
        })
        .await
        .map_err(|_| "播放服务不可用")?
}

fn apply_gain(db: f64) -> audio::Result<()> {
    if !audio::set_output_gain_db(db) {
        return Err(audio::EngineError::from_reason(
            "输出增益须在 0 至 6 dB 之间",
        ));
    }
    Ok(())
}

/// Playback on the process-local Echo audio engine.
#[module]
pub struct Player;

#[module]
impl Player {
    /// Derive the lyric palette and safe trim margins from a prefetched cover.
    pub async fn artwork_style(url: String) -> Option<crate::artwork::ArtworkStyle> {
        RUNTIME
            .spawn_blocking(move || crate::artwork::inspect(&url))
            .await
            .ok()
            .flatten()
    }
    /// Check pointer containment without intercepting clicks in a locked overlay.
    pub fn hovering_lyrics(x: f64, y: f64, width: f64, height: f64) -> bool {
        #[cfg(target_os = "macos")]
        unsafe {
            unsafe extern "C" {
                fn noxus_hovering_lyrics(x: f64, y: f64, width: f64, height: f64) -> bool;
            }
            // SAFETY: the bridge only takes scalar coordinates by value.
            noxus_hovering_lyrics(x, y, width, height)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (x, y, width, height);
            true
        }
    }
    /// Grapheme and sideways script runs for top-to-bottom lyrics.
    pub fn vertical_units(text: String) -> String {
        serde_json::to_string(&crate::lyric_render::vertical_units(&text)).unwrap()
    }
    /// Paragraph direction and logical UTF-16 clusters with visual edges in points.
    pub fn lyric_shape(
        text: String,
        paragraph: String,
        family: String,
        size: f64,
        weight: u32,
    ) -> String {
        let rtl =
            unicode_bidi::get_base_direction(paragraph.as_str()) == unicode_bidi::Direction::Rtl;
        let clusters = crate::lyric_render::shape(&text, &paragraph, &family, size, weight);
        format!("[{rtl},{clusters}]")
    }
    /// Prevent idle system sleep only during active playback on macOS.
    pub fn playback_activity(playing: bool) {
        #[cfg(target_os = "macos")]
        unsafe {
            unsafe extern "C" {
                fn noxus_playback_activity(playing: bool);
            }
            noxus_playback_activity(playing);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = playing;
    }

    /// Identify hidden lyric rows without altering their original timing.
    pub async fn filter_lyrics(pattern: String, lines: Vec<String>) -> Result<Vec<u32>, String> {
        RUNTIME
            .spawn_blocking(move || crate::lyrics::filtered(&pattern, &lines))
            .await
            .map_err(|_| "无法过滤歌词")?
    }

    /// Attach or release the fitted KTV clip's shared-decoder backdrop.
    pub fn video_backdrop(token: u32, source: String) {
        #[cfg(target_os = "macos")]
        if let Ok(url) = std::ffi::CString::new(source) {
            unsafe extern "C" {
                fn noxus_ktv_backdrop(token: u32, source: *const std::ffi::c_char);
            }
            // SAFETY: the bridge copies the string before returning.
            unsafe { noxus_ktv_backdrop(token, url.as_ptr()) };
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (token, source);
    }

    /// Apply network defaults to future requests without interrupting playback.
    pub async fn network(
        api: f64,
        stream: f64,
        agent: String,
        port: u32,
        route: Option<serde_json::Value>,
    ) -> Result<(), String> {
        if !(0.0..=300.0).contains(&api) || !(1.0..=300.0).contains(&stream) {
            return Err("网络超时超出范围".into());
        }
        let port = u16::try_from(port).map_err(|_| "代理端口超出范围")?;
        let agent = audio::normalize_http_user_agent(&agent)?;
        let client = catalog::client().map_err(catalog::error_text)?;
        let options = serde_json::from_value(route.unwrap_or_else(|| serde_json::json!({})))
            .map_err(|_| "网络配置无效")?;
        let policy = crate::transport::build(options, port)?;
        run(0, move || {
            if !client.apply_route(|builder| policy(builder)) {
                return Err(audio::EngineError::from_reason("无法设置网络代理"));
            }
            audio::set_http_policy(Some(policy));
            audio::set_http_user_agent(agent)?;
            audio::set_network_timeout(stream)?;
            client.set_timeout_seconds(api);
            Ok(())
        })
        .await
    }

    /// Apply native cache limits and playback policies to subsequent loads.
    pub async fn reader_options(data: serde_json::Value) -> Result<(), String> {
        let options = serde_json::from_value(data).map_err(|_| "播放引擎参数无效")?;
        run(0, move || audio::set_reader_options(options)).await
    }

    /// Update engine recovery and device disconnect behaviour for the active session.
    pub async fn recovery(stall: f64, pause: bool) -> Result<(), String> {
        run(0, move || {
            audio::set_stall_timeout(stall)?;
            audio::set_pause_on_device_disconnect(pause)
        })
        .await
    }

    /// Ramp the current session only. Native generations cancel superseded fades.
    pub async fn fade(seq: u32, resume: bool, volume: f64, ms: f64) -> Result<(), String> {
        run(seq, move || {
            if resume {
                audio::play_with_fade(volume, ms).execute()
            } else {
                audio::pause_faded(ms, u64::from(seq)).execute()
            }
        })
        .await
    }

    /// Configure shared FFT capture. Use narrow bass analysis when only the mesh is visible.
    pub async fn bass_capture(
        enabled: bool,
        wide: Option<bool>,
        options: Option<serde_json::Value>,
    ) -> Result<(), String> {
        run(0, move || {
            let wide = wide.unwrap_or(false);
            let opt = options.unwrap_or_default();
            let num = |key: &str, default: u32| opt[key].as_u64().map_or(default, |x| x as u32);
            audio::configure_spectrum(Some(audio::events::SpectrumOptions {
                enabled: Some(enabled),
                fft_size: wide.then(|| num("fftSize", 1024)),
                scale: wide.then(|| opt["scale"].as_str().unwrap_or("log").into()),
                bands: Some(if wide { num("binCount", 64) } else { 16 }),
                fps: Some(num("fps", 30)),
                min_frequency: Some(if wide { 20. } else { 80. }),
                max_frequency: Some(if wide { 20000. } else { 180. }),
                smoothing: Some(num("smoothing", 0) as f64 / 100.),
                include_waveform: Some(wide && opt["waveform"].as_bool().unwrap_or(false)),
            }))?;
            Ok(())
        })
        .await
    }

    /// Read magnitude, waveform and timing from the same shared PCM analysis.
    pub async fn spectrum_frame() -> Result<serde_json::Value, String> {
        run(0, ||{
            let Some(f)=audio::get_spectrum_snapshot().execute()? else{return Ok(serde_json::Value::Null)};
            Ok(serde_json::json!({"bins":f.bins,"waveform":f.waveform,"timestamp":f.timestamp,"peak":f.peak,"rms":f.rms,"sampleRate":f.sample_rate,"fftSize":f.fft_size}))
        }).await
    }

    /// Shared full spectrum snapshot. No queue accumulates behind slow UI consumers.
    pub async fn spectrum_bins() -> Result<Vec<f64>, String> {
        run(0, || {
            Ok(audio::get_spectrum_snapshot()
                .execute()?
                .map(|f| f.bins)
                .unwrap_or_default())
        })
        .await
    }

    /// Return the low-frequency envelope only, without copying FFT data to JS.
    pub async fn bass_energy() -> Result<f64, String> {
        run(0, || {
            let Some(frame) = audio::get_spectrum_snapshot().execute()? else {
                return Ok(0.);
            };
            let peak = frame.bins.iter().copied().fold(0.0f64, f64::max);
            let rms = (frame.bins.iter().map(|x| x * x).sum::<f64>()
                / frame.bins.len().max(1) as f64)
                .sqrt();
            Ok(((0.7 * rms + 0.3 * peak - 0.16) * 2.2).clamp(0., 1.))
        })
        .await
    }

    /// Apply peak-limited loudness compensation to current and future sources.
    pub async fn normalization(enabled: bool, reference: f64) -> Result<(), String> {
        if !(-20. ..=-8.).contains(&reference) {
            return Err("参考响度超出范围".into());
        }
        run(0, move || {
            let mut config = NORMALIZATION.lock().unwrap();
            let next = Normalization {
                target: enabled.then_some(reference),
                ..*config
            };
            audio::set_normalization_gain(next.gain()).execute()?;
            *config = next;
            Ok(())
        })
        .await
    }
    /// Start the engine without loading a track or changing playback.
    pub async fn prepare() -> Result<(), String> {
        run(0, || Ok(())).await
    }

    /// Invalidate outstanding source requests before starting a new selection.
    pub fn select(seq: u32) {
        CURRENT.store(seq, Ordering::Release);
        SWITCHED.store(0, Ordering::Release);
        *UPCOMING.lock().unwrap() = None;
        if READY.get().is_some() {
            let _ = audio::cancel_source_replacement();
        }
    }

    /// Return the engine's required prefetch lead time for the selected strategy.
    pub async fn transitions(mode: String, seconds: f64, tempo: bool) -> Result<f64, String> {
        run(0, move || {
            audio::set_transition_settings(Some(audio::TransitionSettingsOptions {
                mode: Some(mode),
                fade_secs: Some(seconds),
                match_tempo: Some(tempo),
            }))
            .map(|v| v.prefetch_lead_secs)
        })
        .await
    }

    /// Invalidate a pending decode when queue order, quality or loop state changes.
    pub async fn cancel_next(seq: u32) -> Result<(), String> {
        run(seq, move || {
            audio::clear_prepared_next_source()?;
            Ok(())
        })
        .await
    }

    /// Source resolution and decoding must not hold the main transport lock.
    pub async fn prepare_next(seq: u32, track: Source, quality: String) -> Result<bool, String> {
        let request = run(seq, audio::begin_next_source_preparation).await?;
        if request <= 0. {
            return Ok(false);
        }
        let (url, meta) = RUNTIME
            .spawn(async move { catalog::resolve_source(&track, &quality, None, 1080).await })
            .await
            .map_err(|_| "预取音源失败")??;
        if CURRENT.load(Ordering::Acquire) != seq {
            return Ok(false);
        }
        let source = Normalization::metadata(&meta);
        let gain = Normalization {
            source,
            ..*NORMALIZATION.lock().unwrap()
        }
        .gain();
        *UPCOMING.lock().unwrap() = Some((seq, source));
        RUNTIME
            .spawn_blocking(move || {
                audio::prepare_next_source(url, None, Some((seq + 1) as f64), request, Some(gain))
                    .execute()
                    .map_err(|err| err.reason)
            })
            .await
            .map_err(|_| "歌曲过渡准备失败")?
    }

    /// Acknowledge a decoder handoff without reopening or seeking the new file.
    pub fn accept_next(seq: u32) -> bool {
        let next = seq.wrapping_add(1);
        if SWITCHED
            .compare_exchange(next, 0, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return false;
        }
        if CURRENT
            .compare_exchange(seq, next, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return false;
        }
        if let Some((_, metadata)) = UPCOMING.lock().unwrap().take() {
            NORMALIZATION.lock().unwrap().source = metadata;
        }
        true
    }
    /// Resolve an authorized playback URL or create a private receiver route.
    pub async fn remote_source(
        track: Source,
        quality: String,
        address: String,
        fraction: f64,
    ) -> Result<String, String> {
        RUNTIME
            .spawn(async move {
                let src = catalog::source(&track, &quality).await?;
                if address.is_empty() {
                    if !src.starts_with("https://") && !src.starts_with("http://") {
                        return Err("本地曲目需使用局域网中转".to_string());
                    }
                    return Ok(src);
                }
                crate::plugins::relay::start(address, src, fraction).await
            })
            .await
            .map_err(|_| "获取投放音源失败")?
    }
    /// Invalidate the active remote stream.
    pub fn clear_relay() {
        crate::plugins::relay::clear()
    }
    /// Read network-scoped scores, optionally clearing previously collected counters.
    pub async fn domain_scores(reset: bool) -> Result<serde_json::Value, String> {
        crate::affinity::scores(reset).await
    }
    /// Toggle ranking only. Keep recording playback outcomes locally.
    pub fn domain_affinity(enabled: bool) {
        crate::affinity::enable(enabled)
    }
    /// Resolve a local or online source and start it with the current DSP settings.
    pub async fn load(seq: u32, track: Source, options: LoadOptions) -> Result<(), String> {
        let (url, meta) = RUNTIME
            .spawn(async move {
                catalog::resolve_source(
                    &track,
                    &options.quality,
                    options.mv,
                    options.resolution.unwrap_or(1080),
                )
                .await
            })
            .await
            .map_err(|_| "获取音源失败")??;
        run(seq, move || {
            ENDED.store(0, Ordering::Release);
            SEEKABLE.store(0, Ordering::Release);
            FAILED.store(0, Ordering::Release);
            STALLED.store(0, Ordering::Release);
            let (url, attempt) = crate::affinity::choose(url, &meta);
            crate::affinity::begin(seq, attempt);
            audio::load_file(url, Some(seq as f64))
                .execute()
                .map_err(|err| {
                    if seq == CURRENT.load(Ordering::Acquire)
                        && ![
                            "cancel", "abort", "device", "output", "stale", "seek", "dsp", "filter",
                        ]
                        .iter()
                        .any(|v| err.reason.to_ascii_lowercase().contains(v))
                    {
                        crate::affinity::observe(seq, false)
                    }
                    audio::EngineError::from_reason("无法打开音源，请检查文件、网络或播放权限")
                })?;
            if seq != CURRENT.load(Ordering::Acquire) {
                return Ok(());
            }
            {
                let mut config = NORMALIZATION.lock().unwrap();
                config.source = Normalization::metadata(&meta);
                audio::set_normalization_gain(config.gain()).execute()?;
            }
            apply_gain(options.output_gain_db)?;
            audio::set_volume(options.volume)?;
            audio::set_speed(options.speed).execute()?;
            audio::set_equalizer(options.gains).execute()?;
            if options.offset > 0.0 {
                audio::seek(options.offset).execute()?;
            }
            match options.fade_ms {
                Some(ms) if ms > 0. => audio::play_with_fade(options.volume, ms).execute(),
                _ => audio::play().execute(),
            }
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
    /// Seek to a position in seconds.
    pub async fn seek(seq: u32, seconds: f64) -> Result<(), String> {
        run(seq, move || audio::seek(seconds).execute()).await
    }
    /// Set the output volume in percent.
    pub async fn volume(percent: f64) -> Result<(), String> {
        run(0, move || audio::set_volume(percent)).await
    }
    /// Adjust local output independently from volume, EQ and the current session.
    pub async fn output_gain(db: f64) -> Result<(), String> {
        run(0, move || apply_gain(db)).await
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
    /// Choose and validate a private copy of a local impulse response.
    pub async fn import_effect() -> Result<Option<serde_json::Value>, String> {
        crate::effects::pick().await
    }
    /// Delete only managed files from the impulse library.
    pub async fn remove_effect(id: String) -> Result<(), String> {
        crate::storage::background(move || {
            std::fs::remove_file(crate::effects::path(&id)?)
                .map_err(|_| "无法移除音效文件".to_owned())
        })
        .await
    }
    /// Enable a managed impulse response or bypass it with an empty id.
    pub async fn impulse(id: String, mix: f64, reverb: bool) -> Result<(), String> {
        let payload = if id.is_empty() {
            serde_json::Value::Null
        } else {
            let path = crate::effects::path(&id)?;
            serde_json::json!({"impulseResponsePath":path,"impulseResponseMix":mix.clamp(0.,1.),"impulseResponseMixMode":if reverb{"reverb"}else{"blend"}})
        };
        run(0, move || audio::set_audio_effect(payload).execute()).await
    }
    /// Enumerate capture endpoints without starting a recording.
    pub async fn inputs() -> Result<Vec<OutputDevice>, String> {
        run(0, || {
            Ok(audio::input_devices()?
                .into_iter()
                .map(|d| OutputDevice {
                    name: d.name,
                    description: d.description,
                    is_default: false,
                })
                .collect())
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
            if STALLED.load(Ordering::Acquire) == seq {
                crate::affinity::observe(seq, false)
            } else if state.playing && state.time_pos > 0. {
                crate::affinity::observe(seq, true)
            }
            Ok(Playback {
                switched: SWITCHED.load(Ordering::Acquire) == seq.wrapping_add(1),
                position: state.time_pos,
                duration: state.duration,
                playing: state.playing,
                seekable: SEEKABLE.load(Ordering::Acquire) == seq,
                ended: ENDED
                    .compare_exchange(seq, 0, Ordering::AcqRel, Ordering::Acquire)
                    .is_ok(),
                stalled: STALLED
                    .compare_exchange(seq, 0, Ordering::AcqRel, Ordering::Acquire)
                    .is_ok(),
                failed: FAILED
                    .compare_exchange(seq, 0, Ordering::AcqRel, Ordering::Acquire)
                    .is_ok(),
            })
        })
        .await
    }
    /// The decoder already has both tags. Keep images in the engine's eight-file
    /// cache and only pass their URLs across the UI boundary.
    pub async fn embedded(seq: u32) -> Result<Option<Embedded>, String> {
        run(seq, move || {
            let root = dirs::cache_dir().map(|p| p.join("com.hoowhoami.noxus/embedded"));
            let dir = root.as_deref().and_then(Path::to_str).unwrap_or_default();
            Ok(
                audio::get_embedded_metadata(seq as u64, dir)?.map(|m| Embedded {
                    lyric: m.lyric,
                    cover: m.cover_file.and_then(|name| {
                        url::Url::from_file_path(root?.join(name))
                            .ok()
                            .map(Into::into)
                    }),
                }),
            )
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
            let silent = || Source {
                path: Some(path.to_string_lossy().into_owned()),
                id: 0.,
                album_id: 0.,
                audio_id: None,
                title: "silent".into(),
                hash: String::new(),
                cloud: None,
            };
            let options = || LoadOptions {
                mv: None,
                resolution: None,
                fade_ms: Some(15.),
                offset: 0.,
                volume: 0.,
                output_gain_db: 0.,
                speed: 1.,
                quality: "standard".into(),
                gains: vec![0.; 10],
            };
            Player::select(7);
            Player::load(7, silent(), options()).await.unwrap();
            thread::sleep(Duration::from_millis(450));
            let state = audio::get_state().unwrap();
            assert!(
                state.playing && state.time_pos > 0.0 && state.duration >= 2.99,
                "{state:?}"
            );
            assert!(Player::state(7).await.unwrap().seekable);
            Player::output_gain(2.3).await.unwrap();
            assert!(Player::output_gain(6.1).await.is_err());
            Player::output_gain(0.).await.unwrap();
            Player::pause(7).await.unwrap();
            assert!(audio::get_state().unwrap().paused);
            Player::seek(7, 1.8).await.unwrap();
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
            Player::transitions("fade".into(), 1., false).await.unwrap();
            Player::normalization(true, -14.).await.unwrap();
            Player::load(8, silent(), options()).await.unwrap();
            thread::sleep(Duration::from_millis(250));
            assert!(
                Player::prepare_next(8, silent(), "standard".into())
                    .await
                    .unwrap()
            );
            let mut switched = false;
            for _ in 0..84 {
                thread::sleep(Duration::from_millis(50));
                let state = Player::state(8).await.unwrap();
                if state.switched {
                    switched = true;
                    break;
                }
                if state.ended {
                    break;
                }
            }
            assert!(switched, "decoder did not report handoff");
            assert!(Player::accept_next(8));
            assert!(!Player::accept_next(8));
            assert!(Player::state(9).await.unwrap().playing);
            Player::stop(9).await.unwrap();
            audio::destroy().unwrap();
        });
    }
}
