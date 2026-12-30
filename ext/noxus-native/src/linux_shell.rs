//! GTK owns these windows. All GTK/GDK calls and signal handlers run on
//! the default main context. X11 and layer-shell are optional providers.
use std::{
    ffi::{CStr, c_char, c_int, c_ulong, c_void},
    ptr::null_mut,
    sync::{OnceLock, mpsc},
    time::Duration,
};
type Ptr = *mut c_void;
type Str = *const c_char;
#[repr(C)]
#[derive(Default)]
struct Rect {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

#[link(name = "gtk-4")]
#[link(name = "gio-2.0")]
#[link(name = "gobject-2.0")]
#[link(name = "glib-2.0")]
#[link(name = "cairo")]
#[link(name = "dl")]
unsafe extern "C" {
    fn g_idle_add(callback: unsafe extern "C" fn(Ptr) -> i32, arg: Ptr) -> u32;
    fn g_signal_connect_data(
        instance: Ptr,
        name: Str,
        callback: *const c_void,
        data: Ptr,
        destroy: Ptr,
        flags: u32,
    ) -> c_ulong;
    fn g_list_model_get_n_items(list: Ptr) -> u32;
    fn g_list_model_get_item(list: Ptr, n: u32) -> Ptr;
    fn g_object_unref(object: Ptr);
    fn g_type_check_instance_is_a(instance: Ptr, t: usize) -> i32;
    fn gdk_display_get_default() -> Ptr;
    fn gdk_display_get_monitors(display: Ptr) -> Ptr;
    fn gdk_monitor_get_model(monitor: Ptr) -> Str;
    fn gdk_monitor_get_connector(monitor: Ptr) -> Str;
    fn gdk_monitor_get_geometry(monitor: Ptr, r: *mut Rect);
    fn gdk_surface_get_scale_factor(surface: Ptr) -> i32;
    fn gdk_surface_set_input_region(surface: Ptr, region: Ptr);
    fn cairo_region_create() -> Ptr;
    fn cairo_region_destroy(r: Ptr);
    fn gtk_window_get_toplevels() -> Ptr;
    fn gtk_window_get_title(window: Ptr) -> Str;
    fn gtk_widget_get_realized(window: Ptr) -> i32;
    fn gtk_widget_set_focusable(window: Ptr, enabled: i32);
    fn gtk_native_get_surface(window: Ptr) -> Ptr;
    fn dlopen(name: Str, flags: i32) -> Ptr;
    fn dlsym(handle: Ptr, name: Str) -> Ptr;
}

// Resolve a whole provider before use. Library handles stay open for the
// lifetime of GTK, including callbacks on windows being destroyed.
macro_rules! symbol {
    ($handle:expr,$name:literal,$ty:ty) => {{
        let ptr = dlsym($handle, concat!($name, "\0").as_ptr().cast());
        if ptr.is_null() {
            return None;
        }
        std::mem::transmute::<Ptr, $ty>(ptr)
    }};
}
type SetInt = unsafe extern "C" fn(Ptr, c_int);
struct Layer {
    init: unsafe extern "C" fn(Ptr),
    active: unsafe extern "C" fn(Ptr) -> c_int,
    monitor: unsafe extern "C" fn(Ptr, Ptr),
    namespace: unsafe extern "C" fn(Ptr, Str),
    layer: SetInt,
    zone: SetInt,
    keyboard: SetInt,
    anchor: unsafe extern "C" fn(Ptr, i32, i32),
}
struct X11 {
    display: unsafe extern "C" fn(Ptr) -> Ptr,
    xid: unsafe extern "C" fn(Ptr) -> c_ulong,
    atom: unsafe extern "C" fn(Ptr, Str, i32) -> c_ulong,
    property:
        unsafe extern "C" fn(Ptr, c_ulong, c_ulong, c_ulong, i32, i32, *const c_ulong, i32) -> i32,
    place: unsafe extern "C" fn(Ptr, c_ulong, i32, i32, u32, u32) -> i32,
    lower: unsafe extern "C" fn(Ptr, c_ulong) -> i32,
    flush: unsafe extern "C" fn(Ptr) -> i32,
}
enum Backend {
    Wayland(Layer),
    X(X11),
}
static PROVIDER: OnceLock<Option<Backend>> = OnceLock::new();
unsafe fn select() -> Option<Backend> {
    unsafe {
        let d = gdk_display_get_default();
        if d.is_null() {
            return None;
        }
        let get = dlsym(null_mut(), c"gdk_x11_display_get_type".as_ptr());
        if !get.is_null()
            && g_type_check_instance_is_a(
                d,
                std::mem::transmute::<Ptr, unsafe extern "C" fn() -> usize>(get)(),
            ) != 0
        {
            let x = dlopen(c"libX11.so.6".as_ptr(), 2);
            if x.is_null() {
                return None;
            }
            return Some(Backend::X(X11 {
                display: symbol!(
                    null_mut(),
                    "gdk_x11_display_get_xdisplay",
                    unsafe extern "C" fn(Ptr) -> Ptr
                ),
                xid: symbol!(
                    null_mut(),
                    "gdk_x11_surface_get_xid",
                    unsafe extern "C" fn(Ptr) -> c_ulong
                ),
                atom: symbol!(
                    x,
                    "XInternAtom",
                    unsafe extern "C" fn(Ptr, Str, i32) -> c_ulong
                ),
                property: symbol!(
                    x,
                    "XChangeProperty",
                    unsafe extern "C" fn(
                        Ptr,
                        c_ulong,
                        c_ulong,
                        c_ulong,
                        i32,
                        i32,
                        *const c_ulong,
                        i32,
                    ) -> i32
                ),
                place: symbol!(
                    x,
                    "XMoveResizeWindow",
                    unsafe extern "C" fn(Ptr, c_ulong, i32, i32, u32, u32) -> i32
                ),
                lower: symbol!(x, "XLowerWindow", unsafe extern "C" fn(Ptr, c_ulong) -> i32),
                flush: symbol!(x, "XFlush", unsafe extern "C" fn(Ptr) -> i32),
            }));
        }
        let lib = dlopen(c"libgtk4-layer-shell.so.0".as_ptr(), 2);
        if lib.is_null()
            || symbol!(lib, "gtk_layer_is_supported", unsafe extern "C" fn() -> i32)() == 0
        {
            return None;
        }
        Some(Backend::Wayland(Layer {
            init: symbol!(lib, "gtk_layer_init_for_window", unsafe extern "C" fn(Ptr)),
            active: symbol!(
                lib,
                "gtk_layer_is_layer_window",
                unsafe extern "C" fn(Ptr) -> i32
            ),
            monitor: symbol!(lib, "gtk_layer_set_monitor", unsafe extern "C" fn(Ptr, Ptr)),
            namespace: symbol!(
                lib,
                "gtk_layer_set_namespace",
                unsafe extern "C" fn(Ptr, Str)
            ),
            layer: symbol!(lib, "gtk_layer_set_layer", SetInt),
            zone: symbol!(lib, "gtk_layer_set_exclusive_zone", SetInt),
            keyboard: symbol!(lib, "gtk_layer_set_keyboard_mode", SetInt),
            anchor: symbol!(
                lib,
                "gtk_layer_set_anchor",
                unsafe extern "C" fn(Ptr, i32, i32)
            ),
        }))
    }
}

struct Object(Ptr);
impl Drop for Object {
    fn drop(&mut self) {
        unsafe { g_object_unref(self.0) }
    }
}
unsafe fn item(list: Ptr, index: u32) -> Option<Object> {
    let ptr = unsafe { g_list_model_get_item(list, index) };
    (!ptr.is_null()).then_some(Object(ptr))
}
unsafe fn title(window: Ptr) -> Option<String> {
    unsafe {
        let text = gtk_window_get_title(window);
        if text.is_null() {
            return None;
        }
        let name = CStr::from_ptr(text).to_str().ok()?;
        name.strip_prefix("动态歌词壁纸 · ")?;
        Some(name.to_owned())
    }
}
unsafe fn output(window: Ptr) -> Option<Object> {
    unsafe {
        let id = super::wall_id(&title(window)?)?;
        let monitors = gdk_display_get_monitors(gdk_display_get_default());
        for i in 0..g_list_model_get_n_items(monitors) {
            let monitor = item(monitors, i)?;
            let mut name = gdk_monitor_get_connector(monitor.0);
            if name.is_null() {
                name = gdk_monitor_get_model(monitor.0)
            }
            let key = if name.is_null() {
                0xcbf29ce484222325
            } else {
                super::screen_id(&CStr::from_ptr(name).to_string_lossy())
            };
            if key == id {
                return Some(monitor);
            }
        }
        None
    }
}
unsafe fn apply(window: Ptr) -> bool {
    unsafe {
        let Some(monitor) = output(window) else {
            return false;
        };
        let surface = gtk_native_get_surface(window);
        if surface.is_null() {
            return false;
        }
        let region = cairo_region_create();
        gdk_surface_set_input_region(surface, region);
        cairo_region_destroy(region);
        match PROVIDER.get().and_then(|p| p.as_ref()) {
            Some(Backend::Wayland(layer)) => {
                if (layer.active)(window) == 0 {
                    return false;
                }
                (layer.monitor)(window, monitor.0);
                true
            }
            Some(Backend::X(x)) => {
                let d = (x.display)(gdk_display_get_default());
                let id = (x.xid)(surface);
                if d.is_null() || id == 0 {
                    return false;
                }
                let atom = |s: &CStr| (x.atom)(d, s.as_ptr(), 0);
                let set = |key: &CStr, kind: c_ulong, values: &[c_ulong]| {
                    (x.property)(
                        d,
                        id,
                        atom(key),
                        kind,
                        32,
                        0,
                        values.as_ptr(),
                        values.len() as i32,
                    );
                };
                set(
                    c"_NET_WM_WINDOW_TYPE",
                    4,
                    &[atom(c"_NET_WM_WINDOW_TYPE_DESKTOP")],
                );
                set(
                    c"_NET_WM_STATE",
                    4,
                    &[
                        atom(c"_NET_WM_STATE_BELOW"),
                        atom(c"_NET_WM_STATE_STICKY"),
                        atom(c"_NET_WM_STATE_SKIP_TASKBAR"),
                        atom(c"_NET_WM_STATE_SKIP_PAGER"),
                    ],
                );
                set(c"_NET_WM_DESKTOP", 6, &[0xffffffff]);
                let mut r = Rect::default();
                gdk_monitor_get_geometry(monitor.0, &mut r);
                let scale = gdk_surface_get_scale_factor(surface).max(1);
                (x.place)(
                    d,
                    id,
                    r.x * scale,
                    r.y * scale,
                    (r.width * scale) as u32,
                    (r.height * scale) as u32,
                );
                (x.lower)(d, id);
                (x.flush)(d);
                true
            }
            None => false,
        }
    }
}
unsafe extern "C" fn realized(window: Ptr, _data: Ptr) {
    unsafe {
        apply(window);
    }
}
unsafe extern "C" fn named(window: Ptr, _spec: Ptr, _data: Ptr) {
    unsafe {
        let Some(monitor) = output(window) else {
            return;
        };
        if gtk_widget_get_realized(window) != 0 {
            return;
        }
        gtk_widget_set_focusable(window, 0);
        if let Some(Some(Backend::Wayland(layer))) = PROVIDER.get() {
            if (layer.active)(window) == 0 {
                (layer.init)(window)
            }
            (layer.namespace)(window, c"noxus-wallpaper".as_ptr());
            (layer.monitor)(window, monitor.0);
            (layer.layer)(window, 0);
            (layer.keyboard)(window, 0);
            (layer.zone)(window, -1);
            for edge in 0..4 {
                (layer.anchor)(window, edge, 1);
            }
        }
        g_signal_connect_data(
            window,
            c"realize".as_ptr(),
            realized as *const c_void,
            null_mut(),
            null_mut(),
            1,
        );
    }
}
// NSH creates a GTK window, then assigns the title before showing it.
// Layer-shell has to claim the surface before the first realization.
unsafe extern "C" fn added(list: Ptr, start: u32, _removed: u32, count: u32, _data: Ptr) {
    unsafe {
        for i in start..start + count {
            if let Some(w) = item(list, i) {
                g_signal_connect_data(
                    w.0,
                    c"notify::title".as_ptr(),
                    named as *const c_void,
                    null_mut(),
                    null_mut(),
                    0,
                );
            }
        }
    }
}

struct Request {
    target: Option<String>,
    reply: mpsc::Sender<i32>,
}
unsafe extern "C" fn dispatch(arg: Ptr) -> i32 {
    unsafe {
        let req = Box::from_raw(arg as *mut Request);
        let windows = gtk_window_get_toplevels();
        let provider = PROVIDER.get_or_init(|| {
            let backend = select()?;
            g_signal_connect_data(
                windows,
                c"items-changed".as_ptr(),
                added as *const c_void,
                null_mut(),
                null_mut(),
                0,
            );
            Some(backend)
        });
        let status = if let Some(ref name) = req.target {
            (0..g_list_model_get_n_items(windows)).any(|i| {
                item(windows, i).is_some_and(|w| title(w.0).as_ref() == Some(name) && apply(w.0))
            }) as i32
        } else {
            match provider {
                None => 0,
                Some(Backend::X(_)) => 1,
                Some(Backend::Wayland(_)) => 2,
            }
        };
        let _ = req.reply.send(status);
        0
    }
}
pub fn request(target: Option<String>) -> i32 {
    let (reply, rx) = mpsc::channel();
    let req = Box::into_raw(Box::new(Request { target, reply }));
    unsafe {
        g_idle_add(dispatch, req.cast());
    }
    rx.recv_timeout(Duration::from_secs(3)).unwrap_or(0)
}
