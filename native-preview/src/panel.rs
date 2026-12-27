use crate::layout::Layout;
use island_native_core::{
    NativeWindowPlacement as Placement,
    animation::{Axis, Transition},
};
use std::time::{Duration, Instant};
use windows::Win32::UI::WindowsAndMessaging::*;
pub const FRAME: u32 = WM_APP + 4;

pub struct Panel {
    pub open: bool,
    pub pending: bool,
    collapsed: Placement,
    expanded: Placement,
    width: Axis,
    height: Axis,
    last: Instant,
    pub scale: f64,
    notch: bool,
}
impl Panel {
    pub fn new(layout: Layout, collapsed: Placement, dpi: u32) -> Self {
        let expanded = Layout {
            expanded: true,
            ..layout
        }
        .resolve()
        .map(|v| v.0)
        .unwrap_or(collapsed);
        Self::with_bounds(collapsed, expanded, dpi, layout.notch)
    }
    fn with_bounds(collapsed: Placement, expanded: Placement, dpi: u32, notch: bool) -> Self {
        Self {
            open: false,
            pending: false,
            collapsed,
            expanded,
            width: Axis::resting(collapsed.width as f64),
            height: Axis::resting(collapsed.height as f64),
            last: Instant::now(),
            scale: dpi as f64 / 96.,
            notch,
        }
    }
    pub fn active(&self) -> bool {
        self.open || self.width.moving() || self.height.moving()
    }
    pub fn toggle(&mut self) {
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
        self.set(!self.open, reduced);
    }
    pub fn set(&mut self, open: bool, reduced: bool) {
        self.open = open;
        let p = if open { self.expanded } else { self.collapsed };
        let transition = |t| if open { t } else { Transition::Collapse };
        self.width.retarget(
            p.width as f64,
            transition(Transition::ExpandWidth),
            self.notch,
            reduced,
        );
        self.height.retarget(
            p.height as f64,
            transition(Transition::ExpandHeight),
            self.notch,
            reduced,
        );
        self.last = Instant::now();
    }
    pub fn step(&mut self, failed: bool) -> (Placement, bool) {
        if failed {
            self.set(self.open, true);
        }
        let now = Instant::now();
        let elapsed = now - self.last;
        self.last = now;
        self.advance(elapsed)
    }
    fn advance(&mut self, elapsed: Duration) -> (Placement, bool) {
        self.width.advance(elapsed);
        self.height.advance(elapsed);
        let a = self.collapsed;
        let b = self.expanded;
        // Clamp to the monitor-fitted interval. Retargeting keeps the spring velocity.
        let between = |v: f64, a: u32, b: u32| (v.round() as u32).clamp(a.min(b), a.max(b));
        let width = between(self.width.value, a.width, b.width);
        let height = between(self.height.value, a.height, b.height);
        let origin = |cur: u32, start: u32, end: u32, x: i32, y: i32| {
            if start == end {
                x
            } else {
                (x as f64
                    + (y as f64 - x as f64) * (cur as f64 - start as f64)
                        / (end as f64 - start as f64))
                    .round() as i32
            }
        };
        let p = Placement {
            left: origin(width, a.width, b.width, a.left, b.left),
            top: origin(height, a.height, b.height, a.top, b.top),
            width,
            height,
        };
        (p, self.width.moving() || self.height.moving())
    }
    pub fn geometry(&self, w: i32, h: i32) -> Geometry {
        let from = self.collapsed.height as f64;
        let t = if self.expanded.height == self.collapsed.height {
            if self.open { 1. } else { 0. }
        } else {
            ((h as f64 - from) / (self.expanded.height as f64 - from)).clamp(0., 1.)
        };
        let lerp = |a: f64, b: f64| (a + (b * self.scale - a) * t).round() as i32;
        let ear = if self.notch {
            lerp(from * 10. / 38., 14.).min(w / 4)
        } else {
            0
        };
        let radius = lerp(from / 2., if self.notch { 32. } else { 34. })
            .min(h / 2)
            .min(w / 2 - ear);
        Geometry {
            ear,
            radius,
            visible: (t > 0.55 || (self.open && !self.width.moving() && !self.height.moving()))
                && h as f64 >= 100. * self.scale,
            scale: self.scale,
        }
    }
}
#[derive(Clone, Copy)]
pub struct Geometry {
    pub ear: i32,
    pub radius: i32,
    pub visible: bool,
    pub scale: f64,
}
impl Geometry {
    pub fn bar(&self, w: i32, h: i32) -> (i32, i32, i32) {
        let pad = self.ear + ((22. * self.scale) as i32).min(w / 6);
        (pad, w - pad, h * 53 / 100)
    }
    pub fn fraction(&self, w: i32, h: i32, x: i32) -> f64 {
        let (left, right, _) = self.bar(w, h);
        ((x - left) as f64 / (right - left).max(1) as f64).clamp(0., 1.)
    }

    pub fn button(&self, w: i32, h: i32, i: usize) -> (i32, i32, i32) {
        let step = ((w - 2 * self.ear) / 5).min((104. * self.scale) as i32);
        (
            w / 2 + (i as i32 - 1) * step,
            h * 79 / 100,
            (step / 2).min(h / 6).min((26. * self.scale) as i32),
        )
    }
    pub fn hit(&self, w: i32, h: i32, x: i32, y: i32) -> Option<usize> {
        (0..3).find(|&i| {
            let (cx, cy, r) = self.button(w, h, i);
            (cx - x).abs() <= r && (cy - y).abs() <= r
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn interrupted_expansion_returns_to_saved_bounds() {
        for dpi in [96, 120, 144, 168, 192] {
            for notch in [true, false] {
                let a = Placement {
                    top: 0,
                    left: -900,
                    width: 240,
                    height: 32,
                };
                let b = Placement {
                    top: 0,
                    left: -900,
                    width: 520 * dpi / 96,
                    height: 256 * dpi / 96,
                };
                let mut panel = Panel::with_bounds(a, b, dpi, notch);
                for i in 0..30 {
                    panel.set(i % 2 == 0, false);
                    let (p, _) = panel.advance(Duration::from_millis(37));
                    assert_eq!(p.left, a.left);
                    assert_eq!(p.top, 0);
                    assert!((a.width..=b.width).contains(&p.width));
                }
                assert_eq!(panel.advance(Duration::from_secs(3)), (a, false));
                panel.set(true, true);
                assert_eq!(panel.advance(Duration::ZERO), (b, false));
                let (w, h) = (b.width as i32, b.height as i32);
                let g = panel.geometry(w, h);
                assert_eq!(g.fraction(w, h, -1), 0.);
                assert_eq!(g.fraction(w, h, w + 1), 1.);
                for i in 0..3 {
                    let (x, y, r) = g.button(w, h, i);
                    assert_eq!(g.hit(w, h, x, y), Some(i));
                    assert!(x - r > g.ear && x + r < w - g.ear && y + r < h);
                }
            }
        }
    }
}
