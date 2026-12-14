//! Owned, bounded native file picker used by upload and import flows.
//! The dialog runs on a short-lived STA worker and never logs file paths.

use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::Serialize;
use tauri::{AppHandle, WebviewWindow};

const DEFAULT_MAX_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFile {
    name: String,
    mime: String,
    size: u64,
    base64: String,
}

#[tauri::command]
pub async fn pick_file(
    app: AppHandle,
    window: WebviewWindow,
    kind: String,
    max_bytes: Option<u64>,
) -> Result<Option<PickedFile>, String> {
    let max_bytes = max_bytes.unwrap_or(DEFAULT_MAX_BYTES).clamp(1, DEFAULT_MAX_BYTES);
    let kind = PickerKind::parse(&kind).ok_or("Unsupported file picker type")?;
    let owner = window
        .hwnd()
        .map_err(|_| "Could not attach file picker to the application window")?
        .0 as isize;
    crate::diagnostics::record(&app, "info", "file-picker", "Native file picker opened.");
    crate::diagnostics::record(&app, "info", "file-picker", "Picker request dispatched away from the UI thread.");

    let picker_app = app.clone();
    let worker_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let picker_thread = std::thread::Builder::new()
            .name("island-file-picker".into())
            .spawn(move || pick_and_read(owner, kind, max_bytes, worker_app))
            .map_err(|_| "Could not start file picker".to_string())?;
        picker_thread.join().map_err(|_| "File picker stopped unexpectedly".to_string())?
    })
    .await
    .map_err(|_| "File picker worker stopped unexpectedly")?;

    match result {
        Ok(Some(file)) => {
            crate::diagnostics::record(&picker_app, "info", "file-picker", "File picker completed successfully.");
            Ok(Some(file))
        }
        Ok(None) => {
            crate::diagnostics::record(&picker_app, "info", "file-picker", "File picker was cancelled.");
            Ok(None)
        }
        Err(error) => {
            crate::diagnostics::record(&picker_app, "error", "file-picker", "File picker failed while reading a selected file.");
            Err(error.to_string())
        }
    }
}

#[derive(Clone, Copy)]
enum PickerKind {
    Plugin,
    Schedule,
    SettingsBackup,
    Image,
    Sound,
    Text,
}

impl PickerKind {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "plugin" => Some(Self::Plugin),
            "schedule" => Some(Self::Schedule),
            "settings-backup" => Some(Self::SettingsBackup),
            "image" => Some(Self::Image),
            "sound" => Some(Self::Sound),
            "text" => Some(Self::Text),
            _ => None,
        }
    }

    #[cfg(windows)]
    fn filter(self) -> (&'static str, &'static str) {
        match self {
            Self::Plugin => ("Plugin package (JSON)", "*.json;*.island-plugin.json"),
            Self::Schedule => ("Schedule (CSV, Excel)", "*.csv;*.xlsx"),
            Self::SettingsBackup => ("Island settings (JSON)", "*.json"),
            Self::Image => ("Images", "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.tif;*.tiff;*.avif;*.heic;*.heif;*.svg;*.ico"),
            Self::Sound => ("Audio (MP3, WAV, WMA)", "*.mp3;*.wav;*.wma"),
            Self::Text => ("Text and Markdown", "*.txt;*.md"),
        }
    }

    fn accepts(self, extension: &str) -> bool {
        let extension = extension.to_ascii_lowercase();
        match self {
            Self::Plugin | Self::SettingsBackup => extension == "json",
            Self::Schedule => matches!(extension.as_str(), "csv" | "xlsx"),
            Self::Image => matches!(
                extension.as_str(),
                "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "tif" | "tiff" | "avif" | "heic" | "heif" | "svg" | "ico"
            ),
            Self::Sound => matches!(extension.as_str(), "mp3" | "wav" | "wma"),
            Self::Text => matches!(extension.as_str(), "txt" | "md"),
        }
    }
}

fn picked_file(path: &std::path::Path, kind: PickerKind, max_bytes: u64) -> Result<PickedFile, String> {
    let extension = path.extension().and_then(|value| value.to_str()).unwrap_or_default();
    if !kind.accepts(extension) {
        return Err("The selected file type is not supported".into());
    }
    let metadata = std::fs::metadata(path).map_err(|_| "Could not read the selected file")?;
    if !metadata.is_file() || metadata.len() > max_bytes {
        return Err("The selected file exceeds the allowed size".into());
    }
    let bytes = std::fs::read(path).map_err(|_| "Could not read the selected file")?;
    let name = path.file_name().and_then(|value| value.to_str()).unwrap_or("file").to_string();
    let mime = match extension.to_ascii_lowercase().as_str() {
        "csv" => "text/csv",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        "avif" => "image/avif",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "wma" => "audio/x-ms-wma",
        "txt" => "text/plain",
        "md" => "text/markdown",
        _ => "application/json",
    };
    Ok(PickedFile { name, mime: mime.into(), size: bytes.len() as u64, base64: STANDARD.encode(bytes) })
}

