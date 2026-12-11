//! Observe desktop primary taps without taking focus or consuming input.
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};

use windows::Win32::{
    Foundation::{HINSTANCE, LPARAM, LRESULT, POINT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::WindowsAndMessaging::{
        CallNextHookEx, HC_ACTION, HHOOK, MSLLHOOKSTRUCT, SetWindowsHookExW, UnhookWindowsHookEx,
        WH_MOUSE_LL, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE,
    },
};

const TAP_SLOP: u32 = 12;
type ScreenPoint = (f64, f64);
type OutsideTap = (ScreenPoint, ScreenPoint);

#[derive(Default)]
struct Press {
    start: Option<POINT>,
    completed: Option<(POINT, POINT)>,
}

impl Press {
    fn update(&mut self, message: u32, point: POINT) {
        match message {
            WM_LBUTTONDOWN => self.start = Some(point),
            WM_MOUSEMOVE if self.start.is_some_and(|start| !near(start, point)) => {
                self.start = None;
            }
            WM_LBUTTONUP => {
                if let Some(start) = self.start.take().filter(|&start| near(start, point)) {
                    self.completed = Some((start, point));
                }
            }
            _ => {}
        }
    }
}

fn near(a: POINT, b: POINT) -> bool {
    a.x.abs_diff(b.x) <= TAP_SLOP && a.y.abs_diff(b.y) <= TAP_SLOP
}

static ENABLED: AtomicBool = AtomicBool::new(false);
static PRESS: Mutex<Press> = Mutex::new(Press {
    start: None,
    completed: None,
});

/// Install on the Tauri main thread, which dispatches low-level hook messages.
pub(super) struct Observer(isize);

impl Observer {
    pub(super) fn install() -> windows::core::Result<Self> {
        let module = unsafe { GetModuleHandleW(None)? };
        let hook =
            unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(observe), Some(HINSTANCE(module.0)), 0)? };
        Ok(Self(hook.0 as isize))
    }
}

impl Drop for Observer {
    fn drop(&mut self) {
        let _ = unsafe { UnhookWindowsHookEx(HHOOK(self.0 as *mut _)) };
    }
}

pub(super) fn set_enabled(enabled: bool) {
    if ENABLED.swap(enabled, Ordering::Relaxed) && !enabled {
        *PRESS.lock().unwrap() = Press::default();
    }
}

pub(super) fn take() -> Option<OutsideTap> {
    if !ENABLED.load(Ordering::Relaxed) {
        return None;
    }
    let (start, end) = PRESS.lock().unwrap().completed.take()?;
    let position = |p: POINT| (f64::from(p.x), f64::from(p.y));
    Some((position(start), position(end)))
}

unsafe extern "system" fn observe(code: i32, message: WPARAM, data: LPARAM) -> LRESULT {
    let kind = message.0 as u32;
    if code == HC_ACTION as i32
        && ENABLED.load(Ordering::Relaxed)
        && matches!(kind, WM_LBUTTONDOWN | WM_LBUTTONUP | WM_MOUSEMOVE)
        && let Ok(mut press) = PRESS.try_lock()
    {
        // Windows also promotes primary finger taps to this mouse message path.
        press.update(kind, unsafe { (*(data.0 as *const MSLLHOOKSTRUCT)).pt });
    }
    unsafe { CallNextHookEx(None, code, message, data) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_tap_is_reported_but_drag_returning_to_the_start_is_not() {
        let mut press = Press::default();
        let origin = POINT { x: -180, y: 20 };
        press.update(WM_LBUTTONDOWN, origin);
        press.update(WM_LBUTTONUP, POINT { x: -177, y: 21 });
        assert!(press.completed.take().is_some());

        press.update(WM_LBUTTONDOWN, origin);
        press.update(WM_MOUSEMOVE, POINT { x: -180, y: 50 });
        press.update(WM_LBUTTONUP, origin);
        assert!(press.completed.is_none());
    }
}
