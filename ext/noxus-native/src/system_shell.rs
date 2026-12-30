//! Desktop integration. Native events carry command identifiers only.
use nsh_core::prelude::*;
use std::sync::LazyLock;
use tokio::sync::mpsc::{self, Receiver, Sender};

type Events = (Sender<i32>, tokio::sync::Mutex<Receiver<i32>>);
static CHANNEL: LazyLock<Events> = LazyLock::new(|| {
    let (tx, rx) = mpsc::channel(32);
    (tx, tokio::sync::Mutex::new(rx))
});
#[cfg(target_os = "macos")]
extern "C" fn action(code: i32) {
    let _ = CHANNEL.0.try_send(code);
}

#[module]
/// System surfaces owned by this application.
pub struct SystemShell;

#[module]
impl SystemShell {
    /// Publish a status item snapshot, or retire it with the empty string.
    pub fn publish(data: String) {
        #[cfg(target_os = "macos")]
        if std::env::var_os("NOXUS_TEST_ROOT").is_none() {
            unsafe extern "C" {
                fn noxus_status(data: *const u8, len: usize, action: extern "C" fn(i32));
            }
            // SAFETY: AppKit adapter copies bytes before returning. Callback is static.
            unsafe { noxus_status(data.as_ptr(), data.len(), action) }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = data;
    }
    /// Wait for the next status item or local Command-M action.
    pub async fn next_action() -> i32 {
        CHANNEL.1.lock().await.recv().await.unwrap_or(-1)
    }
    /// Intercept only the application-local Command-M binding while enabled.
    pub fn command_m(enabled: bool) {
        #[cfg(target_os = "macos")]
        if std::env::var_os("NOXUS_TEST_ROOT").is_none() {
            unsafe extern "C" {
                fn noxus_command_m(enabled: bool, action: extern "C" fn(i32));
            }
            // SAFETY: Only a boolean and a static function pointer cross this boundary.
            unsafe { noxus_command_m(enabled, action) }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = enabled;
    }
    /// Prepare the desktop provider before NSH constructs a wallpaper.
    pub async fn wallpaper_backend() -> i32 {
        if std::env::var_os("NOXUS_TEST_ROOT").is_some() {
            return 0;
        }
        #[cfg(target_os = "linux")]
        {
            crate::RUNTIME
                .spawn_blocking(|| crate::shell_platform::linux::request(None))
                .await
                .unwrap_or(0)
        }
        #[cfg(not(target_os = "linux"))]
        {
            i32::from(cfg!(any(windows, target_os = "macos")))
        }
    }
    /// Mount an auxiliary window on the specified desktop output. 2 indicates fullscreen occlusion.
    pub async fn place_wall(title: String, refresh: bool) -> i32 {
        let Some(id) = crate::shell_platform::wall_id(&title) else {
            return 0;
        };
        if std::env::var_os("NOXUS_TEST_ROOT").is_some() {
            return 0;
        }
        let _ = (id, refresh);
        #[cfg(windows)]
        {
            crate::RUNTIME
                .spawn_blocking(move || {
                    crate::shell_platform::windows::wallpaper(&title, id, refresh)
                })
                .await
                .unwrap_or(0)
        }
        #[cfg(target_os = "linux")]
        {
            crate::RUNTIME
                .spawn_blocking(move || crate::shell_platform::linux::request(Some(title)))
                .await
                .unwrap_or(0)
        }
        #[cfg(not(any(windows, target_os = "linux")))]
        {
            0
        }
    }
    /// Explorer client size, DPI, theme and occupied intervals in physical pixels.
    pub async fn taskbar_layout(automatic: bool) -> Vec<i32> {
        if std::env::var_os("NOXUS_TEST_ROOT").is_some() {
            return vec![];
        }
        #[cfg(windows)]
        {
            crate::RUNTIME
                .spawn_blocking(move || crate::shell_platform::windows::taskbar(automatic))
                .await
                .unwrap_or_default()
        }
        #[cfg(not(windows))]
        {
            let _ = automatic;
            vec![]
        }
    }
    /// Clip input and painting to the currently visible content of the taskbar strip.
    pub async fn mount_bar(x: i32, width: i32, height: i32, start: i32, length: i32) -> bool {
        if std::env::var_os("NOXUS_TEST_ROOT").is_some()
            || x < 0
            || width <= 0
            || height <= 0
            || start < 0
            || length < 0
            || start.saturating_add(length) > width
        {
            return false;
        }
        #[cfg(windows)]
        {
            crate::RUNTIME
                .spawn_blocking(move || {
                    crate::shell_platform::windows::mount_bar(x, width, height, start, length)
                })
                .await
                .unwrap_or(false)
        }
        #[cfg(not(windows))]
        {
            false
        }
    }
    /// Place this app's backdrop below Finder icons on the target display.
    pub fn mount_wall(title: String, x: f64, y: f64, width: f64, height: f64) {
        #[cfg(target_os = "macos")]
        if title.starts_with("动态歌词壁纸 · ") && std::env::var_os("NOXUS_TEST_ROOT").is_none()
        {
            unsafe extern "C" {
                fn noxus_mount_wall(
                    title: *const u8,
                    len: usize,
                    x: f64,
                    y: f64,
                    width: f64,
                    height: f64,
                );
            }
            // SAFETY: the adapter copies the UTF-8 title synchronously.
            unsafe { noxus_mount_wall(title.as_ptr(), title.len(), x, y, width, height) }
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (title, x, y, width, height);
    }
    /// Wake the pending event reader on shutdown.
    pub fn stop() {
        let _ = CHANNEL.0.try_send(-1);
    }
}
