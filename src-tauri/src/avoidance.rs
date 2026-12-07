//! Smart avoidance shares the existing native hit-test loop. No hooks or overlay windows.
use std::collections::VecDeque;
use std::sync::{
    Mutex,
    atomic::{AtomicBool, AtomicU8, Ordering},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::Shortcut;

pub const VISIBILITY_EVENT: &str = "island://avoidance";
pub const REVEAL_EVENT: &str = "island://reveal";
const MOTION_WINDOW: u64 = 230;
const MAX_SAMPLES: usize = 24;
const GAP_GRACE: u64 = 260;

#[derive(Default)]
pub struct AvoidanceState {
    context: AtomicU8,
    hold: Mutex<Option<HoldKeys>>,
    hold_pending: AtomicBool,
    reveal: AtomicBool,
    report: Mutex<Report>,
}

const RESTING: u8 = 1;
const PROTECTED: u8 = 2;
const UNAVAILABLE: u8 = 4;

#[tauri::command]
pub fn set_avoidance_context(
    state: tauri::State<AvoidanceState>,
    resting: bool,
    protected: bool,
    unavailable: bool,
) {
    state.context.store(
        (u8::from(resting) * RESTING)
            | (u8::from(protected) * PROTECTED)
            | (u8::from(unavailable) * UNAVAILABLE),
        Ordering::Relaxed,
    );
}

pub fn hold(app: &AppHandle, shortcut: Option<&Shortcut>) {
    let state = app.state::<AvoidanceState>();
    let mut held = state.hold.lock().unwrap();
    *held = shortcut.map(HoldKeys::new);
    state.hold_pending.store(held.is_some(), Ordering::Release);
}

pub fn reveal(app: &AppHandle) {
    hold(app, None);
    app.state::<AvoidanceState>()
        .reveal
        .store(true, Ordering::Release);
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Bounds {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

type Point = (f64, f64);

impl Bounds {
    fn contains(self, (x, y): Point) -> bool {
        x >= self.left && x <= self.right && y >= self.top && y <= self.bottom
    }

    fn intersects(self, other: Self) -> bool {
        self.left < other.right
            && self.right > other.left
            && self.top < other.bottom
            && self.bottom > other.top
    }

    fn grow(self, x: f64, y: f64) -> Self {
        Self {
            left: self.left - x,
            right: self.right + x,
            top: self.top - y,
            bottom: self.bottom + y,
        }
    }

    pub fn screen(self, x: f64, y: f64, scale: f64) -> Self {
        Self {
            left: x + self.left * scale,
            right: x + self.right * scale,
            top: y + self.top * scale,
            bottom: y + self.bottom * scale,
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct Region {
    pub bounds: Bounds,
    pub target: String,
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub enum Sensitivity {
    Conservative,
    #[default]
    Balanced,
    Sensitive,
}

impl Sensitivity {
    fn dimensions(self) -> (f64, f64, f64, f64) {
        // Side reach, allowed diagonal entry depth, bottom approach width and minimum inward travel.
        match self {
            Self::Conservative => (16.0, 8.0, 15.0, 7.0),
            Self::Balanced => (28.0, 18.0, 11.0, 4.0),
            Self::Sensitive => (42.0, 28.0, 8.0, 2.0),
        }
    }
}

#[derive(Clone, Copy)]
pub struct Preferences {
    pub automatic: bool,
    pub manual: bool,
    pub sensitivity: Sensitivity,
    pub restore_delay: u64,
    pub detailed: bool,
}

impl Preferences {
    pub fn read(settings: &crate::settings::Settings) -> Self {
        Self {
            automatic: settings
                .get("island.avoidance.enabled")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
            manual: settings
                .get("island.avoidance.holdEnabled")
                .and_then(|v| v.as_bool())
                .unwrap_or(true),
            sensitivity: match settings
                .get("island.avoidance.sensitivity")
                .as_ref()
                .and_then(|v| v.as_str())
            {
                Some("conservative") => Sensitivity::Conservative,
                Some("sensitive") => Sensitivity::Sensitive,
                None if settings
                    .get("island.avoidance.directionAware")
                    .and_then(|v| v.as_bool())
                    == Some(false) =>
                {
                    Sensitivity::Sensitive
                }
                _ => Sensitivity::Balanced,
            },
            restore_delay: settings
                .get("island.avoidance.restoreDelay")
                .and_then(|v| v.as_u64())
                .unwrap_or(500)
                .clamp(200, 1500),
            detailed: settings
                .get("diagnostics.detailedLogging")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Hidden {
    #[default]
    Visible,
    Automatic,
    Hold,
    Both,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub enabled: bool,
    pub cursor_available: bool,
    pub foreground: &'static str,
    pub region: &'static str,
    pub direction: &'static str,
    pub target: Option<String>,
    pub reason: &'static str,
    pub hidden: Hidden,
    pub click_through: Option<bool>,
    pub shortcut_held: bool,
    pub restoring: bool,
    pub restore_remaining_ms: Option<u64>,
    pub protection: &'static str,
}

pub fn report(app: &AppHandle) -> Report {
    app.state::<AvoidanceState>().report.lock().unwrap().clone()
}

#[derive(Clone, Copy)]
struct Sample {
    point: Point,
    at: u64,
}

#[derive(Default)]
pub struct Avoidance {
    trail: VecDeque<Sample>,
    auto_hidden: bool,
    hold_hidden: bool,
    auto_deadline: Option<u64>,
    hold_deadline: Option<u64>,
    interacting_with_row: bool,
    intent_until: u64,
    reveal_until: u64,
    hide_band: Option<Bounds>,
    last_tick: Option<u64>,
    report: Report,
}

pub struct Input<'a> {
    pub now: u64,
    pub cursor: Option<Point>,
    pub moved: bool,
    pub regions: &'a [Region],
    pub band: Option<Bounds>,
    pub scale: f64,
    pub mouse_down: bool,
    pub interacting: bool,
    pub unavailable: bool,
    pub protected: bool,
}

impl Avoidance {
    pub fn is_hidden(&self) -> bool {
        self.auto_hidden || self.hold_hidden
    }

    pub fn hold_is_active(&self) -> bool {
        self.hold_hidden
    }

    pub fn held_pending(state: &AvoidanceState) -> bool {
        state.hold_pending.load(Ordering::Acquire)
    }

    pub fn reveal_pending(state: &AvoidanceState) -> bool {
        state.reveal.load(Ordering::Acquire)
    }

    pub fn evaluate(
        &mut self,
        app: &AppHandle,
        options: Preferences,
        mut input: Input<'_>,
    ) -> bool {
        let state = app.state::<AvoidanceState>();
        let context = state.context.load(Ordering::Relaxed);
        input.unavailable |= context & UNAVAILABLE != 0;
        input.protected |= context & RESTING == 0 || context & PROTECTED != 0;
        let interrupted = input.cursor.is_none()
            || self
                .last_tick
                .is_some_and(|last| input.now.saturating_sub(last) > 1500);
        self.last_tick = Some(input.now);
        let held = if Self::held_pending(&state) {
            let mut chord = state.hold.lock().unwrap();
            if interrupted || !options.manual || chord.as_ref().is_some_and(|keys| !keys.pressed())
            {
                *chord = None;
                state.hold_pending.store(false, Ordering::Release);
            }
            chord.is_some()
        } else {
            false
        };
        let reveal = state.reveal.swap(false, Ordering::Acquire) && !input.unavailable;
        let old = self.report.hidden;
        self.update(options, input, held, reveal);
        if old != self.report.hidden {
            let _ = app.emit(VISIBILITY_EVENT, self.report.hidden);
            if options.detailed {
                crate::diagnostics::record_throttled(
                    app,
                    "avoidance",
                    std::time::Duration::from_secs(1),
                    "info",
                    "avoidance",
                    &format!(
                        "visibility={:?}, reason={}, region={}, direction={}",
                        self.report.hidden,
                        self.report.reason,
                        self.report.region,
                        self.report.direction
                    ),
                );
            }
        }
        if reveal {
            let _ = app.emit(REVEAL_EVENT, ());
        }
        self.is_hidden()
    }

    pub fn publish_report(&mut self, app: &AppHandle, click_through: Option<bool>) {
        self.report.click_through = click_through;
        let state = app.state::<AvoidanceState>();
        let mut snapshot = state.report.lock().unwrap();
        if *snapshot != self.report {
            snapshot.clone_from(&self.report);
        }
    }

    fn update(&mut self, options: Preferences, input: Input<'_>, held: bool, reveal: bool) {
        let Input {
            now,
            cursor,
            moved,
            regions,
            band,
            scale,
            mouse_down,
            interacting,
            unavailable,
            protected,
        } = input;
        self.report.enabled = options.automatic;
        self.report.cursor_available = cursor.is_some();
        self.report.foreground = if unavailable {
            "suppressed"
        } else if band.is_some() {
            "eligible"
        } else {
            "none"
        };
        self.report.shortcut_held = held;
        self.report.protection = if unavailable {
            "windowHidden"
        } else if interacting || protected {
            "interaction"
        } else {
            "none"
        };

        if unavailable || reveal {
            self.auto_hidden = false;
            self.hold_hidden = false;
            self.auto_deadline = None;
            self.hold_deadline = None;
            self.hide_band = None;
            self.interacting_with_row = false;
            self.intent_until = 0;
            self.trail.clear();
            if reveal {
                self.reveal_until = now + 900;
            }
        }
        if !options.automatic || interacting || protected {
            self.auto_hidden = false;
            self.auto_deadline = None;
        }
        if !options.automatic || unavailable || protected || interacting {
            self.trail.clear();
        }
        if !unavailable && !reveal && held && !self.hold_hidden {
            self.hold_hidden = true;
            self.hide_band = band.or(self.hide_band);
        }

        let was_hidden = self.is_hidden();
        if was_hidden {
            let over_island = cursor.is_none_or(|point| {
                regions
                    .iter()
                    .any(|region| region.bounds.grow(5.0 * scale, 5.0 * scale).contains(point))
            });
            let bands = [band, self.hide_band];
            let in_top_band = cursor.is_some_and(|point| {
                bands
                    .into_iter()
                    .flatten()
                    .any(|area| area.grow(0.0, 5.0 * scale).contains(point))
            });
            let in_group_span = cursor.is_some_and(|(x, _)| {
                let left = regions
                    .iter()
                    .map(|region| region.bounds.left)
                    .fold(f64::INFINITY, f64::min);
                let right = regions
                    .iter()
                    .map(|region| region.bounds.right)
                    .fold(f64::NEG_INFINITY, f64::max);
                (left - 5.0 * scale..=right + 5.0 * scale).contains(&x)
            });
            let unsafe_to_restore = mouse_down || over_island;
            if self.auto_hidden
                && restoration_due(
                    &mut self.auto_deadline,
                    now,
                    options.restore_delay,
                    unsafe_to_restore || in_top_band,
                )
            {
                self.auto_hidden = false;
            }
            if self.hold_hidden
                && restoration_due(
                    &mut self.hold_deadline,
                    now,
                    options.restore_delay,
                    held || unsafe_to_restore || (in_group_span && in_top_band),
                )
            {
                self.hold_hidden = false;
            }
            if !self.is_hidden() {
                self.trail.clear();
                self.intent_until = now + GAP_GRACE;
            }
        } else if options.automatic
            && !unavailable
            && !protected
            && !interacting
            && !mouse_down
            && now >= self.reveal_until
        {
            if let Some(point) = cursor.filter(|_| moved || self.trail.is_empty()) {
                self.track(point, now);
                self.classify(options.sensitivity, point, band, regions, scale, now);
            }
        } else {
            self.report.region = "none";
            self.report.direction = "stationary";
            self.report.target = None;
            self.report.reason = if !options.automatic {
                "disabled"
            } else {
                "protected"
            };
        }

        self.report.hidden = match (self.auto_hidden, self.hold_hidden) {
            (false, false) => Hidden::Visible,
            (true, false) => Hidden::Automatic,
            (false, true) => Hidden::Hold,
            (true, true) => Hidden::Both,
        };
        if self.hold_hidden {
            self.report.reason = if held { "holdPressed" } else { "holdReleased" };
        } else if self.auto_hidden {
            self.report.reason = "sideApproach";
        } else if was_hidden {
            self.report.reason = "restored";
        }
        self.report.restore_remaining_ms = self
            .hold_deadline
            .or(self.auto_deadline)
            .map(|deadline| deadline.saturating_sub(now));
        self.report.restoring = self.report.restore_remaining_ms.is_some();
    }

    fn track(&mut self, point: Point, now: u64) {
        while self
            .trail
            .front()
            .is_some_and(|sample| now.saturating_sub(sample.at) > MOTION_WINDOW)
        {
            self.trail.pop_front();
        }
        if self.trail.len() == MAX_SAMPLES {
            self.trail.pop_front();
        }
        self.trail.push_back(Sample { point, at: now });
    }

    fn classify(
        &mut self,
        sensitivity: Sensitivity,
        point: Point,
        band: Option<Bounds>,
        regions: &[Region],
        scale: f64,
        now: u64,
    ) {
        let (reach, diagonal, bottom_margin, travel) = sensitivity.dimensions();
        let (x, y) = point;
        let first = self.trail.front().map_or(point, |sample| sample.point);
        let (dx, dy) = (x - first.0, y - first.1);
        self.report.direction = if dx.abs() + dy.abs() < 2.0 * scale {
            "stationary"
        } else if dy.abs() > dx.abs() * 1.4 {
            if dy < 0.0 { "up" } else { "down" }
        } else if dy.abs() > dx.abs() * 0.26 {
            "diagonal"
        } else if dx > 0.0 {
            "right"
        } else {
            "left"
        };
        self.report.region = "outside";
        self.report.target = None;

        // A deliberate approach from underneath any pill locks the row across its
        // small inter-pill gaps. Side diagonals start outside this narrower lane.
        let underneath = regions.iter().find(|region| {
            let b = region.bounds;
            x >= b.left - bottom_margin * scale
                && x <= b.right + bottom_margin * scale
                && y >= b.bottom - 3.0 * scale
                && y <= b.bottom + (b.bottom - b.top).clamp(24.0 * scale, 50.0 * scale)
                && (dy < -2.0 * scale || (first.1 >= b.bottom + 4.0 * scale && y < first.1))
        });
        let near_row = regions.iter().any(|region| {
            region
                .bounds
                .grow(24.0 * scale, 20.0 * scale)
                .contains(point)
        });
        if underneath.is_some() || (near_row && self.interacting_with_row) {
            self.interacting_with_row = true;
            self.report.region = "bottom";
            if let Some(region) =
                underneath.or_else(|| regions.iter().find(|r| r.bounds.contains(point)))
            {
                self.report.target = Some(region.target.clone());
            }
            self.report.reason = "islandIntent";
            return;
        }
        if self.interacting_with_row {
            self.interacting_with_row = false;
            self.intent_until = now + GAP_GRACE;
        }
        if now < self.intent_until {
            self.report.reason = "islandIntent";
            return;
        }
        let Some(band) = band else {
            self.report.reason = "noForeground";
            return;
        };
        if !band.contains(point) {
            self.report.reason = "outsideTop";
            return;
        }

        let candidate = regions
            .iter()
            .filter_map(|region| {
                let b = region.bounds;
                if !b.intersects(band)
                    || y < b.top - 10.0 * scale
                    || y > b.bottom + diagonal * scale
                {
                    return None;
                }
                let lead =
                    (b.bottom - b.top).clamp(12.0 * scale, 54.0 * scale) * 0.30 + reach * scale;
                let left = self
                    .trail
                    .iter()
                    .any(|sample| sample.point.0 <= b.left - 4.0 * scale)
                    && x <= b.right
                    && x >= b.left - lead
                    && dx >= travel * scale;
                let right = self
                    .trail
                    .iter()
                    .any(|sample| sample.point.0 >= b.right + 4.0 * scale)
                    && x >= b.left
                    && x <= b.right + lead
                    && dx <= -travel * scale;
                (left || right).then_some((region, left, (x - x.clamp(b.left, b.right)).abs()))
            })
            .min_by(|a, b| a.2.total_cmp(&b.2));

        if let Some((region, left, _)) = candidate {
            self.report.target = Some(region.target.clone());
            self.report.region = match (left, y > region.bounds.bottom) {
                (true, true) => "lowerLeft",
                (false, true) => "lowerRight",
                (true, false) => "left",
                (false, false) => "right",
            };
            self.auto_hidden = true;
            self.hide_band = Some(band);
        } else {
            self.report.reason = if regions.iter().any(|r| r.bounds.intersects(band)) {
                "noSideEntry"
            } else {
                "noOverlap"
            };
        }
    }
}

fn restoration_due(
    deadline: &mut Option<u64>,
    now: u64,
    delay: u64,
    unsafe_position: bool,
) -> bool {
    if unsafe_position {
        *deadline = None;
        return false;
    }
    if now < *deadline.get_or_insert(now + delay) {
        return false;
    }
    *deadline = None;
    true
}

struct HoldKeys {
    modifiers: tauri_plugin_global_shortcut::Modifiers,
    key: Option<i32>,
}

impl HoldKeys {
    fn new(shortcut: &Shortcut) -> Self {
        Self {
            modifiers: shortcut.mods,
            key: virtual_key(&shortcut.key.to_string()),
        }
    }

    #[cfg(windows)]
    fn pressed(&self) -> bool {
        use tauri_plugin_global_shortcut::Modifiers;
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
        };

        let down = |key: i32| unsafe { GetAsyncKeyState(key) as u16 & 0x8000 != 0 };
        (!self.modifiers.contains(Modifiers::CONTROL) || down(i32::from(VK_CONTROL.0)))
            && (!self.modifiers.contains(Modifiers::ALT) || down(i32::from(VK_MENU.0)))
            && (!self.modifiers.contains(Modifiers::SHIFT) || down(i32::from(VK_SHIFT.0)))
            && (!self.modifiers.contains(Modifiers::SUPER)
                || down(i32::from(VK_LWIN.0))
                || down(i32::from(VK_RWIN.0)))
            && self.key.is_none_or(down)
    }

    #[cfg(not(windows))]
    fn pressed(&self) -> bool {
        true
    }
}

fn virtual_key(key: &str) -> Option<i32> {
    for prefix in ["Key", "Digit"] {
        if let Some([byte]) = key.strip_prefix(prefix).map(str::as_bytes) {
            return Some(i32::from(*byte));
        }
    }
    if let Some(n) = key
        .strip_prefix('F')
        .and_then(|n| n.parse::<i32>().ok())
        .filter(|n| (1..=24).contains(n))
    {
        return Some(0x6f + n);
    }
    if let Some(n) = key
        .strip_prefix("Numpad")
        .and_then(|n| n.parse::<i32>().ok())
        .filter(|n| (0..=9).contains(n))
    {
        return Some(0x60 + n);
    }
    Some(match key {
        "Backspace" => 0x08,
        "Tab" => 0x09,
        "Enter" | "NumpadEnter" => 0x0d,
        "Escape" => 0x1b,
        "Space" => 0x20,
        "PageUp" => 0x21,
        "PageDown" => 0x22,
        "End" => 0x23,
        "Home" => 0x24,
        "ArrowLeft" => 0x25,
        "ArrowUp" => 0x26,
        "ArrowRight" => 0x27,
        "ArrowDown" => 0x28,
        "Insert" => 0x2d,
        "Delete" => 0x2e,
        // Punctuation, media and layout-specific keys keep the shortcut
        // provider's native release event plus the modifier/desktop check.
        _ => return None,
    })
}

#[cfg(windows)]
pub fn foreground_top_band(raw: isize, island: &tauri::WebviewWindow) -> Option<Bounds> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    };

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
        if pid == 0
            || pid == std::process::id()
            || IsIconic(hwnd).as_bool()
            || !IsWindowVisible(hwnd).as_bool()
        {
            return None;
        }
        let mut class = [0u16; 64];
        let len = GetClassNameW(hwnd, &mut class).max(0) as usize;
        let shell_classes = [
            "Progman",
            "WorkerW",
            "Shell_TrayWnd",
            "Shell_SecondaryTrayWnd",
        ];
        if shell_classes
            .iter()
            .any(|name| name.encode_utf16().eq(class[..len].iter().copied()))
        {
            return None;
        }

        let mut rect = RECT::default();
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&raw mut rect).cast(),
            size_of::<RECT>() as u32,
        )
        .is_err()
        {
            GetWindowRect(hwnd, &mut rect).ok()?;
        }
        let dpi = GetDpiForWindow(hwnd);
        let scale = monitor.scale_factor().max(f64::from(dpi) / 96.0);
        let top = f64::from(rect.top.max(position.y));
        let left = f64::from(rect.left.max(position.x));
        let right = f64::from(rect.right).min(f64::from(position.x) + f64::from(size.width));
        let bottom = (f64::from(rect.top) + 80.0 * scale)
            .min(f64::from(rect.bottom))
            .min(f64::from(position.y) + f64::from(size.height));
        (left < right && top < bottom).then_some(Bounds {
            left,
            top,
            right,
            bottom,
        })
    }
}

#[cfg(not(windows))]
pub fn foreground_top_band(_: isize, _: &tauri::WebviewWindow) -> Option<Bounds> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bounds(left: f64, top: f64, right: f64, bottom: f64) -> Bounds {
        Bounds {
            left,
            top,
            right,
            bottom,
        }
    }

    fn region(target: &str, x: f64, width: f64) -> Region {
        Region {
            bounds: bounds(x, 5.0, x + width, 40.0),
            target: target.into(),
        }
    }

    fn settings() -> Preferences {
        Preferences {
            automatic: true,
            manual: true,
            sensitivity: Sensitivity::Balanced,
            restore_delay: 500,
            detailed: false,
        }
    }

    fn pointer(regions: &[Region], now: u64, x: f64, y: f64) -> Input<'_> {
        Input {
            now,
            cursor: Some((x, y)),
            moved: true,
            regions,
            band: Some(bounds(10.0, 5.0, 700.0, 85.0)),
            scale: 1.0,
            mouse_down: false,
            interacting: false,
            unavailable: false,
            protected: false,
        }
    }

    #[test]
    fn reaches_each_side_before_the_pointer_enters_the_capsule() {
        let regions = [region("main", 100.0, 110.0)];
        for (a, b, category) in [
            ((60.0, 17.0), (78.0, 17.0), "left"),
            ((250.0, 17.0), (229.0, 17.0), "right"),
            ((42.0, 72.0), (78.0, 49.0), "lowerLeft"),
            ((277.0, 74.0), (227.0, 48.0), "lowerRight"),
        ] {
            let mut state = Avoidance::default();
            state.update(settings(), pointer(&regions, 0, a.0, a.1), false, false);
            assert!(!state.is_hidden());
            state.update(settings(), pointer(&regions, 110, b.0, b.1), false, false);
            assert!(!regions[0].bounds.contains(b));
            assert_eq!(state.report.hidden, Hidden::Automatic, "{category}");
            assert_eq!(state.report.region, category);
        }
    }

    #[test]
    fn bottom_approach_to_a_side_island_locks_the_small_gap_between_islands() {
        let regions = [region("main", 100.0, 110.0), region("music", 224.0, 38.0)];
        let mut state = Avoidance::default();
        for (t, x, y) in [
            (0, 265.0, 111.0),
            (100, 251.0, 68.0),
            (170, 242.0, 33.0),
            (210, 217.0, 30.0),
            (240, 203.0, 28.0),
        ] {
            state.update(settings(), pointer(&regions, t, x, y), false, false);
            assert!(!state.is_hidden(), "at {t} ms");
        }
        assert_eq!(state.report.reason, "islandIntent");
    }

    #[test]
    fn protection_and_sensitivities_affect_real_approaches() {
        let regions = [region("main", 100.0, 110.0)];
        for (sensitivity, triggers) in [
            (Sensitivity::Conservative, false),
            (Sensitivity::Balanced, false),
            (Sensitivity::Sensitive, true),
        ] {
            let mut state = Avoidance::default();
            let options = Preferences {
                sensitivity,
                ..settings()
            };
            state.update(options, pointer(&regions, 0, 40.0, 62.0), false, false);
            state.update(options, pointer(&regions, 50, 58.0, 53.0), false, false);
            assert_eq!(state.is_hidden(), triggers, "incorrect reach for the selected sensitivity");
        }
        let mut state = Avoidance::default();
        state.update(settings(), pointer(&regions, 0, 40.0, 18.0), false, false);
        state.update(
            settings(),
            Input {
                protected: true,
                ..pointer(&regions, 50, 85.0, 18.0)
            },
            false,
            false,
        );
        assert!(!state.is_hidden());
    }

    #[test]
    fn automatic_remains_latched_when_pointer_stops_reverses_or_drags() {
        let regions = [region("main", 100.0, 110.0), region("music", 224.0, 38.0)];
        let mut state = Avoidance::default();
        state.update(settings(), pointer(&regions, 0, 50.0, 18.0), false, false);
        state.update(settings(), pointer(&regions, 200, 78.0, 20.0), false, false);
        for (t, x, y, mouse_down) in [
            (800, 230.0, 28.0, false),
            (1400, 216.0, 45.0, false),
            (2200, 216.0, 115.0, true),
            (2800, 216.0, 115.0, true),
            (2900, 216.0, 115.0, false),
            (3399, 216.0, 115.0, false),
        ] {
            state.update(
                settings(),
                Input {
                    mouse_down,
                    ..pointer(&regions, t, x, y)
                },
                false,
                false,
            );
            assert!(state.is_hidden(), "at {t} ms");
        }
        state.update(
            settings(),
            pointer(&regions, 3400, 216.0, 115.0),
            false,
            false,
        );
        assert!(!state.is_hidden());
    }

    #[test]
    fn manual_is_independent_protects_reminders_and_respects_higher_priority_visibility() {
        let regions = [region("main", 100.0, 110.0)];
        let options = Preferences {
            automatic: false,
            ..settings()
        };
        let mut state = Avoidance::default();
        state.update(
            options,
            Input {
                protected: true,
                ..pointer(&regions, 0, 130.0, 30.0)
            },
            true,
            false,
        );
        assert_eq!(state.report.hidden, Hidden::Hold);
        state.update(options, pointer(&regions, 150, 130.0, 30.0), false, false);
        assert_eq!(state.report.hidden, Hidden::Hold);
        state.update(
            options,
            Input {
                unavailable: true,
                ..pointer(&regions, 1500, 200.0, 120.0)
            },
            false,
            false,
        );
        assert!(!state.is_hidden());
        assert_eq!(state.report.protection, "windowHidden");
    }

    #[test]
    fn reveal_clears_transient_reasons_and_then_rearms() {
        let regions = [region("main", 100.0, 110.0)];
        let mut state = Avoidance::default();
        state.update(settings(), pointer(&regions, 0, 50.0, 20.0), false, false);
        state.update(settings(), pointer(&regions, 60, 82.0, 20.0), false, false);
        state.update(settings(), pointer(&regions, 65, 82.0, 20.0), true, false);
        assert_eq!(state.report.hidden, Hidden::Both);
        state.update(settings(), pointer(&regions, 100, 82.0, 20.0), false, true);
        assert!(!state.is_hidden());
        state.update(settings(), pointer(&regions, 400, 94.0, 20.0), false, false);
        assert!(!state.is_hidden());
        state.update(
            settings(),
            pointer(&regions, 1050, 54.0, 20.0),
            false,
            false,
        );
        state.update(
            settings(),
            pointer(&regions, 1120, 82.0, 20.0),
            false,
            false,
        );
        assert!(state.is_hidden());
    }

    #[test]
    fn moving_and_scaling_to_a_negative_origin_monitor_preserves_independent_bounds() {
        let origin = (-1920.0, -1080.0);
        let scale = 1.5;
        let mut regions = [region("main", 100.0, 110.0), region("music", 224.0, 38.0)];
        for region in &mut regions {
            region.bounds = region.bounds.screen(origin.0, origin.1, scale);
        }
        let monitor = bounds(10.0, 5.0, 700.0, 85.0).screen(origin.0, origin.1, scale);
        let mut state = Avoidance::default();
        for (t, x, y) in [(0, 308.0, 30.0), (100, 281.0, 43.0)] {
            state.update(
                settings(),
                Input {
                    scale,
                    band: Some(monitor),
                    ..pointer(&regions, t, origin.0 + x * scale, origin.1 + y * scale)
                },
                false,
                false,
            );
        }
        assert_eq!(state.report.target.as_deref(), Some("music"));
        assert!(state.is_hidden());
    }

    #[test]
    fn common_hold_keys_have_native_release_fallback() {
        assert_eq!(virtual_key("KeyJ"), Some(0x4a));
        assert_eq!(virtual_key("Digit5"), Some(0x35));
        assert_eq!(virtual_key("F24"), Some(0x87));
        assert_eq!(virtual_key("Numpad3"), Some(0x63));
    }
}
