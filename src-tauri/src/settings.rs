//! User settings: a flat JSON key/value store persisted in the app config dir.
//!
//! The backend doesn't know the schema — defaults and meaning live in the
//! frontend (each module declares its own settings). Every change is broadcast
//! as `settings://changed` so all windows stay in sync.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const CHANGED_EVENT: &str = "settings://changed";
pub const SETTINGS_LABEL: &str = "settings";
const RESTRICTED_PLUGINS: &str = "plugins.restricted";
static SETTINGS_OPEN: AtomicBool = AtomicBool::new(false);

pub fn is_open() -> bool {
    SETTINGS_OPEN.load(Ordering::Relaxed)
}

pub struct Settings {
    path: PathBuf,
    data: Mutex<Map<String, Value>>,
}

impl Settings {
    pub fn load(app: &AppHandle) -> Self {
        let path = app
            .path()
            .app_config_dir()
            .unwrap_or_else(|_| std::env::temp_dir())
            .join("settings.json");
        let (mut data, had_saved_settings, recovered) = load_or_recover_map(&path);
        let original = data.clone();
        initialize_adaptive_width(&mut data, had_saved_settings);
        migrate_notch_margin(&mut data);
        if let Some(plugins) = data.get_mut("plugins.installed") {
            let _ = crate::providers::credentials::store_plugin_settings(plugins);
        }
        if let Some(token) = data.get_mut("calendar.navopath.token")
            && let Some(secret) = token.as_str()
            && !secret.is_empty()
            && secret != crate::providers::credentials::PLUGIN_REFERENCE
            && crate::providers::credentials::write(
                "DynamicIsland.Plugin/com.island.navopath/legacy-token",
                secret,
            )
            .is_ok()
        {
            *token = crate::providers::credentials::PLUGIN_REFERENCE.into();
        }
        let changed = had_saved_settings && data != original;
        let settings = Self {
            path,
            data: Mutex::new(data),
        };
        if recovered || changed {
            let _ = settings.save_atomically(&settings.data.lock().unwrap());
        } else if had_saved_settings && !backup_path(&settings.path).exists() {
            let snapshot = settings.data.lock().unwrap();
            if !snapshot.is_empty()
                && let Ok(bytes) = serde_json::to_vec_pretty(&*snapshot)
            {
                let _ = persist_file(
                    &backup_path(&settings.path),
                    &backup_tmp_path(&settings.path),
                    &bytes,
                );
            }
        }
        settings
    }

    /// Current raw value of a setting (`None` = never set, use the default).
    pub fn get(&self, key: &str) -> Option<Value> {
        self.data.lock().unwrap().get(key).cloned()
    }

    pub fn community_plugins_restricted(&self) -> bool {
        self.get(RESTRICTED_PLUGINS)
            .and_then(|value| value.as_bool())
            .unwrap_or(false)
    }

    pub fn snapshot(&self) -> Map<String, Value> {
        self.data.lock().unwrap().clone()
    }

    fn save_atomically(&self, data: &Map<String, Value>) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(data).map_err(|_| "Could not encode settings")?;
        persist_file(&self.path, &tmp_path(&self.path), &bytes)?;
        if !data.is_empty() {
            let _ = persist_file(
                &backup_path(&self.path),
                &backup_tmp_path(&self.path),
                &bytes,
            );
        }
        Ok(())
    }

    fn save(&self, data: &Map<String, Value>) {
        let _ = self.save_atomically(data);
    }
}

fn append_suffix(path: &Path, suffix: &str) -> PathBuf {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "settings.json".into());
    path.with_file_name(format!("{name}{suffix}"))
}

fn backup_path(path: &Path) -> PathBuf {
    append_suffix(path, ".bak")
}

fn tmp_path(path: &Path) -> PathBuf {
    append_suffix(path, ".tmp")
}

fn legacy_tmp_path(path: &Path) -> PathBuf {
    path.with_extension("tmp")
}

fn corrupt_path(path: &Path) -> PathBuf {
    append_suffix(path, ".corrupt")
}

