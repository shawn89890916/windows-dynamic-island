//! Self-update from GitHub releases.
//!
//! The release workflow publishes a signed `latest.json` next to the
//! installers (endpoint and public key in `tauri.conf.json`). Installed builds
//! download and verify updates after startup and during periodic checks. The
//! tray and About page offer a restart once the installer is ready.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const FIRST_CHECK: Duration = Duration::from_secs(5);
const INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// A downloaded update waiting for the user: the update and its installer.
#[derive(Default)]
struct Pending {
    installer: Mutex<Option<(Update, Vec<u8>)>>,
    operation: tokio::sync::Mutex<()>,
}

pub fn spawn(app: AppHandle) {
    if cfg!(debug_assertions) {
        return; // dev builds would "update" into the released app
    }
    if crate::portable::is_portable() {
        return; // the installer would land elsewhere; portable users re-download
    }
    if crate::store::IS_STORE {
        return; // the Microsoft Store updates it
    }
    app.manage(Pending::default());
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        loop {
            if automatic_updates_enabled(&app)
                && let Err(e) = tauri::async_runtime::block_on(check(&app))
            {
                log::warn!("update check failed: {e}");
            }
            std::thread::sleep(INTERVAL);
        }
    });
}

fn automatic_updates_enabled(app: &AppHandle) -> bool {
    app.state::<crate::settings::Settings>()
        .get("app.automaticUpdates")
        .and_then(|value| value.as_bool())
        .unwrap_or(true)
}

/// Look for a newer release and download it. Returns the version waiting to
/// be installed, if any.
async fn check(app: &AppHandle) -> tauri_plugin_updater::Result<Option<String>> {
    let pending = app.state::<Pending>();
    // The startup check and a check from About share the same download.
    let _operation = pending.operation.lock().await;
    if let Some(version) = pending.version() {
        return Ok(Some(version));
    }
    let Some(update) = app.updater()?.check().await? else {
        return Ok(None);
    };
    let bytes = update.download(|_, _| {}, || {}).await?;
    let version = update.version.clone();
    *pending.installer.lock().unwrap() = Some((update, bytes));
    crate::tray::show_update(app, &version);
    let _ = app.emit("update://ready", &version);
    Ok(Some(version))
}

/// Manual check from the About page. Errors with `"portable"` on portable
/// builds, `"store"` on the Microsoft Store edition and `"dev"` on dev builds,
/// which never self-update.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    if crate::portable::is_portable() {
        return Err("portable".into());
    }
    if crate::store::IS_STORE {
        return Err("store".into());
    }
    if app.try_state::<Pending>().is_none() {
        return Err("dev".into());
    }
    check(&app).await.map_err(|e| {
        log::warn!("update check failed: {e}");
        e.to_string()
    })
}

impl Pending {
    fn version(&self) -> Option<String> {
        self.installer
            .lock()
            .unwrap()
            .as_ref()
            .map(|(update, _)| update.version.clone())
    }
}

/// Read the staged version without making a network request.
#[tauri::command]
pub fn ready_update(app: AppHandle) -> Option<String> {
    app.try_state::<Pending>()?.version()
}

/// Install the pending update from the About page.
#[tauri::command]
pub fn install_update(app: AppHandle) -> Result<(), String> {
    install(&app)
}

/// Install the verified bytes already in memory. The Windows installer takes
/// over and starts the app again when it finishes.
pub fn install(app: &AppHandle) -> Result<(), String> {
    let pending = app.try_state::<Pending>().ok_or("No downloaded update")?;
    let _operation = pending
        .operation
        .try_lock()
        .map_err(|_| "Update operation in progress")?;
    let (update, bytes) = pending
        .installer
        .lock()
        .unwrap()
        .take()
        .ok_or("No downloaded update")?;
    // Tauri's Windows updater exits directly after spawning the installer:
    // normal RunEvent::Exit cleanup does not run on that path.
    #[cfg(all(windows, feature = "coopanion"))]
    let _pet_shutdown = match crate::coopanion::prepare_for_host_update(app) {
        Ok(guard) => guard,
        Err(error) => {
            *pending.installer.lock().unwrap() = Some((update, bytes));
            return Err(error.into());
        }
    };
    if let Err(e) = update.install(&bytes) {
        // Retain the verified installer for another attempt if Windows could not launch it.
        *pending.installer.lock().unwrap() = Some((update, bytes));
        return Err(e.to_string());
    }
    app.restart();
}
