//! Standalone Win32 proof of concept for the WebView-free compact island.
//!
//! This binary is deliberately opt-in. It does not initialize Tauri, create a
//! WebView, or read the user's stable profile. Its input is a small projected
//! provider snapshot, so renderer work can be evaluated independently while
//! provider adapters are migrated in later phases.

use std::{fs, path::Path};
pub(crate) use win32::{panel_active, translate_content};

use island_native_core::NativeFrame;
use serde_json::Value;

pub fn run_from_path(path: Option<&Path>, layout: crate::layout::Layout) -> Result<(), String> {
    let frame = match path {
        Some(path) => {
            const MAX_SNAPSHOT_BYTES: u64 = 1024 * 1024;
            let metadata =
                fs::metadata(path).map_err(|error| format!("inspect snapshot: {error}"))?;
            if metadata.len() > MAX_SNAPSHOT_BYTES {
                return Err("snapshot exceeds the 1 MiB preview limit".to_owned());
            }
            let bytes = fs::read(path).map_err(|error| format!("read snapshot: {error}"))?;
            let value: Value = serde_json::from_slice(&bytes)
                .map_err(|error| format!("decode snapshot: {error}"))?;
            if value.get("title").is_some() {
                serde_json::from_value::<NativeFrame>(value)
                    .map_err(|error| format!("decode frame: {error}"))?
            } else {
                let providers = value.as_object().cloned().unwrap_or_default();
                NativeFrame::from_provider_values(&providers.into_iter().collect())
            }
        }
        None => NativeFrame::default(),
    };

    #[cfg(windows)]
    return win32::run(frame, path.is_none(), layout);

    #[cfg(not(windows))]
    {
        let _ = (frame, notch);
        Err("the native island preview is Windows-only".to_owned())
    }
}

#[cfg(windows)]
mod win32 {
    use super::NativeFrame;
    use crate::layout::Layout;
    use std::{cell::RefCell, ffi::c_void, ptr};

    type Hwnd = *mut c_void;
    type Hinstance = *mut c_void;
    type Hdc = *mut c_void;
    type Hbrush = *mut c_void;
    type Hgdobj = *mut c_void;
    type WndProc = unsafe extern "system" fn(Hwnd, u32, usize, isize) -> isize;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct WndClassW {
        style: u32,
        proc: Option<WndProc>,
        class_extra: i32,
        window_extra: i32,
        instance: Hinstance,
        icon: *mut c_void,
        cursor: *mut c_void,
        background: Hbrush,
        menu_name: *const u16,
        class_name: *const u16,
    }

    #[repr(C)]
    struct Msg {
        hwnd: Hwnd,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        point: Point,
        private: u32,
    }

    #[repr(C)]
    struct PaintStruct {
        dc: Hdc,
        erase: i32,
        paint: Rect,
        restore: i32,
        incremental: i32,
        reserved: [u8; 32],
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn RegisterClassW(class: *const WndClassW) -> u16;
        fn CreateWindowExW(
            ex_style: u32,
            class_name: *const u16,
            title: *const u16,
            style: u32,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            parent: Hwnd,
            menu: Hgdobj,
            instance: Hinstance,
            parameter: *mut c_void,
        ) -> Hwnd;
        fn DefWindowProcW(hwnd: Hwnd, message: u32, wparam: usize, lparam: isize) -> isize;
        fn GetMessageW(message: *mut Msg, hwnd: Hwnd, min: u32, max: u32) -> i32;
        fn TranslateMessage(message: *const Msg) -> i32;
        fn DispatchMessageW(message: *const Msg) -> isize;
        fn BeginPaint(hwnd: Hwnd, paint: *mut PaintStruct) -> Hdc;
        fn EndPaint(hwnd: Hwnd, paint: *const PaintStruct) -> i32;
        fn GetClientRect(hwnd: Hwnd, rect: *mut Rect) -> i32;
        fn InvalidateRect(hwnd: Hwnd, rect: *const Rect, erase: i32) -> i32;
        fn PostQuitMessage(exit_code: i32);
        fn DestroyWindow(hwnd: Hwnd) -> i32;
        fn SetCapture(hwnd: Hwnd) -> Hwnd;
        fn ReleaseCapture() -> i32;
        fn KillTimer(hwnd: Hwnd, id: usize) -> i32;
        fn SetTimer(hwnd: Hwnd, id: usize, ms: u32, callback: *const c_void) -> usize;
        fn ShowWindow(hwnd: Hwnd, command: i32) -> i32;
        fn UpdateWindow(hwnd: Hwnd) -> i32;
        fn SetLayeredWindowAttributes(hwnd: Hwnd, color_key: u32, alpha: u8, flags: u32) -> i32;
        fn GetModuleHandleW(name: *const u16) -> Hinstance;
        fn SetWindowPos(hwnd: Hwnd, after: Hwnd, x: i32, y: i32, w: i32, h: i32, flags: u32)
        -> i32;
        fn SetProcessDpiAwarenessContext(context: *mut c_void) -> i32;
    }