fn backup_tmp_path(path: &Path) -> PathBuf {
    append_suffix(path, ".bak.tmp")
}

fn write_synced(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut file = std::fs::File::create(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

fn replace_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    for attempt in 0..5 {
        match std::fs::rename(src, dst) {
            Ok(()) => return Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::PermissionDenied && attempt < 4 => {
                std::thread::sleep(Duration::from_millis(15 * (attempt as u64 + 1)));
            }
            Err(err) => return Err(err),
        }
    }
    unreachable!()
}

fn persist_file(path: &Path, tmp: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|_| "Could not create settings directory")?;
    }
    write_synced(tmp, bytes).map_err(|_| "Could not write settings")?;
    replace_file(tmp, path).map_err(|_| "Could not replace settings".to_string())
}

fn read_settings_map(path: &Path) -> Option<Map<String, Value>> {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str::<Map<String, Value>>(&t).ok())
}

fn load_or_recover_map(path: &Path) -> (Map<String, Value>, bool, bool) {
    if let Some(map) = read_settings_map(path) {
        return (map, true, false);
    }
    if path.exists() {
        let _ = std::fs::copy(path, corrupt_path(path));
    }
    for candidate in [backup_path(path), tmp_path(path), legacy_tmp_path(path)] {
        if let Some(map) = read_settings_map(&candidate) {
            return (map, true, true);
        }
    }
    (Map::new(), false, false)
}

// Record the initial choice so the next launch can distinguish a new profile
// from an upgrade that relied on the old implicit false.
fn initialize_adaptive_width(data: &mut Map<String, Value>, had_saved_settings: bool) {
    data.entry("island.adaptiveWidth")
        .or_insert(Value::Bool(!had_saved_settings));
}

/// Keep an existing notch position when upgrading from the shared offset.
fn migrate_notch_margin(data: &mut Map<String, Value>) {
    const NOTCH_MARGIN: &str = "island.notchTopMargin";
    if data.contains_key(NOTCH_MARGIN) {
        return;
    }
    let using_windows = data.get("appearance.style").and_then(Value::as_str) == Some("windows");
    let legacy_notch_margin = data.get("island.topMargin").filter(|value| {
        !using_windows && value.as_f64().is_some_and(|offset| offset > 0.0)
    });
    let notch_margin = legacy_notch_margin.cloned().unwrap_or_else(|| 0.into());
    data.insert(NOTCH_MARGIN.into(), notch_margin);
}

fn public_settings(mut snapshot: Map<String, Value>) -> Map<String, Value> {
    if let Some(plugins) = snapshot.get_mut("plugins.installed") {
        crate::providers::credentials::hide_unmigrated_plugin_secrets(plugins);
    }
    if let Some(token) = snapshot.get_mut("calendar.navopath.token")
        && token.as_str().is_some_and(|secret| !secret.is_empty())
    {
        *token = crate::providers::credentials::PLUGIN_REFERENCE.into();
    }
    snapshot
}

/// Commit only the two package identity fields. Snapshot, preferences and consent are
/// checked under the same lock as persistence; no stale frontend snapshot is replayed.
pub(crate) fn advance_installed_package(
    app: &AppHandle,
    old: &Value,
    manifest: &Value,
    hash: &str,
) -> Result<bool, String> {
    let settings = app.state::<Settings>();
    let snapshot = {
        let mut data = settings.data.lock().unwrap();
        let mut next = data.clone();
        if !apply_reviewed_package(&mut next, old, manifest, hash) {
            return Ok(false);
        }
        settings.save_atomically(&next)?;
        *data = next;
        public_settings(data.clone())
    };
    let _ = app.emit(CHANGED_EVENT, snapshot);
    Ok(true)
}

