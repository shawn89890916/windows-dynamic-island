//! Running timer state is device-local, separate from exportable preferences.
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tokio::sync::oneshot;

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Hydration,
    Timer,
}

impl Kind {
    fn file(self) -> &'static str {
        match self {
            Self::Hydration => "hydration-runtime.json",
            Self::Timer => "timer-runtime.json",
        }
    }

    fn max_bytes(self) -> usize {
        match self {
            Self::Hydration => 2048,
            Self::Timer => 256 * 1024,
        }
    }
}

pub struct TimerRuntime {
    directory: Option<PathBuf>,
    write_lock: Mutex<()>,
    flush_lock: tokio::sync::Mutex<()>,
    flush_request: AtomicU32,
    pending_flush: Mutex<Option<(u32, oneshot::Sender<bool>)>>,
}

impl TimerRuntime {
    pub fn new(app: &AppHandle) -> Self {
        Self {
            directory: app.path().app_config_dir().ok(),
            write_lock: Mutex::new(()),
            flush_lock: tokio::sync::Mutex::new(()),
            flush_request: AtomicU32::new(0),
            pending_flush: Mutex::new(None),
        }
    }

    fn path(&self, kind: Kind) -> Result<PathBuf, String> {
        self.directory
            .as_ref()
            .map(|dir| dir.join(kind.file()))
            .ok_or_else(|| "Timer runtime directory unavailable".into())
    }
}

fn load(path: &Path, kind: Kind) -> Result<Option<Value>, String> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("Could not open timer state".into()),
    };
    let mut raw = Vec::new();
    file.take((kind.max_bytes() + 1) as u64)
        .read_to_end(&mut raw)
        .map_err(|_| "Could not read timer state")?;
    if raw.len() > kind.max_bytes() {
        return Err("Timer state is too large".into());
    }
    let value: Value = serde_json::from_slice(&raw).map_err(|_| "Invalid timer state")?;
    if !value.is_object() {
        return Err("Invalid timer state".into());
    }
    Ok(Some(value))
}

fn save(path: &Path, kind: Kind, value: &Value) -> Result<(), String> {
    if !value.is_object() {
        return Err("Invalid timer state".into());
    }
    let raw = serde_json::to_vec(value).map_err(|_| "Invalid timer state")?;
    if raw.len() > kind.max_bytes() {
        return Err("Timer state is too large".into());
    }
    crate::settings::persist_file(path, &path.with_extension("tmp"), &raw)
}

fn island_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == crate::window::ISLAND_LABEL {
        Ok(())
    } else {
        Err("Timer state is only available to the island window".into())
    }
}

#[tauri::command]
pub fn load_timer_runtime(
    window: WebviewWindow,
    runtime: State<'_, TimerRuntime>,
    kind: Kind,
) -> Result<Option<Value>, String> {
    island_window(&window)?;
    load(&runtime.path(kind)?, kind)
}

#[tauri::command]
pub fn save_timer_runtime(
    window: WebviewWindow,
    runtime: State<'_, TimerRuntime>,
    kind: Kind,
    value: Value,
) -> Result<(), String> {
    island_window(&window)?;
    let _guard = runtime.write_lock.lock().map_err(|_| "Timer state busy")?;
    save(&runtime.path(kind)?, kind, &value)
}

/// Give the island webview a bounded chance to mirror its last timer action.
/// About and tray updates use the same native path, not the settings window.
pub async fn flush_before_restart(app: &AppHandle) {
    let Some(runtime) = app.try_state::<TimerRuntime>() else {
        return;
    };
    let Some(window) = app.get_webview_window(crate::window::ISLAND_LABEL) else {
        return;
    };
    let _lock = runtime.flush_lock.lock().await;
    let request = runtime.flush_request.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = oneshot::channel();
    *runtime.pending_flush.lock().unwrap() = Some((request, tx));
    let saved = if window
        .emit_to(window.label(), "island://flush-timer-runtime", request)
        .is_ok()
    {
        matches!(
            tokio::time::timeout(Duration::from_secs(1), rx).await,
            Ok(Ok(true))
        )
    } else {
        false
    };
    runtime.pending_flush.lock().unwrap().take();
    if !saved {
        log::warn!("Could not confirm the final timer checkpoint before restart");
    }
}

#[tauri::command]
pub fn confirm_timer_runtime_flush(
    window: WebviewWindow,
    runtime: State<'_, TimerRuntime>,
    request: u32,
    saved: bool,
) -> Result<(), String> {
    island_window(&window)?;
    let mut pending = runtime
        .pending_flush
        .lock()
        .map_err(|_| "Timer state busy")?;
    if pending.as_ref().is_some_and(|(id, _)| *id == request)
        && let Some((_, sender)) = pending.take()
    {
        let _ = sender.send(saved);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durable_timer_files_are_separate_bounded_and_keep_the_previous_good_value() {
        let dir = std::env::temp_dir().join(format!(
            "island-timer-runtime-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let hydration = dir.join(Kind::Hydration.file());
        let timer = dir.join(Kind::Timer.file());
        assert_eq!(load(&hydration, Kind::Hydration).unwrap(), None);
        let paused = serde_json::json!({"pausedRemaining": 12000});
        save(&hydration, Kind::Hydration, &paused).unwrap();
        assert_eq!(
            load(&hydration, Kind::Hydration).unwrap(),
            Some(paused.clone())
        );
        assert_eq!(load(&timer, Kind::Timer).unwrap(), None);
        assert!(save(&hydration, Kind::Hydration, &serde_json::json!([])).is_err());
        assert!(
            save(
                &hydration,
                Kind::Hydration,
                &serde_json::json!({ "large": "a".repeat(2048) })
            )
            .is_err()
        );
        assert_eq!(load(&hydration, Kind::Hydration).unwrap(), Some(paused));
        let _ = std::fs::remove_dir_all(dir);
    }
}
