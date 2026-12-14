//! Versioned, credential-free transfer of settings. Package manifests and the
//! machine's permission/trust state never enter the backup format.
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tauri::{Emitter, Manager, WebviewWindow};

use super::{CHANGED_EVENT, SETTINGS_LABEL, Settings};

const FORMAT: &str = "island-for-windows/settings";
const VERSION: u32 = 1;
const MAX_BYTES: u64 = 4 * 1024 * 1024;
const MAX_KEYS: usize = 2048;
const MAX_PLUGINS: usize = 256;
const LOCAL_PREFS: &[&str] = &[
    "island.ai.agents.selection",
    "island.games.favorites.v1",
    "island.games.options.v1",
    "island.games.keymap.v1",
];

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Backup {
    format: String,
    format_version: u32,
    app_version: String,
    settings: Map<String, Value>,
    plugins: Vec<PluginPreferences>,
    local_preferences: Map<String, Value>,
    autostart: bool,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PluginPreferences {
    id: String,
    version: String,
    enabled: bool,
    custom_settings: Map<String, Value>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImportResult {
    local_preferences: Map<String, Value>,
    reset_missing: bool,
}

fn local_only(key: &str) -> bool {
    matches!(
        key,
        "plugins.installed"
            | "plugins.restricted"
            | "island.hidden"
            | "calendar.navopath.token"
            | "islandDrop.history"
            | "hydration.runtime"
            | "timer.runtime"
            | "pomodoro.state"
            | "games.parental"
            | "agents.soundDoneFile"
            | "agents.soundPermissionFile"
            | "islandDrop.downloadFolder"
            | "calendar.navopath.endpoint"
    ) || key.starts_with("islandDrop.trusted")
        || key.starts_with("islandDrop.identity")
        || key.starts_with("pluginPermissions.")
        || key.starts_with("plugins.permissions")
}

fn safe_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 128
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        && !key
            .split('.')
            .any(|part| matches!(part, "__proto__" | "prototype" | "constructor"))
}

fn sensitive_key(key: &str) -> bool {
    let key: String = key
        .bytes()
        .filter(u8::is_ascii_alphanumeric)
        .map(|b| b.to_ascii_lowercase() as char)
        .collect();
    [
        "apikey",
        "secret",
        "password",
        "token",
        "cookie",
        "authorization",
        "privatekey",
        "credential",
        "recoverycode",
        "pinhash",
    ]
    .iter()
    .any(|suffix| key.ends_with(suffix))
}

fn safe_value(value: &Value, depth: usize) -> bool {
    if depth > 16 {
        return false;
    }
    match value {
        Value::String(s) => {
            s.len() <= 512 * 1024
                && !s.starts_with("island:credential")
                && !s
                    .get(..7)
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case("bearer "))
                && (if let Ok(uri) = url::Url::parse(s) {
                    if matches!(uri.scheme(), "http" | "https" | "webcal") {
                        uri.username().is_empty()
                            && uri.password().is_none()
                            && uri
                                .query_pairs()
                                .all(|(key, _)| !sensitive_key(&key) && key != "key")
                    } else {
                        true
                    }
                } else {
                    true
                })
        }
        Value::Array(items) => {
            items.len() <= MAX_KEYS && items.iter().all(|v| safe_value(v, depth + 1))
        }
        Value::Object(fields) => {
            fields.len() <= MAX_KEYS
                && fields.iter().all(|(key, v)| {
                    // Arbitrary harmless object property names are allowed, for example
                    // calendar names. Prototype-mutating names never cross into JS.
                    key.len() <= 256
                        && !matches!(key.as_str(), "__proto__" | "constructor" | "prototype")
                        && !sensitive_key(key)
                        && safe_value(v, depth + 1)
                })
        }
        _ => true,
    }
}

fn portable_setting(key: &str, value: &Value) -> bool {
    safe_key(key) && !local_only(key) && !sensitive_key(key) && safe_value(value, 0)
}