#[cfg(windows)]
fn pick_and_read(
    owner: isize,
    kind: PickerKind,
    max_bytes: u64,
    app: AppHandle,
) -> Result<Option<PickedFile>, String> {
    choose_paths(owner, Some(kind), false, false, app)?
        .first()
        .map(|path| picked_file(path, kind, max_bytes))
        .transpose()
}

pub(crate) async fn pick_settings_path(
    window: WebviewWindow,
    save_backup: bool,
) -> Result<Option<std::path::PathBuf>, String> {
    use tauri::Manager;
    let owner = window.hwnd().map_err(|_| "Could not attach file picker")?.0 as isize;
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::Builder::new()
            .name("island-settings-file-picker".into())
            .spawn(move || {
                choose_paths(owner, Some(PickerKind::SettingsBackup), false, save_backup, app)
                    .map(|paths| paths.into_iter().next())
            })
            .map_err(|_| "Could not start file picker".to_string())?
            .join()
            .map_err(|_| "File picker stopped unexpectedly".to_string())?
    })
    .await
    .map_err(|_| "File picker worker stopped unexpectedly".to_string())?
}

pub async fn pick_paths(
    window: WebviewWindow,
    folders: bool,
) -> Result<Vec<std::path::PathBuf>, String> {
    use tauri::Manager;
    let owner = window.hwnd().map_err(|_| "Could not attach file picker")?.0 as isize;
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || choose_paths(owner, None, folders, false, app))
        .await
        .map_err(|_| "File picker worker stopped unexpectedly".to_string())?
}

