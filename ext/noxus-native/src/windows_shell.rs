//! Explorer integration. Only reparent this process's auxiliary windows.
//! All positions passed to Win32 are physical client pixels.
use windows::{
    Win32::{
        Foundation::*,
        Graphics::Gdi::*,
        System::{Com::*, Registry::*},
        UI::{Accessibility::*, HiDpi::GetDpiForWindow, WindowsAndMessaging::*},
    },
    core::{BOOL, PCWSTR, w},
};

fn own_window(title: &str, parent: HWND) -> Option<HWND> {
    struct Query<'a> {
        title: &'a str,
        found: Option<HWND>,
    }
    unsafe extern "system" fn visit(hwnd: HWND, arg: LPARAM) -> BOOL {
        unsafe {
            let q = &mut *(arg.0 as *mut Query);
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == std::process::id() {
                let mut name = [0; 128];
                let n = GetWindowTextW(hwnd, &mut name) as usize;
                if name[..n].iter().copied().eq(q.title.encode_utf16()) {
                    q.found = Some(hwnd);
                    return false.into();
                }
            }
            true.into()
        }
    }
    unsafe {
        let mut q = Query { title, found: None };
        let arg = LPARAM(&mut q as *mut _ as isize);
        let _ = EnumWindows(Some(visit), arg);
        if q.found.is_none() {
            let _ = EnumChildWindows(Some(parent), Some(visit), arg);
        }
        q.found
    }
}
fn attach(hwnd: HWND, parent: HWND, passive: bool) -> bool {
    unsafe {
        if GetParent(hwnd).ok() == Some(parent) {
            return true;
        }
        let style = GetWindowLongW(hwnd, GWL_STYLE);
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
        SetWindowLongW(
            hwnd,
            GWL_STYLE,
            (style & !((WS_POPUP | WS_CAPTION).0 as i32)) | WS_CHILD.0 as i32,
        );
        let mut flags = WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
        if passive {
            flags |= WS_EX_TRANSPARENT
        }
        SetWindowLongW(hwnd, GWL_EXSTYLE, ex | flags.0 as i32);
        // SetParent can return NULL on success for a former top-level window.
        let _ = SetParent(hwnd, Some(parent));
        if GetParent(hwnd).ok() == Some(parent) {
            return true;
        }
        SetWindowLongW(hwnd, GWL_STYLE, style);
        SetWindowLongW(hwnd, GWL_EXSTYLE, ex);
        false
    }
}

fn dark() -> bool {
    unsafe {
        let mut light = 0u32;
        let mut size = 4;
        let _ = RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("SystemUsesLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some((&mut light as *mut u32).cast()),
            Some(&mut size),
        );
        light == 0
    }
}

