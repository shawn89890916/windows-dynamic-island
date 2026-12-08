//! Transient overlay avoidance. Uses the existing hit-test thread's cursor samples.
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Emitter, Manager};

pub const VISIBILITY_EVENT: &str = "island://avoidance";
pub const REVEAL_EVENT: &str = "island://reveal";

#[derive(Default)]
pub struct AvoidanceState {
    resting: AtomicBool,
    protected: AtomicBool,
    held: AtomicBool,
    reveal: AtomicBool,
    hidden: AtomicBool,
}

impl AvoidanceState {
    pub fn is_resting(&self) -> bool {
        self.resting.load(Ordering::Relaxed)
    }
}

#[tauri::command]
pub fn set_avoidance_context(state: tauri::State<AvoidanceState>, resting: bool, protected: bool) {
    state.resting.store(resting, Ordering::Relaxed);
    state.protected.store(protected, Ordering::Relaxed);
}

pub fn hold(app: &AppHandle, held: bool) {
    app.state::<AvoidanceState>().held.store(held, Ordering::Relaxed);
}

pub fn reveal(app: &AppHandle) {
    let state = app.state::<AvoidanceState>();
    state.held.store(false, Ordering::Relaxed);
    state.reveal.store(true, Ordering::Release);
    let _ = app.emit(REVEAL_EVENT, ());
}

#[derive(Clone, Copy, Debug)]
pub struct Bounds {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

/// Builds the foreground window's top interaction strip in physical screen
/// coordinates. Notch keeps the established 66-DIP depth; floating Dynamic
/// Island mode extends only far enough to cover its measured island hit areas.
pub fn top_band_bounds(
    foreground: Bounds,
    monitor: Bounds,
    island_bounds: &[Bounds],
    scale: f64,
    dynamic_island: bool,
) -> Option<Bounds> {
    let top = foreground.top.max(monitor.top);
    let left = foreground.left.max(monitor.left);
    let right = foreground.right.min(monitor.right);
    let fixed_bottom = top + 66.0 * scale.max(0.1);
    let island_bottom = island_bounds.iter().map(|bounds| bounds.bottom).fold(top, f64::max);
    let desired_bottom = if dynamic_island { fixed_bottom.max(island_bottom) } else { fixed_bottom };
    let bottom = desired_bottom.min(foreground.bottom).min(monitor.bottom);
    (left < right && top < bottom).then_some(Bounds { left, top, right, bottom })
}

impl Bounds {
    fn contains(self, x: f64, y: f64) -> bool {
        x >= self.left && x <= self.right && y >= self.top && y <= self.bottom
    }

    pub fn intersects(self, other: Self) -> bool {
        self.left < other.right && self.right > other.left && self.top < other.bottom && self.bottom > other.top
    }
}

#[derive(Default)]
pub struct Avoidance {
    hidden: bool,
    manual: bool,
    held_last: bool,
    outside_since: Option<u64>,
    reveal_until: u64,
}

pub struct Input {
    pub now: u64,
    pub over_group: bool,
    pub in_top_region: bool,
    pub entered_from_side: bool,
    pub auto: bool,
    pub held: bool,
    pub mouse_down: bool,
    pub blocked: bool,
    pub reveal: bool,
    pub restore_delay: u64,
}

impl Avoidance {
    pub fn is_hidden(&self) -> bool {
        self.hidden
    }

    fn update(&mut self, input: Input) -> bool {
        let Input {
            now, over_group, in_top_region, entered_from_side, auto, held, mouse_down, blocked, reveal, restore_delay,
        } = input;
        let started_hold = held && !self.held_last;
        self.held_last = held;

        if reveal || blocked {
            if reveal {
                self.reveal_until = now + 700;
            }
            self.hidden = false;
            self.manual = false;
            self.outside_since = None;
            return false;
        }

        if started_hold {
            self.manual = true;
            self.hidden = true;
        }
        if self.hidden {
            if (self.manual && held) || mouse_down || over_group || (!self.manual && in_top_region) {
                self.outside_since = None;
            } else if now.saturating_sub(*self.outside_since.get_or_insert(now)) >= restore_delay {
                self.hidden = false;
                self.manual = false;
                self.outside_since = None;
            }
            return self.hidden;
        }

        if auto && now >= self.reveal_until && over_group && in_top_region && entered_from_side {
            self.hidden = true;
            self.manual = false;
        }
        self.hidden
    }

    pub fn evaluate(&mut self, app: &AppHandle, mut input: Input) -> bool {
        let state = app.state::<AvoidanceState>();
        let resting = state.is_resting();
        input.auto &= resting;
        input.blocked |= self.hidden && !self.manual && !resting;
        input.blocked |= state.protected.load(Ordering::Relaxed);
        input.held |= state.held.load(Ordering::Relaxed);
        input.reveal |= state.reveal.swap(false, Ordering::Acquire);
        let hidden = self.update(input);
        if state.hidden.swap(hidden, Ordering::Relaxed) != hidden {
            let _ = app.emit(VISIBILITY_EVENT, hidden);
        }
        hidden
    }