fn plugin_field(plugin: &Value, key: &str, value: &Value) -> bool {
    let declared_password = plugin["manifest"]["settings"]
        .as_array()
        .is_some_and(|fields| {
            fields
                .iter()
                .any(|f| f["key"] == key && f["type"] == "password")
        });
    let normalized: String = key
        .bytes()
        .filter(u8::is_ascii_alphanumeric)
        .map(|b| b.to_ascii_lowercase() as char)
        .collect();
    // Remote connection targets and machine paths are bound to this device.
    // Never pair an imported endpoint with a credential already stored here.
    portable_setting(key, value)
        && ![
            "endpoint",
            "url",
            "host",
            "controller",
            "proxy",
            "vault",
            "path",
            "folder",
            "file",
        ]
        .iter()
        .any(|suffix| normalized.ends_with(suffix))
        && !crate::providers::credentials::plugin_secret_field(key, declared_password)
}

fn local_preference(key: &str, value: &Value) -> bool {
    if !LOCAL_PREFS.contains(&key) {
        return false;
    }
    match key {
        "island.ai.agents.selection" => value.as_str().is_some_and(safe_key),
        "island.games.favorites.v1" => value.as_array().is_some_and(|v| {
            v.len() <= 64 && v.iter().all(|entry| entry.as_str().is_some_and(safe_key))
        }),
        "island.games.options.v1" => value.as_object().is_some_and(|v| {
            !v.is_empty()
                && v.iter()
                    .all(|(k, v)| matches!(k.as_str(), "sound" | "wallWrap") && v.is_boolean())
        }),
        "island.games.keymap.v1" => value.as_object().is_some_and(|v| {
            !v.is_empty()
                && v.iter().all(|(k, v)| {
                    matches!(k.as_str(), "jump" | "up" | "down")
                        && v.as_str().is_some_and(|s| {
                            !s.is_empty() && s.len() <= 32 && !s.chars().any(char::is_control)
                        })
                })
        }),
        _ => false,
    }
}

fn export_snapshot(
    data: &Map<String, Value>,
    local_preferences: &Map<String, Value>,
    autostart: bool,
) -> Backup {
    let plugins = data
        .get("plugins.installed")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|plugin| {
            Some(PluginPreferences {
                id: plugin["manifest"]["id"].as_str()?.to_owned(),
                version: plugin["manifest"]["version"].as_str()?.to_owned(),
                enabled: plugin["enabled"].as_bool()?,
                custom_settings: plugin["customSettings"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .filter(|(key, value)| plugin_field(plugin, key, value))
                    .map(|(key, value)| (key.clone(), value.clone()))
                    .collect(),
            })
        })
        .collect();
    Backup {
        format: FORMAT.into(),
        format_version: VERSION,
        app_version: env!("CARGO_PKG_VERSION").into(),
        settings: data
            .iter()
            .filter(|(key, value)| portable_setting(key, value))
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect(),
        plugins,
        local_preferences: local_preferences
            .iter()
            .filter(|(key, value)| local_preference(key, value))
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect(),
        autostart,
    }
}

fn validate(backup: &Backup) -> Result<(), String> {
    let mut ids = std::collections::HashSet::new();
    if backup.format != FORMAT
        || backup.format_version != VERSION
        || !safe_key(&backup.app_version)
        || backup.settings.len() > MAX_KEYS
        || backup.plugins.len() > MAX_PLUGINS
        || backup
            .settings
            .iter()
            .any(|(key, value)| !portable_setting(key, value))
        || backup
            .local_preferences
            .iter()
            .any(|(key, value)| !local_preference(key, value))
        || backup.plugins.iter().any(|plugin| {
            !safe_key(&plugin.id)
                || !safe_key(&plugin.version)
                || !ids.insert(plugin.id.as_str())
                || plugin.custom_settings.len() > MAX_KEYS
                || plugin
                    .custom_settings
                    .iter()
                    .any(|(key, value)| !portable_setting(key, value))
        })
    {
        return Err("invalidBackup".into());
    }
    Ok(())
}