fn apply_reviewed_package(
    next: &mut Map<String, Value>,
    old: &Value,
    manifest: &Value,
    hash: &str,
) -> bool {
    if next.get("plugins.restricted").and_then(Value::as_bool) == Some(true)
        || next
            .get("plugins.automaticChecks")
            .is_some_and(|v| v.as_bool() != Some(true))
    {
        return false;
    }
    let Some(entry) = next
        .get_mut("plugins.installed")
        .and_then(Value::as_array_mut)
        .and_then(|rows| {
            rows.iter_mut()
                .find(|row| row["manifest"]["id"] == old["manifest"]["id"])
        })
    else {
        return false;
    };
    if entry["source"] != "marketplace"
        || entry["packageSha256"] != old["packageSha256"]
        || entry["manifest"] != old["manifest"]
    {
        return false;
    }
    entry["hostUpgradeFrom"] = serde_json::json!({"manifest": entry["manifest"], "sha256": entry["packageSha256"], "to": hash});
    entry["manifest"] = manifest.clone();
    entry["packageSha256"] = Value::String(hash.to_owned());
    true
}

/// Reject only the current staged digest and never accept a replacement identity from JS.
#[tauri::command]
pub fn plugin_reject_host_update(
    window: tauri::WebviewWindow,
    id: String,
    sha256: String,
) -> Result<(), String> {
    if window.label() != crate::window::ISLAND_LABEL {
        return Err("Island window required".into());
    }
    let app = window.app_handle();
    let settings = app.state::<Settings>();
    let snapshot = {
        let mut data = settings.data.lock().unwrap();
        let mut next = data.clone();
        let Some(row) = next
            .get_mut("plugins.installed")
            .and_then(Value::as_array_mut)
            .and_then(|rows| rows.iter_mut().find(|r| r["manifest"]["id"] == id))
        else {
            return Ok(());
        };
        if row["source"] != "marketplace"
            || row["enabled"] != true
            || row["packageSha256"] != sha256
            || row["hostUpgradeFrom"]["to"] != sha256
        {
            return Ok(());
        }
        let previous = row
            .as_object_mut()
            .unwrap()
            .remove("hostUpgradeFrom")
            .unwrap_or_default();
        let Some(hash) = previous["sha256"].as_str() else {
            return Ok(());
        };
        if !crate::plugins::previous_available(app, &id, hash, &previous["manifest"]) {
            return Ok(());
        }
        row["manifest"] = previous["manifest"].clone();
        row["packageSha256"] = previous["sha256"].clone();
        row["rejectedHostUpgrade"] = Value::String(sha256);
        settings.save_atomically(&next)?;
        *data = next;
        public_settings(data.clone())
    };
    let _ = app.emit(CHANGED_EVENT, snapshot);
    crate::diagnostics::record(
        app,
        "warn",
        "plugins",
        "Plugin failed to start after update. Its previous version was restored.",
    );
    Ok(())
}

pub(crate) fn save_plugins(
    app: &AppHandle,
    mut value: Value,
    expected: Option<Value>,
) -> Result<Value, String> {
    let settings = app.state::<Settings>();
    let previous_plugins;
    let snapshot = {
        let mut data = settings.data.lock().unwrap();
        previous_plugins = data.get("plugins.installed").cloned().unwrap_or_else(|| Value::Array(Vec::new()));
        if let Some(expected) = expected {
            let mut public = data
                .get("plugins.installed")
                .cloned()
                .unwrap_or_else(|| Value::Array(Vec::new()));
            crate::providers::credentials::hide_unmigrated_plugin_secrets(&mut public);
            if public != expected {
                return Err("pluginSettingsConflict".into());
            }
        }
        if let (Some(incoming), Some(previous)) = (
            value.as_array_mut(),
            data.get("plugins.installed").and_then(Value::as_array),
        ) {
            for plugin in incoming {
                let previous = previous
                    .iter()
                    .find(|old| old["manifest"]["id"] == plugin["manifest"]["id"]);
                if let (Some(old), Some(fields)) =
                    (previous, plugin["customSettings"].as_object_mut())
                {
                    for (key, entry) in fields {
                        if entry.as_str() == Some(crate::providers::credentials::PLUGIN_REFERENCE)
                            && let Some(value) = old["customSettings"].get(key)
                        {
                            *entry = value.clone();
                        }
                    }
                }
            }
        }
        crate::providers::credentials::store_plugin_settings(&mut value)?;
        let mut next = data.clone();
        next.insert("plugins.installed".into(), value.clone());
        settings.save_atomically(&next)?;
        *data = next;
        data.clone()
    };
    crate::providers::credentials::delete_replaced_plugin_credentials(&previous_plugins, &value);
    crate::island_drop::sync(app);
    let _ = app.emit(CHANGED_EVENT, public_settings(snapshot));
    Ok(value)
}

