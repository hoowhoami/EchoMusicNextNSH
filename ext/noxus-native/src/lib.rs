mod catalog;
mod lyric_follow;
mod lyrics;
mod player;

use nsh_core::prelude::*;
use serde_json::Value;
use std::sync::LazyLock;
use tokio::runtime::Runtime;

static RUNTIME: LazyLock<Runtime> = LazyLock::new(|| {
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .thread_stack_size(12 * 1024 * 1024)
        .enable_all()
        .build()
        .expect("Noxus runtime")
});

#[native_module("noxus-native")]
fn native(registry: &mut Registry) {
    registry.module::<Music>();
    registry.class::<lyric_follow::LyricFollow>();
    registry.module::<player::Player>();
}

/// Catalog, lyrics and local library.
#[module]
pub struct Music;

#[module]
impl Music {
    /// Run an allowed catalog request, keeping account credentials in Rust.
    pub async fn query(operation: String, input: Value) -> Result<Value, String> {
        RUNTIME
            .spawn(async move { catalog::query(&operation, input).await })
            .await
            .map_err(|_| "音乐服务不可用")?
    }

    /// Parse LRC/KRC on the Rust worker, keeping timing rules out of TSX.
    pub async fn parse_lyrics(raw: String) -> Result<Vec<lyrics::LyricLine>, String> {
        RUNTIME
            .spawn_blocking(move || lyrics::parse(&raw))
            .await
            .map_err(|_| "歌词解析失败")?
    }

    /// Convert the complete lines, preserving word timing when they still align.
    pub async fn convert_timed_lyrics(
        mut lines: Vec<lyrics::LyricLine>,
        profile: String,
    ) -> Result<Vec<lyrics::LyricLine>, String> {
        RUNTIME
            .spawn_blocking(move || {
                let text = lines.iter().map(|line| line.text.clone()).collect();
                let converted = echo_opencc::convert_batch(text, profile)
                    .and_then(|work| work.execute())
                    .map_err(|e| e.reason)?;
                for (line, text) in lines.iter_mut().zip(converted) {
                    lyrics::replace_text(line, text);
                }
                Ok(lines)
            })
            .await
            .map_err(|_| "歌词转换失败")?
    }

    /// Convert lyric lines with the bundled Next OpenCC dictionaries.
    pub async fn convert_lyrics(
        lines: Vec<String>,
        profile: String,
    ) -> Result<Vec<String>, String> {
        RUNTIME
            .spawn_blocking(move || {
                echo_opencc::convert_batch(lines, profile)
                    .and_then(|work| work.execute())
                    .map_err(|e| e.reason)
            })
            .await
            .map_err(|_| "歌词转换失败")?
    }

    /// Drop the in-memory account.
    pub fn logout() {
        catalog::logout();
    }

    /// Pick audio files and inspect tags off the UI thread.
    pub async fn pick() -> Result<Vec<player::LocalTrack>, String> {
        let files = rfd::AsyncFileDialog::new()
            .add_filter(
                "音频",
                &[
                    "mp3", "m4a", "wav", "flac", "aac", "ogg", "opus", "aiff", "ape", "mka",
                    "alac", "wma",
                ],
            )
            .pick_files()
            .await
            .unwrap_or_default();
        RUNTIME
            .spawn_blocking(move || {
                files
                    .iter()
                    .map(|file| player::local_track(file.path()))
                    .collect()
            })
            .await
            .map_err(|_| "读取音频失败".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lyric_profiles() {
        let converted = RUNTIME
            .block_on(Music::convert_lyrics(
                vec!["音樂".into(), "歌詞".into()],
                "t2s".into(),
            ))
            .unwrap();
        assert_eq!(converted, ["音乐", "歌词"]);
        assert!(
            RUNTIME
                .block_on(Music::convert_lyrics(vec![], "unsupported".into()))
                .is_err()
        );
    }
}
