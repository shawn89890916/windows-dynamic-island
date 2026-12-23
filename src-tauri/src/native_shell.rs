//! Standalone Win32 proof of concept for the WebView-free compact island.
//!
//! This binary is deliberately opt-in. It does not initialize Tauri, create a
//! WebView, or read the user's stable profile. Its input is a small projected
//! provider snapshot, so renderer work can be evaluated independently while
//! provider adapters are migrated in later phases.

use std::{fs, path::Path};

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct NativeFrame {
    #[serde(default = "default_title")]
    pub title: String,
    #[serde(default)]
    pub detail: String,
    #[serde(default = "default_accent")]
    pub accent_rgb: u32,
}

fn default_title() -> String {
    "Island for Windows".to_owned()
}

fn default_accent() -> u32 {
    0x00D6B7FF
}

impl Default for NativeFrame {
    fn default() -> Self {
        Self {
            title: default_title(),
            detail: "Native compact preview".to_owned(),
            accent_rgb: default_accent(),
        }
    }
}

pub fn run_from_path(path: Option<&Path>) -> Result<(), String> {
    let frame = match path {
        Some(path) => {
            let bytes = fs::read(path).map_err(|error| format!("read snapshot: {error}"))?;
            serde_json::from_slice::<NativeFrame>(&bytes)
                .map_err(|error| format!("decode snapshot: {error}"))?
        }
        None => NativeFrame::default(),
    };

    #[cfg(windows)]
    return win32::run(frame);

    #[cfg(not(windows))]
    {
        let _ = frame;
        Err("the native island preview is Windows-only".to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::NativeFrame;

    #[test]
    fn projected_snapshot_defaults_keep_the_compact_preview_runnable() {
        let frame: NativeFrame = serde_json::from_str("{\"title\":\"Music\"}").unwrap();
        assert_eq!(frame.title, "Music");
        assert!(frame.detail.is_empty());
        assert_eq!(frame.accent_rgb, 0x00D6B7FF);
    }
}

#[cfg(windows)]
mod win32 {
    use super::NativeFrame;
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
        fn ShowWindow(hwnd: Hwnd, command: i32) -> i32;
        fn UpdateWindow(hwnd: Hwnd) -> i32;
        fn SetLayeredWindowAttributes(hwnd: Hwnd, color_key: u32, alpha: u8, flags: u32) -> i32;
        fn GetModuleHandleW(name: *const u16) -> Hinstance;
        fn GetSystemMetrics(index: i32) -> i32;
        fn GetDpiForSystem() -> u32;
        fn SetProcessDpiAwarenessContext(context: *mut c_void) -> i32;
    }

    #[link(name = "gdi32")]
    unsafe extern "system" {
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
        frame: NativeFrame,
        black: Hbrush,
        transparent: Hbrush,
        border: Hgdobj,
        title_font: Hgdobj,
        detail_font: Hgdobj,
    }

    // A Win32 window procedure is called on the thread that owns the window.
    // Keeping GDI handles in thread-local state avoids asserting that raw
    // handles are safe to share between arbitrary threads.
    thread_local! {
        static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
    }

    pub fn run(frame: NativeFrame) -> Result<(), String> {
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

            let dpi = GetDpiForSystem().max(96) as f64 / 96.0;
            let width = (520.0 * dpi).round() as i32;
            let height = (64.0 * dpi).round() as i32;
            let x = (GetSystemMetrics(0) - width) / 2;
            let y = (12.0 * dpi).round() as i32;
            let title = wide("Island native compact proof");
            let hwnd = CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class_name.as_ptr(),
                title.as_ptr(),
                WS_POPUP,
                x,
                y,
                width,
                height,
                ptr::null_mut(),
                ptr::null_mut(),
                instance,
                ptr::null_mut(),
            );
            if hwnd.is_null() {
                return Err("CreateWindowExW failed".to_owned());
            }

            let face = wide("Segoe UI");
            let detail_face = wide("Segoe UI");
            let state = State {
                frame,
                black: CreateSolidBrush(0),
                transparent: CreateSolidBrush(0x00FF_00FF),
                border: CreatePen(PS_SOLID, dpi.max(1.0).round() as i32, 0x0029_2929),
                title_font: CreateFontW(
                    (-20.0 * dpi).round() as i32,
                    0,
                    0,
                    0,
                    FW_SEMIBOLD,
                    0,
                    0,
                    0,
                    1,
                    0,
                    0,
                    CLEAR_TYPE_QUALITY,
                    0,
                    face.as_ptr(),
                ),
                detail_font: CreateFontW(
                    (-12.0 * dpi).round() as i32,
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
                    detail_face.as_ptr(),
                ),
            };
            STATE.with(|cell| *cell.borrow_mut() = Some(state));
            let _ = SetLayeredWindowAttributes(hwnd, 0x00FF_00FF, 255, LWA_COLORKEY);
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            let _ = UpdateWindow(hwnd);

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
            }
            let state = STATE.with(|cell| cell.borrow_mut().take());
            if let Some(state) = state {
                let _ = DeleteObject(state.black);
                let _ = DeleteObject(state.transparent);
                let _ = DeleteObject(state.border);
                let _ = DeleteObject(state.title_font);
                let _ = DeleteObject(state.detail_font);
            }
        }
        Ok(())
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
                                state.black,
                                state.transparent,
                                state.border,
                                state.title_font,
                                state.detail_font,
                                state.frame.title.clone(),
                                state.frame.detail.clone(),
                                state.frame.accent_rgb,
                            )
                        })
                    });
                    if let Some((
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
                        let old_brush = SelectObject(dc, black);
                        let old_pen = SelectObject(dc, border);
                        let diameter = (rect.bottom - rect.top).max(1);
                        let _ = RoundRect(
                            dc,
                            rect.left,
                            rect.top,
                            rect.right,
                            rect.bottom,
                            diameter,
                            diameter,
                        );
                        let _ = SelectObject(dc, old_pen);
                        let _ = SelectObject(dc, old_brush);
                        let _ = SetBkMode(dc, TRANSPARENT);

                        let mut title_rect = rect;
                        let mut detail_rect = rect;
                        let has_detail = !detail.is_empty();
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
                            DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX,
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
                                DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX,
                            );
                        }
                        let _ = SelectObject(dc, old_font);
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