#[tauri::command]
pub fn get_settings(settings: State<Settings>) -> Map<String, Value> {
    public_settings(settings.snapshot())
}

#[tauri::command]
pub fn set_setting(app: AppHandle, key: String, value: Value) -> Result<(), String> {
    if key == RESTRICTED_PLUGINS {
        return Err("Use the community plugin mode restart command".into());
    }
    if key == "plugins.installed" {
        return save_plugins(&app, value, None).map(|_| ());
    }
    set(&app, &key, value);
    Ok(())
}

/// Store and broadcast a setting (backend side of `setSetting`).
pub fn set(app: &AppHandle, key: &str, value: Value) {
    let settings = app.state::<Settings>();
    let snapshot = {
        let mut data = settings.data.lock().unwrap();
        if key == "pomodoro.state"
            && let Some(current) = data.get(key).and_then(|saved| saved["revision"].as_u64())
            && value["revision"]
                .as_u64()
                .is_none_or(|revision| revision <= current)
        {
            return;
        }
        data.insert(key.to_string(), value);
        settings.save(&data);
        data.clone()
    };
    let _ = app.emit(CHANGED_EVENT, public_settings(snapshot));
    if key == crate::tray::HIDDEN_KEY {
        crate::tray::sync_hidden(app);
    }
}

#[tauri::command]
pub fn restart_with_plugin_mode(window: tauri::WebviewWindow, restricted: bool) -> Result<(), String> {
    if window.label() != SETTINGS_LABEL {
        return Err("Only Settings can change community plugin mode".into());
    }
    let app = window.app_handle();
    let settings = app.state::<Settings>();
    let snapshot = {
        let mut data = settings.data.lock().unwrap();
        let mut next = data.clone();
        next.insert(RESTRICTED_PLUGINS.into(), Value::Bool(restricted));
        settings.save_atomically(&next)?;
        *data = next;
        public_settings(data.clone())
    };
    let _ = app.emit(CHANGED_EVENT, snapshot);
    app.request_restart();
    Ok(())
}

#[tauri::command]
pub fn open_settings(app: AppHandle) -> Result<(), String> {
    open(&app).map_err(|e| e.to_string())
}

const SIZE: (f64, f64) = (860.0, 620.0);

pub fn open(app: &AppHandle) -> tauri::Result<()> {
    open_with_home(app, false, false)
}

/// Reopen Settings at its home page when the user launches a second app instance.
pub fn open_home(app: &AppHandle) -> tauri::Result<()> {
    open_with_home(app, true, false)
}

// A Pet installer requests navigation only. The installer explains automatic setup.
// The window accepts no paths, plugin IDs or commands from this marker.
#[cfg(feature = "coopanion")]
pub fn open_pet_setup_if_requested(app: &AppHandle) {
    if let Ok(dir) = app.path().app_config_dir()
        && std::fs::remove_file(dir.join("pet-setup.pending")).is_ok()
    {
        let _ = open_with_home(app, false, true);
    }
}

fn open_with_home(app: &AppHandle, reset_to_home: bool, pet: bool) -> tauri::Result<()> {
    SETTINGS_OPEN.store(true, Ordering::Relaxed);
    crate::diagnostics::record(app, "info", "window", "Settings window requested.");
    crate::blur::hide(app);
    if let Some(win) = app.get_webview_window(SETTINGS_LABEL) {
        let result = (|| {
            win.unminimize()?;
            win.show()?;
            win.set_focus()?;
            if reset_to_home {
                let _ = win.emit("settings://navigate-home", ());
            }
            Ok(())
        })();
        if result.is_err() {
            restore_island(app);
        }
        return result;
    }
    // Callers are sync commands / tray / single-instance handlers on the main
    // thread, where building a webview deadlocks on Windows (WebView2 needs the
    // event loop). Build from another thread instead.
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = create(&app, reset_to_home, pet) {
            eprintln!("settings window: {e}");
            restore_island(&app);
        }
    });
    Ok(())
}