// Read only the shell's controls. A broad, empty container (notably the
// legacy task list) does not mean that every pixel is occupied by a button.
fn occupied(bar: HWND, bounds: RECT) -> Option<Vec<i32>> {
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok().ok()?;
        struct ComGuard;
        impl Drop for ComGuard {
            fn drop(&mut self) {
                unsafe { CoUninitialize() }
            }
        }
        let _guard = ComGuard;
        let automation: IUIAutomation =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
        let root = automation.ElementFromHandle(bar).ok()?;
        let condition = automation.CreateTrueCondition().ok()?;
        let elements = root.FindAll(TreeScope_Descendants, &condition).ok()?;
        let count = elements.Length().ok()?;
        if count > 4096 {
            return None;
        }
        let width = bounds.right - bounds.left;
        let mut spans = Vec::new();
        let mut cluster = (width, 0);
        let mut pid = 0;
        GetWindowThreadProcessId(bar, Some(&mut pid));
        for i in 0..count {
            let Ok(el) = elements.GetElement(i) else {
                continue;
            };
            if el.CurrentProcessId().unwrap_or(0) as u32 != pid {
                continue;
            }
            let Ok(r) = el.CurrentBoundingRectangle() else {
                continue;
            };
            let a = (r.left - bounds.left).clamp(0, width);
            let b = (r.right - bounds.left).clamp(0, width);
            if a >= b
                || b - a >= width / 2
                || r.bottom <= bounds.top
                || r.top >= bounds.bottom
                || el.CurrentIsOffscreen().is_ok_and(|v| v.as_bool())
            {
                continue;
            }
            let id = el.CurrentAutomationId().unwrap_or_default().to_string();
            let class = el.CurrentClassName().unwrap_or_default().to_string();
            let kind = el.CurrentControlType().ok();
            let core = class.contains("TaskListButton")
                || matches!(
                    id.as_str(),
                    "StartButton" | "SearchButton" | "SearchBoxTextBlock" | "TaskViewButton"
                )
                || class == "Start";
            if core {
                cluster.0 = cluster.0.min(a);
                cluster.1 = cluster.1.max(b);
            }
            if core
                || id == "WidgetsButton"
                || kind.is_some_and(|k| {
                    [
                        UIA_ButtonControlTypeId,
                        UIA_ListItemControlTypeId,
                        UIA_CheckBoxControlTypeId,
                        UIA_MenuItemControlTypeId,
                    ]
                    .contains(&k)
                })
            {
                spans.extend([a, b]);
            }
        }
        if let Ok(tray) = FindWindowExW(Some(bar), None, w!("TrayNotifyWnd"), None) {
            let mut r = RECT::default();
            if GetWindowRect(tray, &mut r).is_ok() {
                spans.extend([r.left - bounds.left, r.right - bounds.left]);
            }
        }
        if spans.is_empty() {
            return None;
        }
        if cluster.1 <= cluster.0 {
            // Classic shell: the Start control and task buttons form the left cluster.
            let first = spans.chunks_exact(2).min_by_key(|s| s[0])?;
            if first[0] > width / 4 {
                return None;
            }
            cluster = (first[0], first[1]);
        }
        spans.splice(0..0, [cluster.0, cluster.1]);
        Some(spans)
    }
}
pub fn taskbar(automatic: bool) -> Vec<i32> {
    unsafe {
        let Ok(bar) = FindWindowW(w!("Shell_TrayWnd"), None) else {
            return vec![];
        };
        let mut bounds = RECT::default();
        if !IsWindowVisible(bar).as_bool() || GetWindowRect(bar, &mut bounds).is_err() {
            return vec![];
        }
        let w = bounds.right - bounds.left;
        let h = bounds.bottom - bounds.top;
        if w <= h || h <= 0 {
            return vec![];
        }
        let mut result = vec![w, h, GetDpiForWindow(bar) as i32, dark() as i32];
        if automatic {
            result.extend(occupied(bar, bounds).unwrap_or_default());
        }
        result
    }
}
pub fn mount_bar(x: i32, width: i32, height: i32, start: i32, length: i32) -> bool {
    unsafe {
        let Ok(bar) = FindWindowW(w!("Shell_TrayWnd"), None) else {
            return false;
        };
        let Some(hwnd) = own_window("Noxus · 任务栏歌词", bar) else {
            return false;
        };
        if !attach(hwnd, bar, false)
            || SetWindowPos(
                hwnd,
                Some(HWND_TOP),
                x,
                0,
                width,
                height,
                SWP_NOACTIVATE | SWP_FRAMECHANGED,
            )
            .is_err()
        {
            return false;
        }
        let clip = CreateRectRgn(start, 0, start + length, height);
        if clip.0.is_null() {
            return false;
        }
        if SetWindowRgn(hwnd, Some(clip), true) == 0 {
            let _ = DeleteObject(clip.into());
            return false;
        }
        true
    }
}

