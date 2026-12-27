use crate::layout::Layout;
use island_native_core::{
    NativeWindowPlacement,
    animation::{Axis, Transition},
    avoidance::{
        Avoidance, Bounds, Input, cursor_in_band, entered_bounds_from_side, top_band_bounds,
    },
};
use std::time::Instant;
use windows::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow},
    UI::{
        Input::{
            KeyboardAndMouse::GetAsyncKeyState, RAWINPUTDEVICE, RIDEV_INPUTSINK, RIDEV_REMOVE,
            RegisterRawInputDevices,
        },
        WindowsAndMessaging::*,
    },
};
pub const REFLOW: u32 = WM_APP + 3;
const TICK: u32 = WM_APP + 2;
const RESTORE: usize = 2;
#[link(name = "dwmapi")]
unsafe extern "system" {
    fn DwmFlush() -> i32;
}
pub struct Motion {
    hwnd: HWND,
    layout: Layout,
    rest: NativeWindowPlacement,
    dpi: u32,
    engine: Avoidance,
    prev: Option<(f64, f64)>,
    y: Axis,
    last: Instant,
    start: Instant,
    pending: bool,
    timer: bool,
}
impl Motion {
    pub fn register(
        hwnd: HWND,
        layout: Layout,
        rest: NativeWindowPlacement,
        dpi: u32,
    ) -> windows::core::Result<Self> {
        let mouse = RAWINPUTDEVICE {
            usUsagePage: 1,
            usUsage: 2,
            dwFlags: RIDEV_INPUTSINK,
            hwndTarget: hwnd,
        };
        unsafe {
            RegisterRawInputDevices(&[mouse], std::mem::size_of::<RAWINPUTDEVICE>() as u32)?;
        }
        let now = Instant::now();
        Ok(Self {
            hwnd,
            layout,
            rest,
            dpi,
            engine: Default::default(),
            prev: None,
            y: Axis::resting(0.),
            last: now,
            start: now,
            pending: false,
            timer: false,
        })
    }
    pub fn message(&mut self, msg: u32, param: usize) {
        match msg {
            WM_INPUT => self.pointer(),
            WM_TIMER if param == RESTORE => {
                self.cancel_timer();
                self.pointer();
            }
            REFLOW => {
                if let Some((p, dpi)) = self.layout.resolve() {
                    self.rest = p;
                    self.dpi = dpi;
                    self.prev = None;
                    self.engine = Default::default();
                    self.y = Axis::resting(0.);
                    self.draw();
                }
            }
            TICK => {
                self.pending = false;
                if param != 0 {
                    self.y = Axis::resting(if self.engine.is_hidden() {
                        -(self.rest.height as f64)
                    } else {
                        0.
                    });
                }
                self.draw();
            }
            _ => {}
        }
    }
    fn cancel_timer(&mut self) {
        if self.timer {
            unsafe {
                let _ = KillTimer(Some(self.hwnd), RESTORE);
            }
            self.timer = false;
        }
    }
    fn pointer(&mut self) {
        if crate::native_shell::panel_active() {
            self.prev = None;
            return;
        }
        let mut point = POINT::default();
        if unsafe { GetCursorPos(&mut point) }.is_err() {
            return;
        }
        let current = Some((point.x as f64, point.y as f64));
        let prev = std::mem::replace(&mut self.prev, current);
        let p = self.rest;
        let bounds = Bounds {
            left: p.left as f64,
            top: p.top as f64,
            right: p.left as f64 + p.width as f64,
            bottom: p.top as f64 + p.height as f64,
        };
        let over = cursor_in_band(Some(bounds), current);
        let hidden = self.engine.is_hidden();
        if !over && !hidden {
            return;
        }
        let down = [1, 2, 4]
            .iter()
            .any(|key| unsafe { GetAsyncKeyState(*key) } < 0);
        let band = self.band(bounds);
        let in_top = cursor_in_band(band, current);
        let now = self.start.elapsed().as_millis() as u64;
        let next = self.engine.update(Input {
            now,
            over_group: over,
            in_top_region: in_top,
            entered_from_side: entered_bounds_from_side(&[bounds], prev, current),
            auto: !down && band.is_some_and(|b| b.intersects(bounds)),
            held: false,
            mouse_down: down,
            blocked: false,
            reveal: false,
            restore_delay: self.layout.delay.unwrap_or(500) as u64,
        });
        if next && !over && !in_top && !down {
            if !self.timer {
                self.timer = unsafe {
                    SetTimer(
                        Some(self.hwnd),
                        RESTORE,
                        self.layout.delay.unwrap_or(500),
                        None,
                    )
                } != 0;
            }
        } else {
            self.cancel_timer();
        }
        if next == hidden {
            return;
        }
        let mut effects = windows::core::BOOL::default();
        let reduced = unsafe {
            SystemParametersInfoW(
                SPI_GETCLIENTAREAANIMATION,
                0,
                Some((&mut effects as *mut windows::core::BOOL).cast()),
                SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            )
        }
        .is_ok()
            && !effects.as_bool();
        self.last = Instant::now();
        self.y.retarget(
            if next {
                -(p.height as f64
                    + ((if self.layout.notch {
                        0
                    } else {
                        self.layout.offset.unwrap_or(8)
                    }) as f64
                        + 20.)
                        * self.dpi as f64
                        / 96.)
            } else {
                0.
            },
            Transition::Avoidance,
            self.layout.notch,
            reduced,
        );
        self.draw();
    }
    fn band(&self, bounds: Bounds) -> Option<Bounds> {
        unsafe {
            let fg = GetForegroundWindow();
            if fg.is_invalid()
                || fg == self.hwnd
                || IsIconic(fg).as_bool()
                || !IsWindowVisible(fg).as_bool()
            {
                return None;
            }
            let mut class = [0u16; 64];
            let len = GetClassNameW(fg, &mut class);
            if matches!(
                String::from_utf16_lossy(&class[..len as usize]).as_str(),
                "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
            ) {
                return None;
            }
            let mut info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(
                MonitorFromWindow(self.hwnd, MONITOR_DEFAULTTONEAREST),
                &mut info,
            )
            .as_bool()
            {
                return None;
            }
            let mut r = RECT::default();
            GetWindowRect(fg, &mut r).ok()?;
            let rect = |r: RECT| Bounds {
                left: r.left as f64,
                top: r.top as f64,
                right: r.right as f64,
                bottom: r.bottom as f64,
            };
            top_band_bounds(
                rect(r),
                rect(info.rcMonitor),
                &[bounds],
                self.dpi as f64 / 96.,
                !self.layout.notch,
            )
        }
    }
    fn draw(&mut self) {
        let now = Instant::now();
        self.y.advance(now - self.last);
        self.last = now;
        let hide = self.engine.is_hidden();
        let p = self.rest;
        let dy = self.y.value.round() as i32;
        let alpha = if !self.y.moving() {
            if hide { 0 } else { 255 }
        } else {
            (255. * (1. + self.y.value / p.height as f64)).clamp(0., 255.) as u8
        };
        unsafe {
            let style = GetWindowLongW(self.hwnd, GWL_EXSTYLE);
            let flag = WS_EX_TRANSPARENT.0 as i32;
            let desired = if hide || alpha == 0 {
                style | flag
            } else {
                style & !flag
            };
            if desired != style {
                SetWindowLongW(self.hwnd, GWL_EXSTYLE, desired);
            }
            let _ = SetLayeredWindowAttributes(
                self.hwnd,
                windows::Win32::Foundation::COLORREF(0xff00ff),
                alpha,
                LWA_COLORKEY | LWA_ALPHA,
            );
            // Never move the HWND onto a screen stacked above this one.
            // The remainder scrolls inside the top-clamped client rectangle.
            let offset = if self.layout.notch {
                0
            } else {
                ((self.layout.offset.unwrap_or(8) as f64) * self.dpi as f64 / 96.).round() as i32
            };
            let visible_shift = dy.max(-offset);
            crate::native_shell::translate_content(self.hwnd.0, dy - visible_shift);
            if !crate::native_shell::panel_active() {
                let _ = SetWindowPos(
                    self.hwnd,
                    None,
                    p.left,
                    p.top + visible_shift,
                    0,
                    0,
                    SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
                );
            }
        }
        if self.y.moving() && !self.pending {
            self.pending = true;
            schedule_frame(self.hwnd, TICK);
        }
    }
}
pub fn schedule_frame(hwnd: HWND, message: u32) {
    let raw = hwnd.0 as usize;
    windows_threading::submit(move || unsafe {
        let failed = DwmFlush() < 0;
        let _ = PostMessageW(
            Some(HWND(raw as *mut _)),
            message,
            windows::Win32::Foundation::WPARAM(failed as usize),
            Default::default(),
        );
    });
}
impl Drop for Motion {
    fn drop(&mut self) {
        self.cancel_timer();
        let mouse = RAWINPUTDEVICE {
            usUsagePage: 1,
            usUsage: 2,
            dwFlags: RIDEV_REMOVE,
            hwndTarget: HWND::default(),
        };
        unsafe {
            let _ = RegisterRawInputDevices(&[mouse], std::mem::size_of::<RAWINPUTDEVICE>() as u32);
        }
    }
}