fn create(app: &AppHandle, reset_to_home: bool, pet: bool) -> tauri::Result<()> {
    let handle = app.clone();
    let builder = WebviewWindowBuilder::new(app, SETTINGS_LABEL, WebviewUrl::App("index.html".into()))
        .title(crate::i18n::t(app, "window.settings"))
        .inner_size(if pet { 420.0 } else { SIZE.0 }, if pet { 224.0 } else { SIZE.1 })
        .resizable(false)
        .center()
        // Custom titlebar lives in the webview (see `SettingsApp.tsx`).
        .decorations(false)
        .background_color(tauri::webview::Color(12, 12, 16, 255));
    // A newly created webview can miss the relaunch event. Clear an old route
    // before its React app starts, but preserve intentional plugin navigation.
    let builder = if pet {
        builder.initialization_script(
            "Object.defineProperty(window, '__ISLAND_PET_INSTALL__', {value: true})",
        )
    } else if reset_to_home {
        builder.initialization_script(
            "try { localStorage.removeItem('settings_navigate'); } catch (_) {}",
        )
    } else {
        builder
    };
    let win = builder.build()?;
    crate::diagnostics::record(app, "info", "window", "Settings window created.");
    win.on_window_event(move |event| {
        match event {
            WindowEvent::Focused(focused) => crate::diagnostics::record_throttled(
                &handle,
                if *focused { "settings-focused" } else { "settings-blurred" },
                Duration::from_millis(300),
                "info",
                "window-focus",
                if *focused { "Settings window received focus." } else { "Settings window lost focus." },
            ),
            WindowEvent::Destroyed => {
                crate::diagnostics::record(&handle, "info", "window", "Settings window destroyed.");
                restore_island(&handle);
            }
            _ => {}
        }
    });
    win.show()?;
    win.set_focus()?;
    Ok(())
}

fn set_island_topmost(app: &AppHandle, topmost: bool) -> tauri::Result<()> {
    if let Some(island) = app.get_webview_window(crate::window::ISLAND_LABEL) {
        island.set_always_on_top(topmost)?;
    }
    Ok(())
}

fn restore_island(app: &AppHandle) {
    SETTINGS_OPEN.store(false, Ordering::Relaxed);
    let _ = app.emit("island://size-preview", ());
    let _ = set_island_topmost(app, true);
    let _ = app.emit("island://refresh-overlay", ());
    crate::diagnostics::record(app, "info", "window", "Settings closed; island geometry and hit targets refreshed.");
}

const REPO_URL: &str = "https://github.com/shawn89890916/windows-dynamic-island";

/// Open the GitHub repo in the default browser (About page).
#[tauri::command]
pub fn open_repo() {
    open_url(REPO_URL);
}

/// Open a web page or application URI protocol in the default handler (claude://, chatgpt://, obsidian://, etc.).
#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    let lower = url.trim().to_lowercase();
    if lower.starts_with("javascript:")
        || lower.starts_with("vbscript:")
        || lower.starts_with("data:")
    {
        return Err("disallowed protocol".into());
    }
    open_url(&url);
    Ok(())
}