#[cfg(windows)]
fn choose_paths(
    owner: isize,
    kind: Option<PickerKind>,
    folders: bool,
    save_backup: bool,
    app: AppHandle,
) -> Result<Vec<std::path::PathBuf>, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
        CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{EnableWindow, IsWindowEnabled};
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{
        FOS_ALLOWMULTISELECT, FOS_FORCEFILESYSTEM, FOS_OVERWRITEPROMPT, FOS_PICKFOLDERS, FileOpenDialog,
        FileSaveDialog, IFileDialog, IFileOpenDialog, IFileSaveDialog, SIGDN_FILESYSPATH,
    };
    use windows::core::{HRESULT, Interface, PCWSTR, w};

    struct Apartment(bool);
    impl Drop for Apartment {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() }
            }
        }
    }
    struct RestoreOwner(HWND, bool, AppHandle);
    impl Drop for RestoreOwner {
        fn drop(&mut self) {
            unsafe {
                if self.1 && !IsWindowEnabled(self.0).as_bool() {
                    let _ = EnableWindow(self.0, true);
                }
                crate::diagnostics::record(
                    &self.2,
                    "info",
                    "file-picker",
                    &format!(
                        "Native picker owner enabled after close: {}.",
                        IsWindowEnabled(self.0).as_bool()
                    ),
                );
            }
        }
    }

    unsafe {
        let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let _apartment = Apartment(initialized);
        let owner = HWND(owner as *mut _);
        let owner_enabled = owner.0.is_null() || IsWindowEnabled(owner).as_bool();
        crate::diagnostics::record(
            &app,
            "info",
            "file-picker",
            &format!("Native picker owner enabled before open: {owner_enabled}."),
        );
        let restore_owner = RestoreOwner(owner, owner_enabled, app.clone());
        let dialog: IFileDialog = if save_backup {
            let save: IFileSaveDialog = CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)
                .map_err(|_| "Could not create the native save dialog")?;
            save.SetFileName(w!("Island-settings.json")).map_err(|_| "Could not name the backup")?;
            save.SetDefaultExtension(w!("json")).map_err(|_| "Could not configure the native save dialog")?;
            save.cast()
        } else {
            let open: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                .map_err(|_| "Could not create the native file picker")?;
            open.cast()
        }.map_err(|_| "Could not open the native dialog")?;
        if let Some(kind) = kind {
            let (label, pattern) = kind.filter();
            let label = windows::core::HSTRING::from(label);
            let pattern = windows::core::HSTRING::from(pattern);
            let filters = [COMDLG_FILTERSPEC {
                pszName: PCWSTR(label.as_ptr()),
                pszSpec: PCWSTR(pattern.as_ptr()),
            }];
            dialog
                .SetFileTypes(&filters)
                .map_err(|_| "Could not configure the native file picker")?;
        }
        let extra = if save_backup {
            FOS_OVERWRITEPROMPT
        } else if folders {
            FOS_PICKFOLDERS
        } else if kind.is_none() {
            FOS_ALLOWMULTISELECT
        } else {
            Default::default()
        };
        let options = dialog
            .GetOptions()
            .map_err(|_| "Could not read file picker options")?;
        dialog
            .SetOptions(options | FOS_FORCEFILESYSTEM | extra)
            .map_err(|_| "Could not configure the native file picker")?;
        crate::diagnostics::record(
            &app,
            "info",
            "file-picker",
            "Native file picker modal state entered.",
        );
        if let Err(error) = dialog.Show((!owner.0.is_null()).then_some(owner)) {
            crate::diagnostics::record(
                &app,
                "info",
                "file-picker",
                "Native file picker modal state exited.",
            );
            if error.code() == HRESULT(0x8007_04C7u32 as i32) {
                drop(restore_owner);
                return Ok(Vec::new());
            }
            return Err("The native file picker could not open".into());
        }
        crate::diagnostics::record(
            &app,
            "info",
            "file-picker",
            "Native file picker modal state exited.",
        );
        if save_backup {
            let item = dialog.GetResult().map_err(|_| "The selected file could not be read")?;
            let name = item.GetDisplayName(SIGDN_FILESYSPATH)
                .map_err(|_| "The selected file path could not be read")?;
            let path = name.to_string();
            CoTaskMemFree(Some(name.0 as _));
            return Ok(vec![path.map_err(|_| "The selected file path was invalid")?.into()]);
        }
        let open: IFileOpenDialog = dialog.cast().map_err(|_| "The selected files could not be read")?;
        let items = open
            .GetResults()
            .map_err(|_| "The selected files could not be read")?;
        let count = items
            .GetCount()
            .map_err(|_| "The selected files could not be read")?;
        if count > 64 {
            return Err("Select at most 64 files at a time".into());
        }
        let mut paths = Vec::with_capacity(count as usize);
        for index in 0..count {
            let item = items
                .GetItemAt(index)
                .map_err(|_| "The selected file could not be read")?;
            let name = item
                .GetDisplayName(SIGDN_FILESYSPATH)
                .map_err(|_| "The selected file path could not be read")?;
            let path_string = name.to_string();
            CoTaskMemFree(Some(name.0 as _));
            paths.push(
                path_string
                    .map_err(|_| "The selected file path was invalid")?
                    .into(),
            );
        }
        drop(restore_owner);
        Ok(paths)
    }
}

#[cfg(not(windows))]
fn pick_and_read(_: isize, _: PickerKind, _: u64, _: AppHandle) -> Result<Option<PickedFile>, String> {
    Err("Native file selection is only available in the Windows application".into())
}

#[cfg(test)]
mod tests {
    use super::{PickerKind, picked_file};

    #[test]
    fn picker_kinds_limit_extensions_to_supported_files() {
        assert!(PickerKind::parse("image").unwrap().accepts("PNG"));
        assert!(PickerKind::parse("schedule").unwrap().accepts("xlsx"));
        assert!(!PickerKind::parse("schedule").unwrap().accepts("exe"));
        assert!(PickerKind::parse("image").unwrap().accepts("jpeg"));
        assert!(PickerKind::parse("sound").unwrap().accepts("wav"));
        assert!(PickerKind::parse("text").unwrap().accepts("md"));
        assert!(!PickerKind::parse("text").unwrap().accepts("exe"));
        assert!(PickerKind::parse("plugin").unwrap().accepts("json"));
        assert!(PickerKind::parse("unknown").is_none());
    }

    #[test]
    fn file_size_is_checked_before_loading_file_content() {
        let path = std::env::temp_dir().join("island-picker-size-test.png");
        std::fs::write(&path, b"12345").unwrap();
        assert!(picked_file(&path, PickerKind::Image, 4).is_err());
        assert!(picked_file(&path, PickerKind::Image, 5).is_ok());
        let _ = std::fs::remove_file(path);
    }
}