    pub fn reset(&mut self, app: &AppHandle) {
        let state = app.state::<AvoidanceState>();
        if state.hidden.swap(false, Ordering::Relaxed) {
            let _ = app.emit(VISIBILITY_EVENT, false);
        }
        *self = Self::default();
    }
}

/// Returns true only when the pointer path crosses a capsule's left or right
/// edge. Checking the whole path (rather than requiring the previous sample to
/// be inside the capsule's vertical span) keeps diagonal and fast movements
/// reliable while excluding approaches that enter through the top or bottom.
pub fn entered_bounds_from_side(
    bounds: &[Bounds],
    previous: Option<(f64, f64)>,
    current: Option<(f64, f64)>,
) -> bool {
    let Some((previous_x, previous_y)) = previous else { return false };
    let Some((current_x, current_y)) = current else { return false };
    bounds.iter().any(|bound| {
        let crosses_side = |edge: f64| {
            let t = (edge - previous_x) / (current_x - previous_x);
            let y_at_edge = previous_y + t * (current_y - previous_y);
            (0.0..=1.0).contains(&t) && (bound.top..=bound.bottom).contains(&y_at_edge)
        };

        (previous_x < bound.left && current_x >= bound.left && crosses_side(bound.left))
            || (previous_x > bound.right && current_x <= bound.right && crosses_side(bound.right))
    })
}

#[cfg(windows)]
pub fn foreground_top_band(
    raw: isize,
    settings_raw: isize,
    island: &tauri::WebviewWindow,
    scale: f64,
    island_bounds: &[Bounds],
    dynamic_island: bool,
) -> Option<Bounds> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible};
    if raw == 0 {
        return None;
    }
    let hwnd = HWND(raw as *mut _);
    let monitor = island.current_monitor().ok().flatten()?;
    let position = monitor.position();
    let size = monitor.size();
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        // The settings window belongs to this process but still sits behind
        // the island overlay and can be the real foreground app surface. Do
        // not treat it as island interaction; other app-owned overlay windows
        // remain excluded.
        let settings_is_foreground = settings_raw != 0 && raw == settings_raw;
        if pid == 0
            || (pid == std::process::id() && !settings_is_foreground)
            || IsIconic(hwnd).as_bool()
            || !IsWindowVisible(hwnd).as_bool()
        {
            return None;
        }
        let mut class = [0u16; 64];
        let len = GetClassNameW(hwnd, &mut class) as usize;
        if matches!(String::from_utf16_lossy(&class[..len]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
            return None;
        }
        let mut rect = RECT::default();
        GetWindowRect(hwnd, &mut rect).ok()?;
        top_band_bounds(
            Bounds {
                left: f64::from(rect.left),
                top: f64::from(rect.top),
                right: f64::from(rect.right),
                bottom: f64::from(rect.bottom),
            },
            Bounds {
                left: f64::from(position.x),
                top: f64::from(position.y),
                right: f64::from(position.x) + f64::from(size.width),
                bottom: f64::from(position.y) + f64::from(size.height),
            },
            island_bounds,
            scale,
            dynamic_island,
        )
    }
}

#[cfg(not(windows))]
pub fn foreground_top_band(
    _: isize,
    _: isize,
    _: &tauri::WebviewWindow,
    _: f64,
    _: &[Bounds],
    _: bool,
) -> Option<Bounds> {
    None
}

pub fn cursor_in_band(band: Option<Bounds>, cursor: Option<(f64, f64)>) -> bool {
    band.zip(cursor).is_some_and(|(b, (x,y))| b.contains(x,y))
}

#[cfg(test)]
mod tests {
    use super::{Avoidance, Bounds, Input, entered_bounds_from_side, top_band_bounds};

    #[test]
    fn dynamic_mode_extends_the_band_to_measured_capsules_while_notch_keeps_legacy_depth() {
        let foreground = Bounds { left: 0.0, top: 0.0, right: 1000.0, bottom: 800.0 };
        let monitor = Bounds { left: 0.0, top: 0.0, right: 1000.0, bottom: 1080.0 };
        let island = [Bounds { left: 400.0, top: 6.0, right: 600.0, bottom: 150.0 }];

        let notch = top_band_bounds(foreground, monitor, &island, 1.5, false).unwrap();
        assert_eq!(notch.bottom, 99.0);
        let dynamic = top_band_bounds(foreground, monitor, &island, 1.5, true).unwrap();
        assert_eq!(dynamic.bottom, 150.0);
    }

    #[test]
    fn dynamic_band_clips_to_foreground_window_bounds() {
        let foreground = Bounds { left: 10.0, top: 20.0, right: 900.0, bottom: 85.0 };
        let monitor = Bounds { left: 0.0, top: 0.0, right: 1000.0, bottom: 1080.0 };
        let island = [Bounds { left: 400.0, top: 25.0, right: 600.0, bottom: 100.0 }];
        let band = top_band_bounds(foreground, monitor, &island, 1.0, true).unwrap();
        assert_eq!(band.bottom, 85.0);
    }