/// Query local Everything HTTP Search engine directly from backend (bypasses browser CORS & mixed content).
#[tauri::command]
pub fn everything_query(
    query: String,
    port: Option<u16>,
    count: Option<usize>,
    sort: Option<String>,
    ascending: Option<bool>,
) -> Result<Value, String> {
    let p = port.unwrap_or(8080);
    let c = count.unwrap_or(15);
    let q = query.trim();

    let encoded: String = url::form_urlencoded::byte_serialize(q.as_bytes()).collect();
    let sort_param = sort.as_deref().unwrap_or("date_modified");
    let asc_param = if ascending.unwrap_or(false) { "1" } else { "0" };

    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_millis(2000)))
        .build()
        .into();

    let ports = if p == 8080 {
        vec![8080, 80]
    } else {
        vec![p, 8080, 80]
    };
    let mut last_err = String::new();

    for port_num in ports {
        let url = format!(
            "http://127.0.0.1:{port_num}/?search={encoded}&json=1&count={c}&path_column=1&size_column=1&date_modified_column=1&sort={sort_param}&ascending={asc_param}"
        );
        match agent.get(&url).call() {
            Ok(mut resp) => {
                if let Ok(body) = resp.body_mut().read_to_string()
                    && let Ok(val) = serde_json::from_str::<Value>(&body)
                {
                    return Ok(val);
                }
            }
            Err(e) => {
                last_err = e.to_string();
            }
        }
    }

    Err(if last_err.is_empty() {
        "Everything HTTP connection failed".into()
    } else {
        last_err
    })
}

/// Open Windows File Explorer with the specified file selected (Everything "Open Containing Folder").
#[tauri::command]
pub fn open_in_folder(path: String) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        use windows::core::{HSTRING, PCWSTR, w};
        let clean = path.replace('/', "\\");
        let arg = format!("/select,\"{clean}\"");
        ShellExecuteW(
            None,
            w!("open"),
            w!("explorer.exe"),
            &HSTRING::from(arg),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
    Ok(())
}