    #[link(name = "gdi32")]
    unsafe extern "system" {
        fn SetViewportOrgEx(dc: Hdc, x: i32, y: i32, old: *mut Point) -> i32;
        fn AngleArc(dc: Hdc, x: i32, y: i32, r: u32, start: f32, sweep: f32) -> i32;
        fn CreateSolidBrush(color: u32) -> Hbrush;
        fn CreatePen(style: i32, width: i32, color: u32) -> Hgdobj;
        fn CreateFontW(
            height: i32,
            width: i32,
            escapement: i32,
            orientation: i32,
            weight: i32,
            italic: u32,
            underline: u32,
            strike_out: u32,
            charset: u32,
            output_precision: u32,
            clip_precision: u32,
            quality: u32,
            pitch_and_family: u32,
            face: *const u16,
        ) -> Hgdobj;
        fn SelectObject(dc: Hdc, object: Hgdobj) -> Hgdobj;
        fn DeleteObject(object: Hgdobj) -> i32;
        fn SetBkMode(dc: Hdc, mode: i32) -> i32;
        fn SetTextColor(dc: Hdc, color: u32) -> u32;
        fn FillRect(dc: Hdc, rect: *const Rect, brush: Hbrush) -> i32;
        fn PolyBezierTo(dc: Hdc, points: *const Point, count: u32) -> i32;
        fn BeginPath(dc: Hdc) -> i32;
        fn EndPath(dc: Hdc) -> i32;
        fn FillPath(dc: Hdc) -> i32;
        fn MoveToEx(dc: Hdc, x: i32, y: i32, previous: *mut Point) -> i32;
        fn LineTo(dc: Hdc, x: i32, y: i32) -> i32;
        fn RoundRect(
            dc: Hdc,
            left: i32,
            top: i32,
            right: i32,
            bottom: i32,
            ellipse_width: i32,
            ellipse_height: i32,
        ) -> i32;
        fn DrawTextW(dc: Hdc, text: *const u16, count: i32, rect: *mut Rect, format: u32) -> i32;
    }

    const WM_PAINT: u32 = 0x000F;
    const WM_ERASEBKGND: u32 = 0x0014;
    const WM_DESTROY: u32 = 0x0002;
    const WM_NCHITTEST: u32 = 0x0084;
    const WM_RBUTTONUP: u32 = 0x0205;
    const HTCLIENT: isize = 1;
    const WS_POPUP: u32 = 0x8000_0000;
    const WS_EX_LAYERED: u32 = 0x0008_0000;
    const WS_EX_TOPMOST: u32 = 0x0000_0008;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_NOACTIVATE: u32 = 0x0800_0000;
    const SW_SHOWNOACTIVATE: i32 = 4;
    const LWA_COLORKEY: u32 = 1;
    const TRANSPARENT: i32 = 1;
    const PS_SOLID: i32 = 0;
    const DT_CENTER: u32 = 1;
    const DT_VCENTER: u32 = 4;
    const DT_SINGLELINE: u32 = 0x20;
    const DT_NOPREFIX: u32 = 0x800;
    const FW_SEMIBOLD: i32 = 600;
    const CLEAR_TYPE_QUALITY: u32 = 5;
    const DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2: isize = -4;

    struct State {
        seek: Option<f64>,
        live: bool,
        last_bounds: Option<island_native_core::NativeWindowPlacement>,
        panel: crate::panel::Panel,
        track: Option<crate::media::Track>,
        translation: i32,
        layout: Layout,
        fonts: Fonts,
        media: Option<crate::media::Media>,
        monitor: Option<crate::monitor::Monitor>,
        frame: NativeFrame,
        black: Hbrush,
        transparent: Hbrush,
    }
    struct Fonts {
        border: Hgdobj,
        title_font: Hgdobj,
        detail_font: Hgdobj,
        icon: Hgdobj,
        heading: Hgdobj,
    }

