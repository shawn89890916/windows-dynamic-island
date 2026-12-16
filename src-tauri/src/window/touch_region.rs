//! Native first-tap routing. Keep the normal mouse-only fast path unchanged.
use super::{DROP_MARGIN, HitState};
use tauri::{AppHandle, Manager, WebviewWindow};
use windows::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::{
        ClientToScreen, CombineRgn, CreateRectRgn, DeleteObject, RGN_ERROR, RGN_OR, SetWindowRgn,
    },
    UI::{
        HiDpi::GetDpiForWindow,
        WindowsAndMessaging::{
            GetSystemMetrics, GetWindowRect, NID_EXTERNAL_TOUCH, NID_INTEGRATED_TOUCH, SM_DIGITIZER,
        },
    },
};

pub(super) fn available() -> bool {
    (unsafe { GetSystemMetrics(SM_DIGITIZER) } as u32 & (NID_INTEGRATED_TOUCH | NID_EXTERNAL_TOUCH))
        != 0
}

#[derive(Debug, PartialEq, Eq)]
enum Shape {
    /// Only while a gesture owns the overlay; file drops get a local margin instead.
    Full,
    Rects(Vec<[i32; 4]>),
}

#[derive(Default)]
pub(super) struct TouchRegion {
    applied: Option<(isize, Shape)>,
}

impl TouchRegion {
    pub(super) fn sync(
        &mut self,
        app: &AppHandle,
        win: &WebviewWindow,
        enabled: bool,
        interactive: bool,
        dragging: bool,
        drop_zone: bool,
    ) -> bool {
        if !enabled && self.applied.is_none() {
            return false;
        }
        let Ok(hwnd) = win.hwnd().map(|hwnd| HWND(hwnd.0)) else {
            return false;
        };
        let handle = hwnd.0 as isize;
        if !enabled {
            if self
                .applied
                .take()
                .is_some_and(|(prior, _)| prior == handle)
            {
                unsafe { SetWindowRgn(hwnd, None, true) };
            }
            return false;
        }

        let shape = if !interactive {
            Shape::Rects(Vec::new())
        } else if dragging {
            Shape::Full
        } else {
            let mut origin = POINT::default();
            let mut frame = RECT::default();
            let valid = unsafe {
                ClientToScreen(hwnd, &mut origin).as_bool()
                    && GetWindowRect(hwnd, &mut frame).is_ok()
            };
            if !valid {
                return false;
            }
            let dpi = unsafe { GetDpiForWindow(hwnd) };
            let scale = if dpi == 0 { 1.0 } else { f64::from(dpi) / 96.0 };
            let margin = if drop_zone { DROP_MARGIN } else { 0.0 };
            let bounds = app.state::<HitState>();
            let bounds = bounds.0.lock().unwrap();
            let dx = f64::from(origin.x - frame.left);
            let dy = f64::from(origin.y - frame.top);
            Shape::Rects(
                bounds
                    .iter()
                    .filter_map(|r| {
                        let margin = if r.paint_only { 0.0 } else { margin };
                        if ![r.x, r.y, r.width, r.height]
                            .into_iter()
                            .all(f64::is_finite)
                            || r.width <= 0.0
                            || r.height <= 0.0
                        {
                            return None;
                        }
                        let left = ((r.x - margin) * scale + dx).floor() as i32;
                        let top = ((r.y - margin) * scale + dy).floor() as i32;
                        let right = ((r.x + r.width + margin) * scale + dx).ceil() as i32;
                        let bottom = ((r.y + r.height + margin) * scale + dy).ceil() as i32;
                        let rect = [
                            left.max(0),
                            top.max(0),
                            right.min(frame.right - frame.left),
                            bottom.min(frame.bottom - frame.top),
                        ];
                        (rect[0] < rect[2] && rect[1] < rect[3]).then_some(rect)
                    })
                    .collect(),
            )
        };
        if self
            .applied
            .as_ref()
            .is_some_and(|(prior, old)| *prior == handle && *old == shape)
        {
            return true;
        }
        if apply(hwnd, &shape) {
            self.applied = Some((handle, shape));
            true
        } else {
            // Never enable the entire strip if the region could not be installed.
            false
        }
    }
}

fn apply(hwnd: HWND, shape: &Shape) -> bool {
    let Shape::Rects(rects) = shape else {
        return unsafe { SetWindowRgn(hwnd, None, true) != 0 };
    };
    unsafe {
        let region = CreateRectRgn(0, 0, 0, 0);
        if region.is_invalid() {
            return false;
        }
        for &[l, t, r, b] in rects {
            let piece = CreateRectRgn(l, t, r, b);
            if piece.is_invalid() {
                let _ = DeleteObject(region.into());
                return false;
            }
            let combined = CombineRgn(Some(region), Some(region), Some(piece), RGN_OR);
            let _ = DeleteObject(piece.into());
            if combined == RGN_ERROR {
                let _ = DeleteObject(region.into());
                return false;
            }
        }
        // Win32 takes ownership only on success.
        if SetWindowRgn(hwnd, Some(region), true) == 0 {
            let _ = DeleteObject(region.into());
            return false;
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Graphics::Gdi::{GetWindowRgn, PtInRegion};
    use windows::{
        Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, WS_EX_TOOLWINDOW, WS_POPUP,
        },
        core::w,
    };

    #[test]
    fn native_touch_region_keeps_separate_islands_and_leaves_the_gap_open() {
        unsafe {
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW,
                w!("STATIC"),
                w!(""),
                WS_POPUP,
                0,
                0,
                800,
                160,
                None,
                None,
                None,
                None,
            )
            .unwrap();
            assert!(apply(
                hwnd,
                &Shape::Rects(vec![[360, 0, 440, 52], [462, 0, 495, 38]])
            ));
            let retained = CreateRectRgn(0, 0, 0, 0);
            assert_ne!(GetWindowRgn(hwnd, retained), RGN_ERROR);
            for (x, y, expected) in [
                (400, 30, true),
                (472, 10, true),
                (450, 10, false),
                (30, 30, false),
            ] {
                assert_eq!(PtInRegion(retained, x, y).as_bool(), expected);
            }
            assert!(apply(hwnd, &Shape::Rects(Vec::new())));
            assert_ne!(GetWindowRgn(hwnd, retained), RGN_ERROR);
            assert!(!PtInRegion(retained, 400, 30).as_bool());
            let _ = DeleteObject(retained.into());
            let _ = DestroyWindow(hwnd);
        }
    }
}