fn monitor(id: u64) -> Option<RECT> {
    struct Query {
        id: u64,
        rect: Option<RECT>,
    }
    unsafe extern "system" fn visit(m: HMONITOR, _: HDC, _: *mut RECT, arg: LPARAM) -> BOOL {
        unsafe {
            let q = &mut *(arg.0 as *mut Query);
            let mut info = MONITORINFOEXW::default();
            info.monitorInfo.cbSize = std::mem::size_of_val(&info) as u32;
            if !GetMonitorInfoW(m, &mut info.monitorInfo).as_bool() {
                return true.into();
            }
            let mut d = DISPLAY_DEVICEW {
                cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
                ..Default::default()
            };
            let name = if EnumDisplayDevicesW(PCWSTR(info.szDevice.as_ptr()), 0, &mut d, 1)
                .as_bool()
                && d.DeviceID[0] != 0
            {
                &d.DeviceID[..]
            } else {
                &info.szDevice[..]
            };
            let name = String::from_utf16_lossy(
                &name[..name.iter().position(|n| *n == 0).unwrap_or(name.len())],
            );
            if super::screen_id(&name) == q.id {
                q.rect = Some(info.monitorInfo.rcMonitor);
                return false.into();
            }
            true.into()
        }
    }
    let mut q = Query { id, rect: None };
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(visit), LPARAM(&mut q as *mut _ as isize));
    }
    q.rect
}

fn desktop() -> Option<(HWND, HWND)> {
    unsafe {
        let prog = FindWindowW(w!("Progman"), None).ok()?;
        let mut result = 0;
        let _ = SendMessageTimeoutW(
            prog,
            0x052c,
            WPARAM(0xd),
            LPARAM(1),
            SMTO_ABORTIFHUNG,
            500,
            Some(&mut result),
        );
        if let Ok(icons) = FindWindowExW(Some(prog), None, w!("SHELLDLL_DefView"), None)
            && FindWindowExW(Some(prog), None, w!("WorkerW"), None).is_ok()
        {
            return Some((prog, icons));
        }
        unsafe extern "system" fn find(top: HWND, arg: LPARAM) -> BOOL {
            unsafe {
                if FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None).is_ok()
                    && let Ok(worker) = FindWindowExW(None, Some(top), w!("WorkerW"), None)
                {
                    *(arg.0 as *mut HWND) = worker;
                    return false.into();
                }
                true.into()
            }
        }
        let mut worker = HWND::default();
        let _ = EnumWindows(Some(find), LPARAM(&mut worker as *mut _ as isize));
        (!worker.0.is_null()).then_some((worker, HWND_TOP))
    }
}

// 0 = not ready, 1 = mounted, 2 = obscured by a fullscreen client.
pub fn wallpaper(title: &str, id: u64, refresh: bool) -> i32 {
    unsafe {
        let Some(r) = monitor(id) else { return 0 };
        let cached = if refresh { cached_parent(title) } else { None };
        let Some((parent, after)) = cached.map(|p| (p, HWND_TOP)).or_else(desktop) else {
            return 0;
        };
        let Some(hwnd) = own_window(title, parent) else {
            return 0;
        };
        let mut p = POINT {
            x: r.left,
            y: r.top,
        };
        if !ScreenToClient(parent, &mut p).as_bool() || !attach(hwnd, parent, true) {
            return 0;
        }
        let mut current = RECT::default();
        let _ = GetWindowRect(hwnd, &mut current);
        if cached.is_none() || current != r {
            let flags = if cached.is_none() {
                SWP_FRAMECHANGED
            } else {
                SWP_NOZORDER
            };
            if SetWindowPos(
                hwnd,
                Some(after),
                p.x,
                p.y,
                r.right - r.left,
                r.bottom - r.top,
                SWP_NOACTIVATE | flags,
            )
            .is_err()
            {
                return 0;
            }
        }
        let fg = GetForegroundWindow();
        if fg != GetDesktopWindow()
            && fg != GetShellWindow()
            && fg != hwnd
            && GetWindowRect(fg, &mut current).is_ok()
            && current.left <= r.left
            && current.top <= r.top
            && current.right >= r.right
            && current.bottom >= r.bottom
        {
            2
        } else {
            1
        }
    }
}
fn cached_parent(title: &str) -> Option<HWND> {
    unsafe {
        let prog = FindWindowW(w!("Progman"), None).ok()?;
        if own_window(title, prog).and_then(|w| GetParent(w).ok()) == Some(prog) {
            return Some(prog);
        }
        let mut last = None;
        while let Ok(worker) = FindWindowExW(None, last, w!("WorkerW"), None) {
            if own_window(title, worker).and_then(|w| GetParent(w).ok()) == Some(worker) {
                return Some(worker);
            }
            last = Some(worker);
        }
        None
    }
}