fn merge(
    data: &Map<String, Value>,
    backup: Backup,
) -> Result<(Map<String, Value>, ImportResult), String> {
    // Same-version backup represents a complete snapshot: absent values were
    // using defaults. Across app versions, missing fields stay untouched.
    let exact = backup.app_version == env!("CARGO_PKG_VERSION");
    let result = ImportResult {
        local_preferences: backup.local_preferences,
        reset_missing: exact,
    };
    let mut next = data.clone();
    if exact {
        next.retain(|key, value| !portable_setting(key, value));
    }
    for (key, value) in backup.settings {
        if !data.get(&key).is_none_or(|old| portable_setting(&key, old)) {
            return Err("invalidBackup".into());
        }
        next.insert(key, value);
    }
    let mut existing = data
        .get("plugins.installed")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    // Never perform a partial restore or install/upgrade code from a backup.
    if existing.len() != backup.plugins.len() {
        return Err("pluginMismatch".into());
    }
    for portable in backup.plugins {
        let Some(plugin) = existing.iter_mut().find(|plugin| {
            plugin["manifest"]["id"] == portable.id
                && plugin["manifest"]["version"] == portable.version
        }) else {
            return Err("pluginMismatch".into());
        };
        let mut fields = plugin["customSettings"]
            .as_object()
            .cloned()
            .unwrap_or_default();
        let previous = fields.clone();
        if exact {
            fields.retain(|key, value| !plugin_field(plugin, key, value));
        }
        for (key, value) in portable.custom_settings {
            if !plugin_field(plugin, &key, &value)
                || !previous
                    .get(&key)
                    .is_none_or(|old| plugin_field(plugin, &key, old))
            {
                return Err("invalidBackup".into());
            }
            fields.insert(key, value);
        }
        plugin["customSettings"] = fields.into();
        plugin["enabled"] = portable.enabled.into();
    }
    if data.contains_key("plugins.installed") {
        next.insert("plugins.installed".into(), existing.into());
    }
    super::migrate_notch_margin(&mut next);
    Ok((next, result))
}

fn read_backup(path: &Path) -> Result<Backup, String> {
    if !path
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("json"))
    {
        return Err("invalidBackup".into());
    }
    let metadata = fs::symlink_metadata(path).map_err(|_| "readFailed")?;
    if !metadata.is_file() || metadata.len() > MAX_BYTES {
        return Err("invalidBackup".into());
    }
    let file = fs::File::open(path).map_err(|_| "readFailed")?;
    let metadata = file.metadata().map_err(|_| "readFailed")?;
    if !metadata.is_file() || metadata.len() > MAX_BYTES {
        return Err("invalidBackup".into());
    }
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "readFailed")?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("invalidBackup".into());
    }
    let backup: Backup = serde_json::from_slice(&bytes).map_err(|_| "invalidBackup")?;
    validate(&backup)?;
    Ok(backup)
}

fn encode(backup: &Backup) -> Result<Vec<u8>, String> {
    validate(backup)?;
    let bytes = serde_json::to_vec_pretty(backup).map_err(|_| "writeFailed")?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("writeFailed".into());
    }
    Ok(bytes)
}

