//! Observe Windows state only. No network probes, typed text or key history.

use std::time::Duration;
use tauri::Manager;
use windows::Networking::Connectivity::{NetworkConnectivityLevel, NetworkInformation};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::Win32::UI::Input::{
    Ime::ImmGetDefaultIMEWnd,
    KeyboardAndMouse::{GetAsyncKeyState, GetKeyboardLayout, VK_CAPITAL},
};
use windows::Win32::UI::WindowsAndMessaging::{
    GUITHREADINFO, GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId,
    SMTO_ABORTIFHUNG, SMTO_BLOCK, SendMessageTimeoutW, WM_IME_CONTROL,
};

use super::{Activities, Activity};
use crate::{i18n, settings::Settings};

const CAPS_POLL: Duration = Duration::from_millis(40);
const INPUT_POLL: Duration = Duration::from_millis(280);
const NETWORK_POLL: Duration = Duration::from_millis(900);
const SHOW_FOR: Duration = Duration::from_millis(1750);
// Obtain the status only; never set conversion state or intercept input.
const IMC_GETCONVERSIONMODE: usize = 0x0001;
const IMC_GETOPENSTATUS: usize = 0x0005;
const IME_CMODE_NATIVE: usize = 1;

pub(super) fn enabled(activities: &Activities, key: &str) -> bool {
    activities
        .app()
        .state::<Settings>()
        .get(key)
        .and_then(|value| value.as_bool())
        .unwrap_or(true)
}

pub fn watch_input(activities: Activities) {
    let mut input = StableState::default();
    loop {
        if enabled(&activities, "activities.systemInput") {
            let sample = keep_last_known_mode(input.last, read_input());
            if let Some(mode) = input.observe(sample, 2) {
                let key = match mode {
                    InputMode::Chinese => "system.input.chinese",
                    InputMode::English => "system.input.english",
                    InputMode::ChineseLayout => "system.input.chineseLayout",
                    InputMode::EnglishLayout => "system.input.englishLayout",
                    InputMode::Other => {
                        std::thread::sleep(INPUT_POLL);
                        continue;
                    }
                };
                show(&activities, "system.input", "systemInput", key, "text");
            }
        } else {
            input = StableState::default();
        }
        std::thread::sleep(INPUT_POLL);
    }
}

// Windows only exposes the toggle status for a thread's own input queue. A
// background island cannot tell reliably whether an IME consumed the lock
// transition. Show that Caps Lock was pressed, never a guessed on/off state.
pub fn watch_caps_lock(activities: Activities) {
    let mut previous = None;
    loop {
        if !enabled(&activities, "activities.systemInput") {
            previous = None;
            std::thread::sleep(Duration::from_secs(1));
            continue;
        }
        // Only sample the physical Caps Lock key, never any other key or
        // text. Sign bit = currently down. Ignore the unreliable low bit.
        let down = (unsafe { GetAsyncKeyState(i32::from(VK_CAPITAL.0)) }) < 0;
        if caps_press(&mut previous, down) {
            show(
                &activities,
                "system.caps",
                "systemInput",
                "system.input.capsChanged",
                "⇪",
            );
        }
        std::thread::sleep(CAPS_POLL);
    }
}

fn caps_press(previous: &mut Option<bool>, down: bool) -> bool {
    previous.replace(down) == Some(false) && down
}

pub fn watch_network(activities: Activities) {
    if unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_err() {
        return;
    }
    let mut state = StableState::default();
    loop {
        if enabled(&activities, "activities.systemNetwork") {
            if let Some(connected) = state.observe(read_network().ok(), 2) {
                let key = if connected {
                    "system.network.connected"
                } else {
                    "system.network.disconnected"
                };
                let id = if connected { "system.network" } else { "system.network.offline" };
                // Replace the previous network toast, not stack two contradictory states.
                activities.remove(if connected { "system.network.offline" } else { "system.network" });
                show(&activities, id, "systemNetwork", key, "wifi");
            }
        } else {
            state = StableState::default();
        }
        std::thread::sleep(NETWORK_POLL);
    }
}

/// Ignore initial samples, unavailable readings and transient one-sample flips.
struct StableState<T> {
    last: Option<T>,
    pending: Option<(T, u8)>,
}

impl<T> Default for StableState<T> {
    fn default() -> Self {
        Self {
            last: None,
            pending: None,
        }
    }
}