    impl Fonts {
        unsafe fn new(dpi: u32, height: u32, notch: bool) -> Self {
            unsafe {
                let face = wide("Segoe UI");
                let dpi = dpi as f64 / 96.;
                let scale = dpi.min(height as f64 / if notch { 32. } else { 20. });
                let font = |size: f64, weight| {
                    CreateFontW(
                        (-size * scale).round() as i32,
                        0,
                        0,
                        0,
                        weight,
                        0,
                        0,
                        0,
                        1,
                        0,
                        0,
                        CLEAR_TYPE_QUALITY,
                        0,
                        face.as_ptr(),
                    )
                };
                Self {
                    border: CreatePen(PS_SOLID, dpi.round().max(1.) as i32, 0x00292929),
                    title_font: font(14., FW_SEMIBOLD),
                    detail_font: font(11., 400),
                    heading: font(22., FW_SEMIBOLD),
                    icon: CreateFontW(
                        (-29. * dpi).round() as i32,
                        0,
                        0,
                        0,
                        400,
                        0,
                        0,
                        0,
                        1,
                        0,
                        0,
                        CLEAR_TYPE_QUALITY,
                        0,
                        wide("Segoe MDL2 Assets").as_ptr(),
                    ),
                }
            }
        }
    }
    impl Drop for Fonts {
        fn drop(&mut self) {
            unsafe {
                DeleteObject(self.icon);
                DeleteObject(self.heading);
                DeleteObject(self.title_font);
                DeleteObject(self.detail_font);
                DeleteObject(self.border);
            }
        }
    }
    thread_local! {static STATE:RefCell<Option<State>>=const{RefCell::new(None)};}
    fn power_frame() -> NativeFrame {
        match crate::battery::read() {
            Some((plugged, percent)) => NativeFrame {
                title: format!("{percent}%"),
                detail: if plugged { "AC power" } else { "Battery" }.into(),
                accent_rgb: if plugged {
                    0x30D158
                } else if percent <= 10 {
                    0xFF453A
                } else if percent <= 20 {
                    0xFF9F0A
                } else {
                    0xFFFFFF
                },
            },
            None => NativeFrame {
                title: "Island for Windows".into(),
                detail: String::new(),
                accent_rgb: 0xFFFFFF,
            },
        }
    }
    pub fn run(frame: NativeFrame, live: bool, layout: Layout) -> Result<(), String> {
        unsafe {
            let _ = SetProcessDpiAwarenessContext(
                DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 as *mut c_void,
            );
            let instance = GetModuleHandleW(ptr::null());
            if instance.is_null() {
                return Err("GetModuleHandleW failed".to_owned());
            }

            let class_name = wide("IslandNativeCompactProof");
            let class = WndClassW {
                style: 0x0002 | 0x0001,
                proc: Some(window_proc),
                class_extra: 0,
                window_extra: 0,
                instance,
                icon: ptr::null_mut(),
                cursor: ptr::null_mut(),
                background: ptr::null_mut(),
                menu_name: ptr::null(),
                class_name: class_name.as_ptr(),
            };
            if RegisterClassW(&class) == 0 {
                return Err("RegisterClassW failed".to_owned());
            }

            let (p, dpi) = layout.resolve().ok_or("No valid display")?;
            let title = wide("Island native compact proof");
            let hwnd = CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class_name.as_ptr(),
                title.as_ptr(),
                WS_POPUP,
                p.left,
                p.top,
                p.width as i32,
                p.height as i32,
                ptr::null_mut(),
                ptr::null_mut(),
                instance,
                ptr::null_mut(),
            );
            if hwnd.is_null() {
                return Err("CreateWindowExW failed".into());
            }
            let state = State {
                seek: None,
                live,
                last_bounds: Some(p),
                panel: crate::panel::Panel::new(layout, p, dpi),
                track: None,
                translation: 0,
                layout,
                fonts: Fonts::new(dpi, p.height, layout.notch),
                monitor: if live && layout.monitor {
                    crate::monitor::Monitor::new()
                } else {
                    None
                },
                media: (live && !layout.disable_music)
                    .then(|| crate::media::Media::start(hwnd as isize)),
                frame: if live { power_frame() } else { frame },
                black: CreateSolidBrush(0),
                transparent: CreateSolidBrush(0x00FF00FF),
            };
            if state.monitor.is_some() {
                SetTimer(hwnd, 1, 1000, ptr::null());
            }
            STATE.with(|cell| *cell.borrow_mut() = Some(state));
            let _ = SetLayeredWindowAttributes(hwnd, 0x00FF_00FF, 255, LWA_COLORKEY);
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            let _ = UpdateWindow(hwnd);

            let mut motion = if layout.avoidance {
                Some(
                    crate::motion::Motion::register(
                        windows::Win32::Foundation::HWND(hwnd),
                        layout,
                        p,
                        dpi,
                    )
                    .map_err(|e| e.to_string())?,
                )
            } else {
                None
            };
            let mut message = Msg {
                hwnd: ptr::null_mut(),
                message: 0,
                wparam: 0,
                lparam: 0,
                time: 0,
                point: Point::default(),
                private: 0,
            };
            loop {
                let result = GetMessageW(&mut message, ptr::null_mut(), 0, 0);
                if result <= 0 {
                    break;
                }
                let _ = TranslateMessage(&message);
                let _ = DispatchMessageW(&message);
                if message.hwnd == hwnd
                    && let Some(motion) = &mut motion
                {
                    motion.message(message.message, message.wparam);
                }
            }
            let state = STATE.with(|cell| cell.borrow_mut().take());
            if let Some(state) = state {
                let _ = DeleteObject(state.black);
                let _ = DeleteObject(state.transparent);
            }
        }
        Ok(())
    }

    pub(crate) fn panel_active() -> bool {
        STATE.with(|cell| cell.borrow().as_ref().is_some_and(|s| s.panel.active()))
    }
    unsafe fn redraw_panel(hwnd: Hwnd, failed: bool, tick: bool) {
        unsafe {
            let frame = STATE.with(|cell| {
                let mut state = cell.borrow_mut();
                let s = state.as_mut()?;
                let panel = &mut s.panel;
                if tick {
                    panel.pending = false;
                }
                let (p, moving) = panel.step(failed);
                let request = moving && !panel.pending;
                panel.pending |= request;
                Some((p, request, s.last_bounds != Some(p)))
            });
            if let Some((p, request, changed)) = frame {
                if changed
                    && SetWindowPos(
                        hwnd,
                        ptr::null_mut(),
                        p.left,
                        p.top,
                        p.width as i32,
                        p.height as i32,
                        0x0014,
                    ) != 0
                {
                    STATE.with(|cell| {
                        if let Some(state) = cell.borrow_mut().as_mut() {
                            state.last_bounds = Some(p);
                        }
                    });
                    InvalidateRect(hwnd, ptr::null(), 0);
                }
                if request {
                    crate::motion::schedule_frame(
                        windows::Win32::Foundation::HWND(hwnd),
                        crate::panel::FRAME,
                    );
                }
            }
        }
    }
    pub(crate) fn translate_content(hwnd: Hwnd, dy: i32) {
        let changed = STATE.with(|cell| {
            cell.borrow_mut()
                .as_mut()
                .is_some_and(|s| std::mem::replace(&mut s.translation, dy) != dy)
        });
        if changed {
            unsafe {
                InvalidateRect(hwnd, ptr::null(), 0);
            }
        }
    }
    unsafe extern "system" fn window_proc(
        hwnd: Hwnd,
        message: u32,
        wparam: usize,
        lparam: isize,
    ) -> isize {
        // SAFETY: This callback receives Win32-owned handles and executes on
        // the UI thread that created the preview window.
        unsafe {
            match message {
                crate::panel::FRAME => {
                    redraw_panel(hwnd, wparam != 0, true);
                    0
                }
                0x0113 if wparam == 3 => {
                    let active = STATE.with(|cell| {
                        cell.borrow().as_ref().is_some_and(|s| {
                            s.panel.open
                                && s.track.as_ref().is_some_and(|t| {
                                    t.playing
                                        && t.progress
                                            .as_ref()
                                            .is_some_and(|p| p.current(true) < p.duration)
                                })
                        })
                    });
                    if !active {
                        KillTimer(hwnd, 3);
                    }
                    InvalidateRect(hwnd, ptr::null(), 0);
                    0
                }
                0x0215 | 0x001F => {
                    STATE.with(|cell| {
                        if let Some(s) = cell.borrow_mut().as_mut() {
                            s.seek = None;
                        }
                    });
                    0
                }
                0x0201 | 0x0200 => {
                    let mut r = Rect::default();
                    GetClientRect(hwnd, &mut r);
                    let x = lparam as i16 as i32;
                    let y = (lparam >> 16) as i16 as i32;
                    let changed = STATE.with(|cell| {
                        let mut state = cell.borrow_mut();
                        let Some(s) = state.as_mut() else {
                            return false;
                        };
                        if message == 0x0200 && s.seek.is_none() {
                            return false;
                        }
                        let g = s.panel.geometry(r.right, r.bottom);
                        let (left, right, cy) = g.bar(r.right, r.bottom);
                        if message == 0x0201
                            && !(s.panel.open
                                && g.visible
                                && x >= left
                                && x <= right
                                && (y - cy).abs() <= (10. * g.scale) as i32
                                && s.track
                                    .as_ref()
                                    .and_then(|t| t.progress.as_ref())
                                    .is_some_and(|p| p.seek))
                        {
                            return false;
                        }
                        s.seek = Some(g.fraction(r.right, r.bottom, x));
                        true
                    });
                    if changed {
                        if message == 0x0201 {
                            SetCapture(hwnd);
                        }
                        InvalidateRect(hwnd, ptr::null(), 0);
                    }
                    0
                }
                0x0202 => {
                    let mut rect = Rect::default();
                    GetClientRect(hwnd, &mut rect);
                    let x = lparam as i16 as i32;
                    let y = (lparam >> 16) as i16 as i32;
                    let mut release = false;
                    let toggle = STATE.with(|cell| {
                        let mut slot = cell.borrow_mut();
                        let Some(s) = slot.as_mut() else { return false };
                        let g = s.panel.geometry(rect.right, rect.bottom);
                        if s.seek.take().is_some() {
                            release = true;
                            if let Some(track) = &s.track {
                                track.seek(g.fraction(rect.right, rect.bottom, x));
                            }
                            return false;
                        }
                        if s.panel.open
                            && g.visible
                            && let Some(track) = &s.track
                            && let Some(button) = g.hit(rect.right, rect.bottom, x, y)
                        {
                            track.command(button);
                            return false;
                        }
                        s.panel.toggle();
                        if let Some(m) = &s.media {
                            m.expand(s.panel.open);
                        }
                        if !s.panel.open {
                            KillTimer(hwnd, 3);
                        }
                        true
                    });
                    if release {
                        ReleaseCapture();
                    }
                    if toggle {
                        redraw_panel(hwnd, false, false);
                    }
                    0
                }
                0x02E0 | 0x007E => {
                    let layout = STATE.with(|cell| cell.borrow().as_ref().map(|s| s.layout));
                    if let Some(layout) = layout
                        && let Some((p, dpi)) = layout.resolve()
                    {
                        STATE.with(|cell| {
                            if let Some(state) = cell.borrow_mut().as_mut() {
                                state.fonts = Fonts::new(dpi, p.height, layout.notch);
                                let open = state.panel.open;
                                state.last_bounds = None;
                                state.panel = crate::panel::Panel::new(layout, p, dpi);
                                state.panel.set(open, true);
                            }
                        });
                        redraw_panel(hwnd, false, false);
                        if layout.avoidance {
                            let _ = windows::Win32::UI::WindowsAndMessaging::PostMessageW(
                                Some(windows::Win32::Foundation::HWND(hwnd)),
                                crate::motion::REFLOW,
                                Default::default(),
                                Default::default(),
                            );
                        }
                    }
                    0
                }
                // PBT_APMPOWERSTATUSCHANGE and PBT_APMRESUMEAUTOMATIC.
                crate::media::UPDATE | 0x0218
                    if message == crate::media::UPDATE || matches!(wparam, 0x000A | 0x0012) =>
                {
                    let mut release = false;
                    if STATE.with(|cell| {
                        let mut state = cell.borrow_mut();
                        let Some(state) = state.as_mut() else {
                            return false;
                        };
                        let media = state.media.as_ref();
                        if !state.live || (media.is_none() && message != 0x0218) {
                            return false;
                        }
                        if message == 0x0218
                            && wparam == 0x0012
                            && let Some(media) = media
                        {
                            media.refresh();
                        }
                        let track = media.and_then(|m| m.track());
                        let next = track
                            .as_ref()
                            .filter(|t| t.playing)
                            .map(|t| t.frame.clone())
                            .unwrap_or_else(power_frame);
                        if state.seek.is_some()
                            && !state
                                .track
                                .as_ref()
                                .zip(track.as_ref())
                                .is_some_and(|(old, new)| old.same_item(new))
                        {
                            release = true;
                            state.seek = None;
                        }
                        if state.panel.open
                            && track
                                .as_ref()
                                .is_some_and(|t| t.playing && t.progress.is_some())
                        {
                            SetTimer(hwnd, 3, 1000, ptr::null());
                        } else {
                            KillTimer(hwnd, 3);
                        }
                        let previous = std::mem::replace(&mut state.track, track);
                        if next == state.frame && previous == state.track {
                            return false;
                        }
                        state.frame = next;
                        true
                    }) {
                        InvalidateRect(hwnd, ptr::null(), 0);
                    }
                    if release {
                        ReleaseCapture();
                    }
                    1
                }
                0x0113 if wparam == 1 => {
                    let changed = STATE.with(|cell| {
                        cell.borrow_mut()
                            .as_mut()
                            .and_then(|s| s.monitor.as_mut())
                            .is_some_and(crate::monitor::Monitor::sample)
                    });
                    if changed {
                        InvalidateRect(hwnd, ptr::null(), 0);
                    }
                    0
                }
                WM_ERASEBKGND => 1,
                WM_NCHITTEST => HTCLIENT,
                WM_PAINT => {
                    let mut paint = PaintStruct {
                        dc: ptr::null_mut(),
                        erase: 0,
                        paint: Rect::default(),
                        restore: 0,
                        incremental: 0,
                        reserved: [0; 32],
                    };
                    let dc = BeginPaint(hwnd, &mut paint);
                    let mut rect = Rect::default();
                    let _ = GetClientRect(hwnd, &mut rect);
                    let snapshot = STATE.with(|cell| {
                        cell.borrow().as_ref().map(|state| {
                            (
                                state.monitor.as_ref().and_then(|m| m.value),
                                state.layout.notch,
                                state.panel.geometry(rect.right, rect.bottom),
                                state.black,
                                state.transparent,
                                state.fonts.border,
                                state.fonts.title_font,
                                state.fonts.detail_font,
                                state.frame.title.clone(),
                                state.frame.detail.clone(),
                                state.frame.accent_rgb,
                            )
                        })
                    });
                    if let Some((
                        monitor,
                        notch,
                        geometry,
                        black,
                        transparent,
                        border,
                        title_font,
                        detail_font,
                        title,
                        detail,
                        accent_rgb,
                    )) = snapshot
                    {
                        let _ = FillRect(dc, &rect, transparent);
                        let dy =
                            STATE.with(|cell| cell.borrow().as_ref().map_or(0, |s| s.translation));
                        if dy != 0 {
                            SetViewportOrgEx(dc, 0, dy, ptr::null_mut());
                        }
                        let old_brush = SelectObject(dc, black);
                        let old_pen = SelectObject(dc, border);
                        let diameter = (rect.bottom - rect.top).max(1);
                        if notch {
                            let w = rect.right;
                            let h = rect.bottom;
                            let ear = geometry.ear;
                            let r = geometry.radius;
                            let curve = |coords: [(i32, i32); 3]| {
                                let points = coords.map(|(x, y)| Point { x, y });
                                PolyBezierTo(dc, points.as_ptr(), 3)
                            };
                            // Cubic approximation of four quarter circles. The top
                            // two are concave and meet the screen edge tangentially.
                            let a = (ear * 5523 + 5000) / 10000;
                            let b = (r * 5523 + 5000) / 10000;
                            BeginPath(dc);
                            MoveToEx(dc, 0, 0, ptr::null_mut());
                            curve([(a, 0), (ear, ear - a), (ear, ear)]);
                            LineTo(dc, ear, h - r);
                            curve([(ear, h - r + b), (ear + r - b, h), (ear + r, h)]);
                            LineTo(dc, w - ear - r, h);
                            curve([(w - ear - r + b, h), (w - ear, h - r + b), (w - ear, h - r)]);
                            LineTo(dc, w - ear, ear);
                            curve([(w - ear, ear - a), (w - a, 0), (w, 0)]);
                            LineTo(dc, 0, 0);
                            EndPath(dc);
                            FillPath(dc);
                            rect.left += ear;
                            rect.right -= ear;
                        } else {
                            let _ = RoundRect(
                                dc,
                                rect.left,
                                rect.top,
                                rect.right,
                                rect.bottom,
                                geometry.radius * 2,
                                geometry.radius * 2,
                            );
                        }
                        let _ = SelectObject(dc, old_pen);
                        let _ = SelectObject(dc, old_brush);
                        let _ = SetBkMode(dc, TRANSPARENT);

                        if geometry.visible {
                            STATE.with(|cell| {
                                let slot = cell.borrow();
                                let Some(s) = slot.as_ref() else { return };
                                let track = s.track.as_ref();
                                let frame = track.map(|t| &t.frame).unwrap_or(&s.frame);
                                let w = rect.left + rect.right;
                                let h = rect.bottom;
                                let label =
                                    |text: &str, font: Hgdobj, color: u32, mut area: Rect| {
                                        let old = SelectObject(dc, font);
                                        SetTextColor(dc, rgb_to_colorref(color));
                                        DrawTextW(
                                            dc,
                                            wide(text).as_ptr(),
                                            -1,
                                            &mut area,
                                            DT_CENTER
                                                | DT_VCENTER
                                                | DT_SINGLELINE
                                                | DT_NOPREFIX
                                                | 0x8000,
                                        );
                                        SelectObject(dc, old);
                                    };
                                let pad = (18. * geometry.scale) as i32;
                                let mid = if track.is_some() { h * 27 / 100 } else { h / 2 };
                                let line = ((32. * geometry.scale) as i32).min(h / 4);
                                let mut left = rect.left + pad;
                                let right = rect.right - pad;
                                if let Some(cover) = track.and_then(|t| t.cover.as_ref()) {
                                    let side = (h * 36 / 100).min((right - left) / 4);
                                    if side > 0 {
                                        cover.draw(
                                            windows::Win32::Graphics::Gdi::HDC(dc),
                                            left,
                                            mid,
                                            side,
                                        );
                                        left += side + pad / 2;
                                    }
                                }
                                let baseline = if frame.detail.is_empty() {
                                    mid + line / 2
                                } else {
                                    mid
                                };
                                label(
                                    &frame.title,
                                    s.fonts.heading,
                                    0xffffff,
                                    Rect {
                                        left,
                                        right,
                                        top: baseline - line,
                                        bottom: baseline,
                                    },
                                );
                                if !frame.detail.is_empty() {
                                    label(
                                        &frame.detail,
                                        title_font,
                                        0x999999,
                                        Rect {
                                            left,
                                            right,
                                            top: baseline,
                                            bottom: baseline + line * 3 / 4,
                                        },
                                    );
                                }
                                if let Some(track) = track {
                                    if let Some(progress) = &track.progress {
                                        let (l, r, y) = geometry.bar(w, h);
                                        let fraction = s.seek.unwrap_or_else(|| {
                                            progress.current(track.playing) as f64
                                                / progress.duration as f64
                                        });
                                        let current = (progress.duration as f64 * fraction) as u64;
                                        let line_width =
                                            (geometry.scale * 3.).round().max(1.) as i32;
                                        let bar = |end: i32, color| {
                                            let pen = CreatePen(PS_SOLID, line_width, color);
                                            let old = SelectObject(dc, pen);
                                            MoveToEx(dc, l, y, ptr::null_mut());
                                            LineTo(dc, end, y);
                                            SelectObject(dc, old);
                                            DeleteObject(pen);
                                        };
                                        bar(r, 0x363636);
                                        bar(
                                            l + ((r - l) as f64 * fraction).round() as i32,
                                            0xeeeeee,
                                        );
                                        let time = |ms: u64| {
                                            format!("{}:{:02}", ms / 60000, ms / 1000 % 60)
                                        };
                                        let tw = ((52. * geometry.scale) as i32).min((r - l) / 2);
                                        let area = |x| Rect {
                                            left: x,
                                            right: x + tw,
                                            top: y + line_width,
                                            bottom: y + line_width + (15. * geometry.scale) as i32,
                                        };
                                        label(&time(current), detail_font, 0xaaaaaa, area(l));
                                        label(
                                            &time(progress.duration),
                                            detail_font,
                                            0xaaaaaa,
                                            area(r - tw),
                                        );
                                    }
                                    for (i, code) in [
                                        0xe892,
                                        if track.playing { 0xe769 } else { 0xe768 },
                                        0xe893,
                                    ]
                                    .into_iter()
                                    .enumerate()
                                    {
                                        let (x, y, r) = geometry.button(w, h, i);
                                        let glyph =
                                            char::from_u32(code).unwrap_or_default().to_string();
                                        label(
                                            &glyph,
                                            s.fonts.icon,
                                            if track.enabled[i] { 0xffffff } else { 0x606060 },
                                            Rect {
                                                left: x - r,
                                                top: y - r,
                                                right: x + r,
                                                bottom: y + r,
                                            },
                                        );
                                    }
                                }
                            });
                        } else {
                            let inset = (diameter / 2).min(rect.right / 4);
                            rect.left += inset;
                            if let Some((cpu, memory)) = monitor {
                                let size = diameter.min((rect.right - 2 * inset) / 2);
                                let x = rect.left + size / 2;
                                let y = diameter / 2;
                                let scale = |n: i32| (n * size + 19) / 38;
                                let radius = scale(15);
                                let ring = |color, width, r: i32, sweep| {
                                    let pen = CreatePen(PS_SOLID, width, color);
                                    let old = SelectObject(dc, pen);
                                    MoveToEx(dc, x, y - r, ptr::null_mut());
                                    AngleArc(dc, x, y, r as u32, 90., sweep);
                                    SelectObject(dc, old);
                                    DeleteObject(pen);
                                };
                                ring(0x001F1F1F, scale(3).max(1), radius, -360.);
                                if cpu > 0 {
                                    ring(
                                        rgb_to_colorref(crate::monitor::color(cpu)),
                                        scale(3).max(1),
                                        radius,
                                        -3.6 * cpu as f32,
                                    );
                                }
                                if let Some(mem) = memory {
                                    let dot = |r: i32, color| {
                                        let pen = CreatePen(PS_SOLID, 2 * r, color);
                                        let old = SelectObject(dc, pen);
                                        let d = size / 4;
                                        MoveToEx(dc, x + d, y + d, ptr::null_mut());
                                        LineTo(dc, x + d + 1, y + d);
                                        SelectObject(dc, old);
                                        DeleteObject(pen);
                                    };
                                    dot(scale(5).max(2), 0);
                                    dot(
                                        scale(4).max(1),
                                        rgb_to_colorref(crate::monitor::color(mem)),
                                    );
                                }
                                let font = CreateFontW(
                                    -scale(if cpu == 100 { 10 } else { 11 }),
                                    0,
                                    0,
                                    0,
                                    700,
                                    0,
                                    0,
                                    0,
                                    1,
                                    0,
                                    0,
                                    CLEAR_TYPE_QUALITY,
                                    0,
                                    wide("Segoe UI").as_ptr(),
                                );
                                let old = SelectObject(dc, font);
                                SetTextColor(dc, 0xffffff);
                                let mut box_rect = Rect {
                                    left: x - radius,
                                    top: y - radius,
                                    right: x + radius,
                                    bottom: y + radius,
                                };
                                DrawTextW(
                                    dc,
                                    wide(&cpu.to_string()).as_ptr(),
                                    -1,
                                    &mut box_rect,
                                    DT_SINGLELINE | DT_VCENTER | DT_CENTER,
                                );
                                SelectObject(dc, old);
                                DeleteObject(font);
                                rect.left += size;
                            }
                            rect.right -= inset;
                            STATE.with(|cell| {
                                let state = cell.borrow();
                                if let Some(cover) = state
                                    .as_ref()
                                    .and_then(|s| s.track.as_ref())
                                    .and_then(|t| t.cover.as_ref())
                                {
                                    let side = (diameter * 3 / 4).min((rect.right - rect.left) / 3);
                                    if side > 0 {
                                        cover.draw(
                                            windows::Win32::Graphics::Gdi::HDC(dc),
                                            rect.left,
                                            diameter / 2,
                                            side,
                                        );
                                        rect.left += side + side / 4;
                                    }
                                }
                            });
                            let title = if !notch && !detail.is_empty() {
                                format!("{title} · {detail}")
                            } else {
                                title
                            };
                            let mut title_rect = rect;
                            let mut detail_rect = rect;
                            let has_detail = notch && !detail.is_empty();
                            if has_detail {
                                title_rect.bottom = rect.top + (rect.bottom - rect.top) * 3 / 5;
                                detail_rect.top = title_rect.bottom - 2;
                            }
                            let old_font = SelectObject(dc, title_font);
                            let _ = SetTextColor(dc, rgb_to_colorref(accent_rgb));
                            let title_text = wide(&title);
                            let _ = DrawTextW(
                                dc,
                                title_text.as_ptr(),
                                -1,
                                &mut title_rect,
                                DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | 0x8000,
                            );
                            if has_detail {
                                let _ = SelectObject(dc, detail_font);
                                let _ = SetTextColor(dc, 0x009A_9CA9);
                                let detail_text = wide(&detail);
                                let _ = DrawTextW(
                                    dc,
                                    detail_text.as_ptr(),
                                    -1,
                                    &mut detail_rect,
                                    DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | 0x8000,
                                );
                            }
                            let _ = SelectObject(dc, old_font);
                        }
                    }
                    let _ = EndPaint(hwnd, &paint);
                    0
                }
                WM_DESTROY => {
                    PostQuitMessage(0);
                    0
                }
                WM_RBUTTONUP => {
                    let _ = DestroyWindow(hwnd);
                    0
                }
                _ => DefWindowProcW(hwnd, message, wparam, lparam),
            }
        }
    }

    fn rgb_to_colorref(rgb: u32) -> u32 {
        ((rgb & 0x0000_00FF) << 16) | (rgb & 0x0000_FF00) | ((rgb & 0x00FF_0000) >> 16)
    }

    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(Some(0)).collect()
    }
}
