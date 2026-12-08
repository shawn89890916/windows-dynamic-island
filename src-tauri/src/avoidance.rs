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

impl Bounds {
    fn contains(self, x: f64, y: f64) -> bool {
        x >= self.left && x <= self.right && y >= self.top && y <= self.bottom
    }

    pub fn intersects(self, other: Self) -> bool {
        self.left < other.right && self.right > other.left && self.top < other.bottom && self.bottom > other.top
    }
}

#[derive(Clone, Copy)]
struct Sample {
    x: f64,
    y: f64,
    at: u64,
}

#[derive(Default)]
pub struct Avoidance {
    hidden: bool,
    manual: bool,
    held_last: bool,
    outside_since: Option<u64>,
    entry_lock: bool,
    reveal_until: u64,
    origin: Option<Sample>,
    previous: Option<Sample>,
    previous_over_group: bool,
}

pub struct Input {
    pub now: u64,
    pub cursor: Option<(f64, f64)>,
    pub over_group: bool,
    pub in_top_region: bool,
    pub direction_aware: bool,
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
            now, cursor, over_group, in_top_region, direction_aware, auto, held, mouse_down, blocked, reveal, restore_delay,
        } = input;
        let sample = cursor.map(|(x, y)| Sample { x, y, at: now });
        let prev = self.previous;
        self.previous = sample;
        let entered_group = over_group && !self.previous_over_group;
        self.previous_over_group = over_group;
        let started_hold = held && !self.held_last;
        self.held_last = held;

        if reveal || blocked {
            if reveal {
                self.reveal_until = now + 700;
            }
            self.hidden = false;
            self.manual = false;
            self.outside_since = None;
            self.entry_lock = false;
            self.origin = sample;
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
                self.origin = sample;
            }
            return self.hidden;
        }

        if !in_top_region {
            self.entry_lock = false;
            self.origin = sample;
            return false;
        }
        let Some(current) = sample else { return false };
        let Some(previous) = prev else { return false };
        let mut origin = *self.origin.get_or_insert(previous);
        if now.saturating_sub(origin.at) > 320 {
            origin = previous;
            self.origin = Some(previous);
        }
        let dx = (current.x - origin.x).abs();
        let up = origin.y - current.y;
        if up >= 6.0 && up > dx * 0.65 {
            self.entry_lock = true;
        }
        let elapsed = now.saturating_sub(origin.at).max(1) as f64;
        // Only side-entry motion should auto-hide. The old non-direction-aware
        // branch hid on any 8px movement inside the island bounds, including
        // ordinary approaches from below or above. Keep the toggle as a
        // sensitivity choice, but always require a predominantly horizontal
        // path that actually enters the island from outside.
        let min_lateral = if direction_aware { 12.0 } else { 18.0 };
        let vertical_ratio = if direction_aware { 0.55 } else { 0.8 };
        let min_speed = if direction_aware { 0.035 } else { 0.06 };
        let lateral_entry = dx >= min_lateral
            && dx / elapsed >= min_speed
            && up.abs() <= dx * vertical_ratio + 2.0;
        if auto && now >= self.reveal_until && entered_group && lateral_entry && !self.entry_lock {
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

#[cfg(windows)]
pub fn foreground_top_band(raw: isize, island: &tauri::WebviewWindow, scale: f64) -> Option<Bounds> {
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
        if pid == 0 || pid == std::process::id() || IsIconic(hwnd).as_bool() || !IsWindowVisible(hwnd).as_bool() {
            return None;
        }
        let mut class = [0u16; 64];
        let len = GetClassNameW(hwnd, &mut class) as usize;
        if matches!(String::from_utf16_lossy(&class[..len]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
            return None;
        }
        let mut rect = RECT::default();
        GetWindowRect(hwnd, &mut rect).ok()?;
        let top = f64::from(rect.top.max(position.y));
        let left = f64::from(rect.left.max(position.x));
        let right = f64::from(rect.right).min(f64::from(position.x) + f64::from(size.width));
        let bottom = (top + 66.0 * scale).min(f64::from(rect.bottom)).min(f64::from(position.y) + f64::from(size.height));
        (left < right && top < bottom).then_some(Bounds { left, top, right, bottom })
    }
}

#[cfg(not(windows))]
pub fn foreground_top_band(_: isize, _: &tauri::WebviewWindow, _: f64) -> Option<Bounds> { None }

pub fn cursor_in_band(band: Option<Bounds>, cursor: Option<(f64, f64)>) -> bool {
    band.zip(cursor).is_some_and(|(b, (x,y))| b.contains(x,y))
}

#[cfg(test)]
mod tests {
    use super::{Avoidance, Input};

    fn pointer(now: u64, x: f64, y: f64) -> Input {
        Input {
            now,
            cursor: Some((x, y)),
            over_group: (30.0..100.0).contains(&x) && y < 40.0,
            in_top_region: y < 65.0,
            direction_aware: true,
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
        assert!(state.update(pointer(65, 35.0, 15.0)));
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
    fn vertical_approach_from_below_never_hides_even_when_direction_filter_is_relaxed() {
        let mut state = Avoidance::default();
        let approach = [
            (0, 50.0, 78.0),
            (30, 52.0, 58.0),
            (60, 54.0, 43.0),
            (90, 56.0, 31.0),
            (120, 57.0, 25.0),
        ];
        for (now, x, y) in approach {
            let input = Input { direction_aware: false, ..pointer(now, x, y) };
            assert!(!state.update(input), "bottom approach hid at ({x}, {y})");
        }
    }

    #[test]
    fn horizontal_side_entry_hides_but_motion_after_entry_does_not() {
        let mut state = Avoidance::default();
        assert!(!state.update(pointer(0, 8.0, 24.0)));
        assert!(!state.update(pointer(30, 19.0, 24.0)));
        assert!(state.update(pointer(60, 34.0, 24.0)));

        let mut already_over = Avoidance::default();
        assert!(!already_over.update(pointer(0, 35.0, 24.0)));
        assert!(!already_over.update(pointer(30, 56.0, 24.0)));
    }

    #[test]
    fn descending_from_above_does_not_count_as_a_side_entry() {
        let mut state = Avoidance::default();
        for (now, y) in [(0, -12.0), (30, 4.0), (60, 19.0), (90, 30.0)] {
            assert!(!state.update(pointer(now, 50.0, y)));
        }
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
