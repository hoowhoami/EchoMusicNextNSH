mod account;
mod affinity;
mod artwork;
mod catalog;
mod dataset;
mod detail;
mod discovery;
mod effects;
mod library;
mod lyric_render;
mod lyrics;
mod player;
mod plugins;
mod search;
mod shell_platform;
mod storage;
mod system_shell;
mod transport;
mod verification;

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
    registry.module::<library::Library>();
    registry.module::<library::queues::Queues>();
    #[cfg(debug_assertions)]
    registry.module::<library::fixtures::OfflineFixture>();
    registry.class::<dataset::SongDataset>();
    registry.class::<dataset::CardDataset>();
    registry.module::<account::Session>();
    registry.module::<verification::Verification>();
    registry.module::<storage::AppData>();
    registry.module::<system_shell::SystemShell>();
    registry.module::<plugins::PluginStore>();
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

    /// Load detail metadata or a supplemental artist section.
    pub async fn detail_info(kind: String, id: String) -> Result<Value, String> {
        RUNTIME
            .spawn(detail::info(kind, id))
            .await
            .map_err(|_| "详情服务不可用")?
    }
    /// Read a catalog section, keeping album fallback inside Rust.
    pub async fn detail_page(
        section: String,
        id: String,
        page: u32,
        order: String,
    ) -> Result<Value, String> {
        RUNTIME
            .spawn(detail::page(section, id, page, order))
            .await
            .map_err(|_| "详情服务不可用")?
    }
    /// Page through album or public playlist comments.
    pub async fn detail_comments(
        id: String,
        album: bool,
        page: u32,
    ) -> Result<catalog::CommentPage, String> {
        RUNTIME
            .spawn(detail::comments(id, album, page))
            .await
            .map_err(|_| "详情服务不可用")?
    }
    /// Read a consistent cloud library snapshot for detail actions.
    pub async fn detail_library() -> Result<Value, String> {
        RUNTIME
            .spawn(detail::library())
            .await
            .map_err(|_| "资料库服务不可用")?
    }
    /// Read followed and blocked status for an artist.
    pub async fn artist_relation(id: String) -> Result<Value, String> {
        RUNTIME
            .spawn(detail::relationship(id))
            .await
            .map_err(|_| "资料库服务不可用")?
    }
    /// Set artist follow or block state for the active account.
    pub async fn change_artist(
        owner: String,
        id: String,
        name: String,
        block: bool,
        enable: bool,
    ) -> Result<Value, String> {
        RUNTIME
            .spawn(detail::artist_change(owner, id, name, block, enable))
            .await
            .map_err(|_| "资料库服务不可用")?
    }
    /// Add a public playlist or album to the active library.
    pub async fn collect_detail(target: detail::CollectionTarget) -> Result<Value, String> {
        RUNTIME
            .spawn(detail::collect(target))
            .await
            .map_err(|_| "资料库服务不可用")?
    }
    /// Run a cloud-library command under the displayed account.
    pub async fn playlist_action(owner: String, input: Value) -> Result<Value, String> {
        RUNTIME
            .spawn(detail::playlists::run(owner, input))
            .await
            .map_err(|_| "歌单服务不可用")?
    }
    /// Apply an edit to a verified cloud list.
    pub async fn change_playlist(edit: detail::ListEdit) -> Result<Value, String> {
        RUNTIME
            .spawn(detail::change(edit))
            .await
            .map_err(|_| "资料库服务不可用")?
    }
    /// Load recommended ranks or the entire directory in provider order.
    pub async fn rank_directory(recommended: bool) -> Result<Vec<discovery::RankOption>, String> {
        RUNTIME
            .spawn(discovery::ranks(recommended))
            .await
            .map_err(|_| "榜单目录不可用")?
    }

    /// Load the songs for one rank, preserving the decimal resource ID.
    pub async fn rank_tracks(id: String) -> Result<Value, String> {
        RUNTIME
            .spawn(discovery::rank_tracks(id))
            .await
            .map_err(|_| "榜单内容不可用")?
    }

    /// Resolve a video hash for a song version without an embedded video reference.
    pub async fn song_mv(id: String, resolution: u32) -> Result<String, String> {
        RUNTIME
            .spawn(discovery::song_mv(id, resolution))
            .await
            .map_err(|_| "MV 服务不可用")?
    }

    /// Private FM homepage preview. Never report playback from a preview.
    pub async fn fm_preview(mode: u32, pool: u32, change_pool: bool) -> Result<Value, String> {
        RUNTIME
            .spawn(catalog::fm_preview(mode, pool, change_pool))
            .await
            .map_err(|_| "私人 FM 不可用")?
    }

    /// Grouped title bar suggestions for a committed keyword.
    pub async fn search_suggestions(keyword: String) -> Result<Vec<search::SearchGroup>, String> {
        RUNTIME
            .spawn(search::suggestions(keyword))
            .await
            .map_err(|_| "搜索建议不可用")?
    }

    /// Ranked discovery groups using the device identity only.
    pub async fn search_hot() -> Result<Vec<search::SearchGroup>, String> {
        RUNTIME
            .spawn(search::hot())
            .await
            .map_err(|_| "热门搜索不可用")?
    }

    /// Default keyword and display labels for recommended searches.
    pub async fn search_defaults() -> Result<search::SearchDefaults, String> {
        RUNTIME
            .spawn(search::defaults())
            .await
            .map_err(|_| "推荐搜索不可用")?
    }

    /// Read one song comment page. Preserve the version ID as decimal text.
    pub async fn song_comments(
        id: String,
        hash: String,
        page: u32,
        order: String,
    ) -> Result<catalog::CommentPage, String> {
        RUNTIME
            .spawn(catalog::song_comments(id, hash, page, order))
            .await
            .map_err(|_| "评论服务不可用")?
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