fn atomic_export(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut random = [0_u8; 16];
    getrandom::fill(&mut random).map_err(|_| "writeFailed")?;
    let temp = path.with_file_name(format!(
        ".island-settings-{:032x}.tmp",
        u128::from_be_bytes(random)
    ));
    let result = (|| {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        super::replace_file(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result.map_err(|_| "writeFailed".into())
}

fn validated_export_path(path: &Path, settings_path: &Path) -> Result<PathBuf, String> {
    let ext = path.extension().and_then(|s| s.to_str());
    if ext.is_some_and(|s| !s.eq_ignore_ascii_case("json")) {
        return Err("writeFailed".into());
    }
    let path = if ext.is_none() {
        path.with_extension("json")
    } else {
        path.to_owned()
    };
    let parent = path
        .parent()
        .and_then(|dir| dir.canonicalize().ok())
        .ok_or("writeFailed")?;
    let in_config = settings_path
        .parent()
        .and_then(|dir| dir.canonicalize().ok())
        .is_some_and(|dir| parent.starts_with(dir));
    let path = parent.join(path.file_name().ok_or("writeFailed")?);
    if in_config || fs::symlink_metadata(&path).is_ok_and(|meta| !meta.is_file()) {
        return Err("writeFailed".into());
    }
    Ok(path)
}

fn require_settings_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == SETTINGS_LABEL {
        Ok(())
    } else {
        Err("settingsWindowRequired".into())
    }
}

#[tauri::command]
pub(crate) async fn export_settings_backup(
    window: WebviewWindow,
    local_preferences: Map<String, Value>,
) -> Result<bool, String> {
    require_settings_window(&window)?;
    let Some(path) = crate::file_picker::pick_settings_path(window.clone(), true).await? else {
        return Ok(false);
    };
    let app = window.app_handle();
    let state = app.state::<Settings>();
    let path = validated_export_path(&path, &state.path)?;
    let snapshot = export_snapshot(
        &state.snapshot(),
        &local_preferences,
        crate::autostart::is_enabled(app),
    );
    atomic_export(&path, &encode(&snapshot)?)?;
    Ok(true)
}

#[tauri::command]
pub(crate) async fn import_settings_backup(
    window: WebviewWindow,
    local_preferences: Map<String, Value>,
) -> Result<Option<ImportResult>, String> {
    require_settings_window(&window)?;
    let Some(path) = crate::file_picker::pick_settings_path(window.clone(), false).await? else {
        return Ok(None);
    };
    let backup = read_backup(&path)?;
    let app = window.app_handle();
    let state = app.state::<Settings>();
    let old_autostart = crate::autostart::is_enabled(app);
    let new_autostart = backup.autostart;
    let (public, result) = {
        let mut data = state.data.lock().unwrap();
        // Portable checkpoint, separate from settings.json.bak which is
        // automatically replaced by the normal settings writer.
        let (next, result) = merge(&data, backup)?;
        let checkpoint = state
            .path
            .with_file_name("before-settings-import.island-settings.json");
        let dir = checkpoint.parent().ok_or("writeFailed")?;
        fs::create_dir_all(dir).map_err(|_| "writeFailed")?;
        let snapshot = export_snapshot(&data, &local_preferences, old_autostart);
        atomic_export(&checkpoint, &encode(&snapshot)?)?;
        if old_autostart != new_autostart
            && crate::autostart::set(app, new_autostart).ok() != Some(new_autostart)
        {
            let _ = crate::autostart::set(app, old_autostart);
            return Err("autostartFailed".into());
        }
        if let Err(error) = state.save_atomically(&next) {
            if old_autostart != new_autostart {
                let _ = crate::autostart::set(app, old_autostart);
            }
            return Err(error);
        }
        *data = next;
        (super::public_settings(data.clone()), result)
    };
    crate::island_drop::sync(app);
    crate::tray::sync_hidden(app);
    let _ = app.emit(CHANGED_EVENT, public);
    Ok(Some(result))
}

#[tauri::command]
pub(crate) async fn restart_after_settings_import(window: WebviewWindow) -> Result<(), String> {
    require_settings_window(&window)?;
    let app = window.app_handle();
    crate::timer_runtime::flush_before_restart(app).await;
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn map(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn same_version_round_trips_preferences_replaces_defaults_and_keeps_device_state() {
        let from = map(json!({
            "app.language": "zh-CN", "island.pinned": ["music", "clock"],
            "appearance.customColors": ["#fb0000", "#ffffff"],
            "shortcut.music": "Ctrl+Alt+M", "hydration.intervalMinutes": 35,
            "calendar.navopath.token": "origin-secret",
            "calendar.navopath.endpoint": "https://private.invalid",
            "timer.runtime": {"phase":"running"}, "games.parental": {"enabled": false},
            "plugins.installed": [{
                "manifest": {"id":"com.island.timer","version":"1.2.0","settings":[{"key":"login","type":"password"}]},
                "enabled":false, "customSettings":{"seconds":480,"login":"unmigrated-secret",
                "token":"island:credential:abcd","mcpEndpoint":"https://secret.invalid"}
            }]
        }));
        let local = map(
            json!({"island.ai.agents.selection":"codex","island.games.keymap.v1":{"jump":"!"},"history":"not a setting"}),
        );
        let json = encode(&export_snapshot(&from, &local, false)).unwrap();
        let raw = String::from_utf8(json.clone()).unwrap();
        for secret in [
            "origin-secret",
            "unmigrated-secret",
            "island:credential",
            "private.invalid",
            "secret.invalid",
            "timer.runtime",
            "games.parental",
            "history",
            "manifest",
        ] {
            assert!(!raw.contains(secret), "{secret} leaked");
        }
        let backup: Backup = serde_json::from_slice(&json).unwrap();
        let from_prefs = backup.clone();
        let to = map(json!({
            "app.language":"en", "island.topMargin":27, "hydration.runtime":{"phase":"paused"},
            "calendar.navopath.token":"target-secret", "plugins.restricted":true,
            "plugins.installed":[{
                "manifest":{"id":"com.island.timer","version":"1.2.0","name":"trusted-package",
                "settings":[{"key":"login","type":"password"}]},
                "packageSha256":"verified-local-sha", "enabled":true,
                "customSettings":{"seconds":3,"oldOption":true,"login":"island:credential:local",
                    "mcpEndpoint":"https://target.invalid"}
            }]
        }));
        let (next, result) = merge(&to, backup).unwrap();
        assert!(!next.contains_key("island.topMargin"));
        for key in [
            "calendar.navopath.token",
            "plugins.restricted",
            "hydration.runtime",
        ] {
            assert_eq!(next[key], to[key]);
        }
        let plugin = &next["plugins.installed"][0];
        assert_eq!(plugin["manifest"], to["plugins.installed"][0]["manifest"]);
        assert_eq!(plugin["packageSha256"], "verified-local-sha");
        assert_eq!(
            plugin["customSettings"],
            json!({
                "seconds":480,"login":"island:credential:local","mcpEndpoint":"https://target.invalid"
            })
        );
        assert!(result.reset_missing);
        let reexport = export_snapshot(&next, &result.local_preferences, false);
        for (key, value) in from_prefs.settings {
            assert_eq!(reexport.settings[&key], value);
        }
        assert_eq!(
            reexport.plugins[0].custom_settings,
            from_prefs.plugins[0].custom_settings
        );
        assert!(!reexport.plugins[0].enabled);
        assert_eq!(reexport.local_preferences, from_prefs.local_preferences);
    }

    #[test]
    fn different_versions_preserve_missing_settings_and_package_choices_cannot_install_or_upgrade()
    {
        let existing = map(json!({
            "shortcut.clock":"Ctrl+Alt+C", "appearance.idleClock":true,
            "plugins.installed":[{
                "manifest":{"id":"com.island.timer","version":"1.2.0"},"enabled":true,
                "customSettings":{"seconds":600}
            }]
        }));
        let mut backup = export_snapshot(&existing, &Map::new(), true);
        backup.app_version = "0.0.0".into();
        backup.settings.clear();
        let mut unmatched = backup.clone();
        unmatched.plugins[0].version = "1.9.9".into();
        unmatched.plugins[0].enabled = false;
        assert!(matches!(merge(&existing, unmatched), Err(e) if e == "pluginMismatch"));
        let (next, result) = merge(&existing, backup).unwrap();
        for (key, value) in &existing {
            assert_eq!(&next[key], value);
        }
        assert!(!result.reset_missing);
    }

    #[test]
    fn validation_rejects_wrong_schema_unsafe_fields_and_executable_package_metadata() {
        let mut backup = export_snapshot(&Map::new(), &Map::new(), false);
        backup
            .settings
            .insert("appearance.customColors".into(), json!({"__proto__":true}));
        assert!(validate(&backup).is_err());
        backup.settings.clear();
        backup
            .settings
            .insert("plugins.restricted".into(), json!(false));
        assert!(encode(&backup).is_err());
        backup.settings.clear();
        backup.format_version += 1;
        assert!(validate(&backup).is_err());
        let plugin = json!({"id":"com.test","version":"1.0.0","enabled":true,"customSettings":{},"manifest":{"main":"runner.js"}});
        assert!(serde_json::from_value::<PluginPreferences>(plugin).is_err());
    }

    #[test]
    fn writing_a_backup_and_reading_it_again_preserves_values_and_limits_paths() {
        let dir = std::env::temp_dir().join(format!(
            "island-settings-backup-test-{}",
            std::process::id()
        ));
        let clear = || {
            let _ = fs::remove_dir_all(&dir);
        };
        clear();
        fs::create_dir_all(dir.join("config")).unwrap();
        let config = dir.join("config").join("settings.json");
        let backup_path = validated_export_path(&dir.join("settings-copy"), &config).unwrap();
        assert_eq!(backup_path.extension().unwrap(), "json");
        assert!(validated_export_path(&config, &config).is_err());
        assert!(validated_export_path(&dir.join("backup.exe"), &config).is_err());
        let snapshot = map(json!({"island.taskCount":3}));
        let backup = export_snapshot(&snapshot, &Map::new(), false);
        let bytes = encode(&backup).unwrap();
        atomic_export(&backup_path, &bytes).unwrap();
        assert_eq!(read_backup(&backup_path).unwrap().settings, snapshot);
        fs::write(&backup_path, b"not a backup").unwrap();
        assert!(read_backup(&backup_path).is_err());
        clear();
    }
}
