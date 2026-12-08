//! Short alert sounds: Windows' own (the calendar chime) and audio files (the
//! Claude Code alerts, MP3 / WAV / WMA through MCI), plus a picker for them.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use tauri::{AppHandle, Manager};

/// One of Windows' sounds by alias (`HKCU\AppEvents\EventLabels`), e.g.
/// "Notification.Reminder"; nothing when the user turned it off.
pub fn system(alias: &str) {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Media::Audio::{PlaySoundW, SND_ALIAS, SND_ASYNC, SND_NODEFAULT};
        let alias = windows::core::HSTRING::from(alias);
        let _ = PlaySoundW(&alias, None, SND_ALIAS | SND_ASYNC | SND_NODEFAULT);
    }
    #[cfg(not(windows))]
    let _ = alias;
}

/// Plays an audio file in the background; overlapping calls play together.
pub fn file(path: &Path) {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let alias = format!("island-sound-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let path = path.to_string_lossy().replace('"', "");
    std::thread::spawn(move || {
        // `wait` blocks this thread until the end, so the device can be closed.
        if mci(&format!("open \"{path}\" type mpegvideo alias {alias}")) {
            mci(&format!("play {alias} wait"));
            mci(&format!("close {alias}"));
        } else {
            log::warn!("sound: can't play {path}");
        }
    });
}

#[cfg(windows)]
fn mci(command: &str) -> bool {
    use windows::Win32::Media::Multimedia::mciSendStringW;
    let command = windows::core::HSTRING::from(command);
    unsafe { mciSendStringW(&command, None, None) == 0 }
}

#[cfg(not(windows))]
fn mci(_command: &str) -> bool {
    false
}

/// A sound shipped with the app, written next to its data on first use (MCI
/// plays files, not memory).
pub fn bundled(app: &AppHandle, name: &str, bytes: &[u8]) -> Option<PathBuf> {
    let path = app.path().app_data_dir().ok()?.join("sounds").join(name);
    if std::fs::metadata(&path).is_ok_and(|m| m.len() == bytes.len() as u64) {
        return Some(path);
    }
    std::fs::create_dir_all(path.parent()?).ok()?;
    std::fs::write(&path, bytes).ok()?;
    Some(path)
}

/// Windows' "Open" dialog for an audio file; `None` when cancelled. Blocks
/// until the user picks.
pub fn pick(app: &AppHandle) -> Option<String> {
    #[cfg(windows)]
    {
        // The dialog owns the active app window and runs on an ephemeral STA
        // thread so it cannot stall the provider or frontend event loop.
        let owner = app
            .get_webview_window(crate::settings::SETTINGS_LABEL)
            .or_else(|| app.get_webview_window(crate::window::ISLAND_LABEL))
            .and_then(|window| window.hwnd().ok())
            .map(|hwnd| hwnd.0 as isize);
        crate::diagnostics::record(app, "info", "file-picker", "Audio file picker opened.");
        let result = std::thread::Builder::new()
            .name("island-audio-picker".into())
            .spawn(move || unsafe { pick_on_this_thread(owner) })
            .ok()?
            .join()
            .ok()
            .flatten();
        crate::diagnostics::record(
            app,
            "info",
            "file-picker",
            if result.is_some() { "Audio file picker completed." } else { "Audio file picker was cancelled or failed." },
        );
        result
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        None
    }
}

#[cfg(windows)]
unsafe fn pick_on_this_thread(owner: Option<isize>) -> Option<String> {
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, SIGDN_FILESYSPATH};
    use windows::Win32::UI::Input::KeyboardAndMouse::{EnableWindow, IsWindowEnabled};
    use windows::core::w;

    unsafe {
        let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        struct Apartment(bool);
        impl Drop for Apartment {
            fn drop(&mut self) {
                if self.0 { unsafe { CoUninitialize() } }
            }
        }
        let _apartment = Apartment(initialized);
        let owner = owner.map(|raw| HWND(raw as *mut _));
        let was_enabled = owner.is_some_and(|hwnd| IsWindowEnabled(hwnd).as_bool());
        struct RestoreOwner(Option<HWND>, bool);
        impl Drop for RestoreOwner {
            fn drop(&mut self) {
                if let Some(hwnd) = self.0
                    && self.1
                    && unsafe { !IsWindowEnabled(hwnd).as_bool() }
                {
                    unsafe { let _ = EnableWindow(hwnd, true); }
                }
            }
        }
        let _restore_owner = RestoreOwner(owner, was_enabled);
        let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
        let filters = [COMDLG_FILTERSPEC {
            pszName: w!("Audio (MP3, WAV, WMA)"),
            pszSpec: w!("*.mp3;*.wav;*.wma"),
        }];
        dialog.SetFileTypes(&filters).ok()?;
        // Err when cancelled.
        dialog.Show(owner).ok()?;
        let name = dialog.GetResult().ok()?.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
        let path = name.to_string().ok();
        CoTaskMemFree(Some(name.0 as _));
        path
    }
}