impl<T: Copy + Eq> StableState<T> {
    fn observe(&mut self, sample: Option<T>, required: u8) -> Option<T> {
        let Some(sample) = sample else {
            self.pending = None;
            return None;
        };
        if self.last == Some(sample) {
            self.pending = None;
            return None;
        }
        let count = match self.pending {
            Some((value, count)) if value == sample => count.saturating_add(1),
            _ => 1,
        };
        if count < required {
            self.pending = Some((sample, count));
            return None;
        }
        self.pending = None;
        self.last.replace(sample).map(|_| sample)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum InputMode {
    Chinese,
    English,
    ChineseLayout,
    EnglishLayout,
    Other,
}

fn keep_last_known_mode(
    previous: Option<InputMode>,
    current: Option<InputMode>,
) -> Option<InputMode> {
    // Focusing a field/window that doesn't expose IME mode is not a
    // Windows keyboard-layout change. Avoid Chinese → layout → Chinese flashes.
    match (previous, current) {
        (Some(InputMode::Chinese | InputMode::English), Some(InputMode::ChineseLayout)) => None,
        _ => current,
    }
}

fn read_input() -> Option<InputMode> {
    let foreground = unsafe { GetForegroundWindow() };
    if foreground.is_invalid() {
        return None;
    }
    let thread = unsafe { GetWindowThreadProcessId(foreground, None) };
    if thread == 0 {
        return None;
    }
    let layout = unsafe { GetKeyboardLayout(thread) };
    if layout.0.is_null() {
        return None;
    }
    // Low word is LANGID; the low 10 bits are the primary language.
    let language = layout.0 as usize & 0x03ff;
    Some(match language {
        0x04 => read_chinese_mode(thread, foreground).unwrap_or(InputMode::ChineseLayout),
        0x09 => InputMode::EnglishLayout,
        _ => InputMode::Other,
    })
}

fn read_chinese_mode(thread: u32, foreground: HWND) -> Option<InputMode> {
    let mut info = GUITHREADINFO {
        cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
        ..Default::default()
    };
    unsafe { GetGUIThreadInfo(thread, &mut info) }.ok()?;
    if info.hwndFocus.is_invalid() || info.hwndActive != foreground {
        return None;
    }
    let ime = unsafe { ImmGetDefaultIMEWnd(info.hwndFocus) };
    if ime.is_invalid() {
        return None;
    }
    // Legacy IME compatibility window. An unsupported/closed IME can also
    // return zero here, so only report a mode when it confirms it is open.
    if query_ime(ime, IMC_GETOPENSTATUS)? != 1 {
        return None;
    }
    let mode = query_ime(ime, IMC_GETCONVERSIONMODE)?;
    Some(if mode & IME_CMODE_NATIVE != 0 {
        InputMode::Chinese
    } else {
        InputMode::English
    })
}

fn query_ime(ime: HWND, command: usize) -> Option<usize> {
    let mut value = 0;
    let delivered = unsafe {
        SendMessageTimeoutW(
            ime,
            WM_IME_CONTROL,
            WPARAM(command),
            LPARAM(0),
            SMTO_ABORTIFHUNG | SMTO_BLOCK,
            30,
            Some(&mut value),
        )
    };
    (delivered.0 != 0).then_some(value)
}

fn read_network() -> windows::core::Result<bool> {
    // Ask the OS about connectivity profiles, not an external site. A LAN
    // without internet is still a connected network.
    if let Ok(profile) = NetworkInformation::GetInternetConnectionProfile()
        && profile.GetNetworkConnectivityLevel()? != NetworkConnectivityLevel::None
    {
        return Ok(true);
    }
    let profiles = NetworkInformation::GetConnectionProfiles()?;
    for i in 0..profiles.Size()? {
        if profiles.GetAt(i)?.GetNetworkConnectivityLevel()? != NetworkConnectivityLevel::None {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(super) fn show(activities: &Activities, id: &str, source: &str, key: &str, icon: &str) {
    let mut alert = Activity::alert(id, source, SHOW_FOR);
    alert.title = i18n::t(activities.app(), key);
    alert.icon = Some(icon.into());
    alert.priority = 80;
    // Standard compact activity: no expanded toolbar, and no persistent state.
    activities.upsert(alert);
}

#[cfg(test)]
mod tests {
    use super::{InputMode, StableState, caps_press, keep_last_known_mode};

    #[test]
    fn missing_ime_status_is_not_a_language_switch() {
        use InputMode::{Chinese, ChineseLayout, English, EnglishLayout};
        assert!(keep_last_known_mode(Some(Chinese), Some(ChineseLayout)).is_none());
        assert!(keep_last_known_mode(Some(English), Some(ChineseLayout)).is_none());
        assert!(keep_last_known_mode(Some(Chinese), Some(EnglishLayout)) == Some(EnglishLayout));
        assert!(
            keep_last_known_mode(Some(EnglishLayout), Some(ChineseLayout)) == Some(ChineseLayout)
        );
    }

    #[test]
    fn caps_lock_emits_once_per_press_without_a_startup_alert() {
        let mut previous = None;
        for down in [true, true, false, false] {
            assert!(!caps_press(&mut previous, down));
        }
        assert!(caps_press(&mut previous, true));
        assert!(!caps_press(&mut previous, true));
        assert!(!caps_press(&mut previous, false));
        assert!(caps_press(&mut previous, true));
    }

    #[test]
    fn starts_silently_and_never_repeats_identical_or_missing_readings() {
        let mut monitor = StableState::default();
        assert_eq!(monitor.observe(Some(true), 2), None);
        assert_eq!(monitor.observe(Some(true), 2), None);
        assert_eq!(monitor.observe(Some(true), 2), None);
        assert_eq!(monitor.observe(None, 2), None);
        assert_eq!(monitor.observe(Some(true), 2), None);
    }

    #[test]
    fn emits_only_after_a_confirmed_change_and_debounces_flapping() {
        let mut monitor = StableState::default();
        for sample in [Some(false), Some(false), Some(true), None, Some(true)] {
            assert_eq!(monitor.observe(sample, 2), None);
        }
        assert_eq!(monitor.observe(Some(true), 2), Some(true));
        assert_eq!(monitor.observe(Some(false), 2), None);
        assert_eq!(monitor.observe(Some(true), 2), None);
        assert_eq!(monitor.observe(Some(false), 2), None);
        assert_eq!(monitor.observe(Some(false), 2), Some(false));
    }
}