    fn pointer(now: u64, x: f64, y: f64) -> Input {
        Input {
            now,
            over_group: (30.0..100.0).contains(&x) && y < 40.0,
            in_top_region: y < 65.0,
            entered_from_side: false,
            auto: true,
            held: false,
            mouse_down: false,
            blocked: false,
            reveal: false,
            restore_delay: 500,
        }
    }

    #[test]
    fn lateral_motion_hides_and_only_restores_after_leaving_for_the_delay() {
        let mut state = Avoidance::default();
        assert!(!state.update(pointer(0, 18.0, 15.0)));
        assert!(!state.update(pointer(30, 20.0, 16.0)));
        assert!(state.update(Input { entered_from_side: true, ..pointer(65, 35.0, 15.0) }));
        assert!(state.update(pointer(80, 130.0, 15.0)));
        assert!(state.update(pointer(100, 130.0, 120.0)));
        assert!(state.update(pointer(599, 130.0, 120.0)));
        assert!(!state.update(pointer(600, 130.0, 120.0)));
    }

    #[test]
    fn approaching_from_below_and_minor_motion_keep_the_island_available() {
        let mut state = Avoidance::default();
        assert!(!state.update(pointer(0, 45.0, 74.0)));
        assert!(!state.update(pointer(40, 49.0, 30.0)));
        assert!(!state.update(pointer(80, 69.0, 28.0)));
        let mut stationary = Avoidance::default();
        assert!(!stationary.update(pointer(0, 50.0, 15.0)));
        assert!(!stationary.update(pointer(12, 51.0, 15.0)));
        assert!(!stationary.update(Input { auto: false, ..pointer(40, 75.0, 15.0) }));
    }

    #[test]
    fn vertical_approach_from_below_never_hides() {
        let mut state = Avoidance::default();
        let approach = [
            (0, 50.0, 78.0),
            (30, 52.0, 58.0),
            (60, 54.0, 43.0),
            (90, 56.0, 31.0),
            (120, 57.0, 25.0),
        ];
        for (now, x, y) in approach {
            assert!(!state.update(pointer(now, x, y)), "bottom approach hid at ({x}, {y})");
        }
    }

    #[test]
    fn explicit_side_entry_hides_but_motion_after_entry_does_not() {
        let mut state = Avoidance::default();
        assert!(!state.update(pointer(0, 8.0, 24.0)));
        assert!(!state.update(pointer(30, 19.0, 24.0)));
        assert!(state.update(Input { entered_from_side: true, ..pointer(60, 34.0, 24.0) }));

        let mut already_over = Avoidance::default();
        assert!(!already_over.update(pointer(0, 35.0, 24.0)));
        assert!(!already_over.update(pointer(30, 56.0, 24.0)));
    }

    #[test]
    fn vertical_entry_from_above_does_not_hide() {
        let mut state = Avoidance::default();
        for (now, y) in [(0, -12.0), (30, 4.0), (60, 19.0), (90, 30.0)] {
            assert!(!state.update(pointer(now, 50.0, y)));
        }
    }

    #[test]
    fn side_crossing_accepts_diagonal_and_fast_paths_but_not_top_or_bottom_entry() {
        let bounds = [Bounds { left: 30.0, top: 10.0, right: 100.0, bottom: 40.0 }];
        assert!(entered_bounds_from_side(&bounds, Some((12.0, 24.0)), Some((31.0, 24.0))));
        assert!(entered_bounds_from_side(&bounds, Some((120.0, 24.0)), Some((99.0, 24.0))));
        assert!(entered_bounds_from_side(&bounds, Some((12.0, 48.0)), Some((36.0, 30.0))));
        assert!(entered_bounds_from_side(&bounds, Some((5.0, 20.0)), Some((115.0, 20.0))));
        assert!(!entered_bounds_from_side(&bounds, Some((50.0, 60.0)), Some((50.0, 39.0))));
        assert!(!entered_bounds_from_side(&bounds, Some((50.0, 0.0)), Some((50.0, 11.0))));
        assert!(!entered_bounds_from_side(&bounds, Some((12.0, 60.0)), Some((36.0, 48.0))));
    }

    #[test]
    fn release_over_previous_hit_area_waits_and_urgent_ui_cancels_the_hide() {
        let mut state = Avoidance::default();
        assert!(state.update(Input { held: true, ..pointer(0, 40.0, 20.0) }));
        assert!(state.update(pointer(800, 40.0, 20.0)));
        assert!(state.update(Input { mouse_down: true, ..pointer(900, 120.0, 100.0) }));
        assert!(state.update(pointer(910, 120.0, 100.0)));
        assert!(!state.update(Input { blocked: true, ..pointer(930, 40.0, 20.0) }));
    }

    #[test]
    fn reveal_restores_immediately_and_suppresses_the_same_pointer_gesture() {
        let mut state = Avoidance::default();
        assert!(state.update(Input { held: true, ..pointer(0, 40.0, 20.0) }));
        assert!(!state.update(Input { reveal: true, ..pointer(100, 40.0, 20.0) }));
        assert!(!state.update(pointer(130, 60.0, 20.0)));
        assert!(!state.update(pointer(190, 85.0, 20.0)));
    }
}