/// Open a URL in the default browser.
pub fn open_url(url: &str) {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        use windows::core::{HSTRING, PCWSTR, w};
        ShellExecuteW(
            None,
            w!("open"),
            &HSTRING::from(url),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> bool {
    crate::autostart::is_enabled(&app)
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    crate::autostart::set(&app, enabled)
}


#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU64;

    #[test]
    fn adaptive_width_preserves_existing_profiles_and_explicit_choices() {
        for existing in [false, true] {
            let mut data = Map::new();
            initialize_adaptive_width(&mut data, existing);
            initialize_adaptive_width(&mut data, true);
            assert_eq!(data["island.adaptiveWidth"], !existing);
            data.insert("island.adaptiveWidth".into(), existing.into());
            initialize_adaptive_width(&mut data, true);
            assert_eq!(data["island.adaptiveWidth"], existing);
        }
    }

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_settings_path(name: &str) -> (PathBuf, PathBuf) {
        let id = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "dynamic-island-settings-{name}-{}-{id}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        (dir, path)
    }

    #[test]
    fn notch_offset_migrates_once_without_reusing_the_windows_offset() {
        let mut windows = serde_json::json!({"appearance.style": "windows", "island.topMargin": 48})
            .as_object()
            .unwrap()
            .clone();
        migrate_notch_margin(&mut windows);
        assert_eq!(windows["island.notchTopMargin"], 0);
        assert_eq!(windows["island.topMargin"], 48);

        windows.insert("appearance.style".into(), "dynamic".into());
        migrate_notch_margin(&mut windows);
        assert_eq!(windows["island.notchTopMargin"], 0);

        let mut notch = Map::from_iter([("island.topMargin".into(), 20.into())]);
        migrate_notch_margin(&mut notch);
        assert_eq!(notch["island.notchTopMargin"], 20);
        notch.insert("island.notchTopMargin".into(), 0.into());
        migrate_notch_margin(&mut notch);
        assert_eq!(notch["island.notchTopMargin"], 0);
    }

    #[test]
    fn save_atomically_writes_primary_and_backup_and_cleans_temp() {
        let (dir, path) = temp_settings_path("atomic");
        let data = serde_json::json!({
            "appearance.style": "windows",
            "island.widthPercent": 120
        })
        .as_object()
        .unwrap()
        .clone();
        let settings = Settings {
            path: path.clone(),
            data: Mutex::new(data.clone()),
        };

        settings.save_atomically(&data).unwrap();

        let primary_text = std::fs::read_to_string(&path).unwrap();
        let backup_text = std::fs::read_to_string(backup_path(&path)).unwrap();
        assert_eq!(primary_text, backup_text);
        assert_eq!(read_settings_map(&path), Some(data));
        assert!(!tmp_path(&path).exists());
        assert!(!backup_tmp_path(&path).exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_recovers_from_backup_when_primary_is_corrupt_or_truncated() {
        let (dir, path) = temp_settings_path("recover-bak");
        let data = serde_json::json!({
            "appearance.style": "windows",
            "music.visualizer": false
        })
        .as_object()
        .unwrap()
        .clone();
        let settings = Settings {
            path: path.clone(),
            data: Mutex::new(data.clone()),
        };
        settings.save_atomically(&data).unwrap();

        for bad in [b"\0\0\0\0".as_slice(), b"".as_slice(), br#"{"appearance.style":"#.as_slice()] {
            std::fs::write(&path, bad).unwrap();
            let (recovered_map, had_saved, recovered) = load_or_recover_map(&path);
            assert!(had_saved);
            assert!(recovered);
            assert_eq!(recovered_map, data);
            assert_eq!(std::fs::read(corrupt_path(&path)).unwrap(), bad);
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_recovers_from_tmp_when_primary_and_backup_are_missing_or_corrupt() {
        let (dir, path) = temp_settings_path("recover-tmp");
        let data = serde_json::json!({
            "island.taskCount": 6,
            "appearance.idleClock": true
        })
        .as_object()
        .unwrap()
        .clone();
        let bytes = serde_json::to_vec_pretty(&data).unwrap();

        std::fs::write(&path, b"\0\0\0").unwrap();
        std::fs::write(tmp_path(&path), &bytes).unwrap();
        let (recovered_map, had_saved, recovered) = load_or_recover_map(&path);
        assert!(had_saved);
        assert!(recovered);
        assert_eq!(recovered_map, data);

        let _ = std::fs::remove_file(tmp_path(&path));
        std::fs::write(legacy_tmp_path(&path), &bytes).unwrap();
        let (legacy_map, legacy_had_saved, legacy_recovered) = load_or_recover_map(&path);
        assert!(legacy_had_saved);
        assert!(legacy_recovered);
        assert_eq!(legacy_map, data);

        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod host_upgrade_settings_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn default_on_optout_safe_mode_cas_and_user_prefs() {
        let entry = json!({"source":"marketplace","manifest":{"id":"com.test.example","version":"1.0.0"},"packageSha256":"old","enabled":false,"installedAt":42,"customSettings":{"color":"red"}});
        let manifest = json!({"id":"com.test.example","version":"1.1.0"});
        let baseline = json!({"plugins.installed":[entry.clone()]})
            .as_object()
            .unwrap()
            .clone();
        for key in ["plugins.automaticChecks", "plugins.restricted"] {
            let mut data = baseline.clone();
            data.insert(key.into(), json!(key == "plugins.restricted"));
            let before = data.clone();
            assert!(!apply_reviewed_package(&mut data, &entry, &manifest, "new"));
            assert_eq!(data, before);
        }
        let mut removed = Map::new();
        assert!(!apply_reviewed_package(
            &mut removed,
            &entry,
            &manifest,
            "new"
        ));
        assert!(removed.is_empty());
        let mut data = baseline;
        data["plugins.installed"][0]["customSettings"]["color"] = json!("blue");
        assert!(apply_reviewed_package(&mut data, &entry, &manifest, "new"));
        let current = &data["plugins.installed"][0];
        assert_eq!(current["enabled"], false);
        assert_eq!(current["installedAt"], 42);
        assert_eq!(current["customSettings"]["color"], "blue");
        assert_eq!(current["packageSha256"], "new");
        assert_eq!(current["hostUpgradeFrom"]["sha256"], "old");
        let before = data.clone();
        assert!(!apply_reviewed_package(&mut data, &entry, &manifest, "new"));
        assert_eq!(data, before);
    }
}
