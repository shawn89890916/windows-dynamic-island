//! Independently downloaded plugin packages. No plugin source is embedded here.
pub(crate) mod host_upgrade;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::Manager;

const LIMIT: u64 = 8 * 1024 * 1024;
const CATALOG: &str = "https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/catalog.json";
const CATALOG_MIRROR: &str = "https://raw.githubusercontent.com/shawn89890916/windows-dynamic-island/main/plugins/catalog.json";
const OFFICIAL_MIRROR: &str = "https://island.navopath.com/plugins";
const OFFICIAL_CATALOG: &str = "https://island.navopath.com/plugins/catalog.json";

fn mirror_is_current(index: &Value, now_ms: u64) -> bool {
    index["mirrorSyncedAt"]
        .as_u64()
        .is_some_and(|synced| synced <= now_ms && now_ms - synced < 24 * 60 * 60 * 1000)
}

fn mirrored_package_url(id: &str, version: &str, hash: &str, upstream: &str) -> Option<String> {
    let prefix = CATALOG.strip_suffix("catalog.json")?;
    let name = format!("{id}.island-plugin.json");
    let versioned = format!("{id}-{version}.island-plugin.json");
    if !valid_id(id)
        || hash.len() != 64
        || !hash.bytes().all(|byte| byte.is_ascii_hexdigit())
        || !upstream
            .strip_prefix(prefix)
            .is_some_and(|path| path == name || path == versioned)
    {
        return None;
    }
    Some(format!("{OFFICIAL_MIRROR}/packages/{}/{name}", hash.to_ascii_lowercase()))
}

fn prefer_mirrored_package(
    mirror: Option<&str>,
    upstream: &str,
    expected_hash: &str,
    mut read: impl FnMut(&str, bool) -> Result<String, String>,
) -> Result<String, String> {
    if let Some(url) = mirror
        && let Ok(content) = read(url, true)
        && digest(content.as_bytes()).eq_ignore_ascii_case(expected_hash)
    {
        return Ok(content);
    }
    read(upstream, false)
}


#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Package {
    format_version: u32,
    manifest: Value,
    code: String,
    #[serde(default)]
    css: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    manifest: Value,
    code: String,
    code_sha256: String,
    css_hash: String,
    sha256: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loaded {
    manifest: Value,
    code: String,
    css: String,
    sha256: String,
}

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn valid_id(id: &str) -> bool {
    (3..=120).contains(&id.len())
        && id.contains('.')
        && !id.contains("..")
        && id.starts_with(|c: char| c.is_ascii_lowercase())
        && id
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"._-".contains(&c))
}

fn validate(package: &Package) -> Result<&str, String> {
    let manifest = &package.manifest;
    let id = manifest["id"].as_str().ok_or("插件缺少 id")?;
    if !valid_id(id) {
        return Err("插件 id 无效".into());
    }
    let version = manifest["version"].as_str().ok_or("插件缺少版本")?;
    if version.is_empty()
        || version.len() > 48
        || !version.starts_with(|c: char| c.is_ascii_digit())
        || !version
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b".-+".contains(&c))
    {
        return Err("插件版本无效".into());
    }
    if package.format_version != 1 || !matches!(manifest["sdkVersion"].as_u64(), Some(1 | 2)) {
        return Err("插件需要不同版本的宿主 SDK".into());
    }
    if manifest["name"]
        .as_str()
        .is_none_or(|s| s.is_empty() || s.len() > 240)
        || package.code.is_empty()
        || package.code.len() > 4 * 1024 * 1024
        || package.css.len() > 2 * 1024 * 1024
    {
        return Err("插件内容或大小无效".into());
    }
    if let Some(fields) = manifest["settings"].as_array()
        && (fields.len() > 64
            || fields.iter().any(|f| {
                f["key"].as_str().is_none_or(|k| {
                    k.len() > 100 || matches!(k, "__proto__" | "prototype" | "constructor")
                })
            }))
    {
        return Err("插件设置字段无效".into());
    }
    Ok(id)
}

fn plugin_http_agent(timeout: Duration) -> ureq::Agent {
    use ureq::tls::{RootCerts, TlsConfig};

    ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .tls_config(TlsConfig::builder().root_certs(RootCerts::PlatformVerifier).build())
        .build()
        .into()
}

fn download(url: &str) -> Result<String, String> {
    download_with(&plugin_http_agent(Duration::from_secs(30)), url)
}

fn download_with(agent: &ureq::Agent, url: &str) -> Result<String, String> {
    let parsed = url::Url::parse(url).map_err(|_| "下载地址无效")?;
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
    {
        return Err("插件下载需要不含凭据的 HTTPS 地址".into());
    }
    agent
        .get(url)
        .call()
        .map_err(|error| {
            // Retain the transport reason for diagnosis. Do not log URLs with signed query strings.
            match error {
                ureq::Error::StatusCode(status) => log::warn!("Plugin download returned HTTP {status}"),
                ureq::Error::Timeout(_) => log::warn!("Plugin download timed out"),
                ureq::Error::Tls(_) | ureq::Error::Rustls(_) => log::warn!("Plugin download failed TLS verification"),
                ureq::Error::HostNotFound => log::warn!("Plugin download failed DNS resolution"),
                _ => log::warn!("Plugin download failed"),
            }
            "无法下载插件，请检查网络后重试"
        })?
        .body_mut()
        .with_config()
        .limit(LIMIT)
        .read_to_string()
        .map_err(|_| "插件下载超时或超过大小限制".into())
}

fn cache_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|p| p.join("plugins"))
        .map_err(|_| "无法读取插件目录".into())
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let temp = path.with_extension("partial");
    let previous = path.with_extension("previous");
    std::fs::write(&temp, bytes).map_err(|_| "无法保存插件文件")?;
    if path.exists() {
        if previous.exists() {
            std::fs::remove_file(&previous).map_err(|_| "无法替换插件备份")?;
        }
        std::fs::rename(path, &previous).map_err(|_| "无法备份原插件")?;
    }
    if std::fs::rename(&temp, path).is_err() {
        if previous.exists() {
            let _ = std::fs::rename(&previous, path);
        }
        let _ = std::fs::remove_file(temp);
        return Err("无法替换插件，已保留原版本".into());
    }
    Ok(())
}

fn install(
    root: &Path,
    content: &str,
    expected: Option<(&str, &str, &str)>,
) -> Result<Loaded, String> {
    if content.len() as u64 > LIMIT {
        return Err("插件超过大小限制".into());
    }
    let package: Package =
        serde_json::from_str(content).map_err(|_| "文件不是可执行插件包；仅有清单不能安装")?;
    let id = validate(&package)?.to_owned();
    let sha256 = digest(content.as_bytes());
    if let Some((expected_id, version, hash)) = expected
        && (id != expected_id
            || package.manifest["version"] != version
            || sha256 != hash.to_ascii_lowercase())
    {
        return Err("插件身份、版本或 SHA-256 校验失败；原版本未更改".into());
    }
    if let Ok(current) = load(root, &id)
        && current.sha256 == sha256
    {
        return Ok(current);
    }
    std::fs::create_dir_all(root).map_err(|_| "无法创建插件目录")?;
    let css_hash = digest(package.css.as_bytes());
    let css_path = root.join(format!("{css_hash}.css"));
    if !css_path.exists() {
        std::fs::write(&css_path, &package.css).map_err(|_| "无法保存插件样式")?;
    }
    let code_sha256 = digest(package.code.as_bytes());
    let stored = Stored {
        manifest: package.manifest,
        code: package.code,
        code_sha256,
        css_hash,
        sha256,
    };
    let bytes = serde_json::to_vec(&stored).map_err(|_| "无法保存插件清单")?;
    write_atomic(&root.join(format!("{id}.json")), &bytes)?;
    Ok(Loaded {
        manifest: stored.manifest,
        code: stored.code,
        css: package.css,
        sha256: stored.sha256,
    })
}

fn load(root: &Path, id: &str) -> Result<Loaded, String> {
    load_version(root, id, "json")
}

fn load_version(root: &Path, id: &str, suffix: &str) -> Result<Loaded, String> {
    if !valid_id(id) {
        return Err("插件 id 无效".into());
    }
    let bytes = std::fs::read(root.join(format!("{id}.{suffix}")))
        .map_err(|_| "插件文件尚未下载，请在设置中安装")?;
    if bytes.len() as u64 > LIMIT {
        return Err("本地插件文件过大".into());
    }
    let stored: Stored =
        serde_json::from_slice(&bytes).map_err(|_| "本地插件文件损坏，请重新安装")?;
    if stored.css_hash.len() != 64
        || !stored.css_hash.bytes().all(|b| b.is_ascii_hexdigit())
        || stored.code_sha256.len() != 64
        || digest(stored.code.as_bytes()) != stored.code_sha256
        || stored.manifest["id"] != id
    {
        return Err("本地插件清单无效".into());
    }
    let css = std::fs::read_to_string(root.join(format!("{}.css", stored.css_hash)))
        .map_err(|_| "本地插件样式缺失，请重新安装")?;
    if digest(css.as_bytes()) != stored.css_hash {
        return Err("本地插件样式校验失败".into());
    }
    Ok(Loaded {
        manifest: stored.manifest,
        code: stored.code,
        css,
        sha256: stored.sha256,
    })
}

fn allow_window(window: &tauri::WebviewWindow, mutation: bool) -> Result<(), String> {
    if window.label() == crate::settings::SETTINGS_LABEL
        || (!mutation && window.label() == crate::window::ISLAND_LABEL)
    {
        Ok(())
    } else {
        Err("该窗口不能管理插件文件".into())
    }
}

fn require_community_plugins(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.state::<crate::settings::Settings>().community_plugins_restricted() {
        return Err("communityPluginsRestricted".into());
    }
    Ok(())
}

fn parse_catalog(text: &str) -> Result<Value, String> {
    let index: Value = serde_json::from_str(text).map_err(|_| "插件目录响应无效")?;
    if index["formatVersion"] != 1 || !index["plugins"].is_array() {
        return Err("插件目录格式不受支持".into());
    }
    Ok(index)
}

fn fetch_catalog() -> Result<Value, String> {
    let agent = plugin_http_agent(Duration::from_secs(8));
    let mirror_agent = plugin_http_agent(Duration::from_secs(5));
    read_catalog(|url| {
        let agent = if url == OFFICIAL_CATALOG { &mirror_agent } else { &agent };
        download_with(agent, url).and_then(|text| parse_catalog(&text))
    })
}

fn read_catalog(mut read: impl FnMut(&str) -> Result<Value, String>) -> Result<Value, String> {
    // A cached copy can be valid JSON and still point at superseded packages.
    // Query a fresh key first and keep canonical and mirror routes as fallbacks.
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let official = read(OFFICIAL_CATALOG).ok().filter(|index| {
        index["plugins"].as_array().is_some_and(|plugins| !plugins.is_empty())
    });
    if let Some(index) = official.as_ref()
        && mirror_is_current(index, u64::try_from(now.as_millis()).unwrap_or(u64::MAX))
    {
        return Ok(index.clone());
    }
    let now = now.as_secs();
    if let Ok(index) = read(&format!("{CATALOG}?refresh={now}")) {
        return Ok(index);
    }
    if let Ok(index) = read(CATALOG) {
        return Ok(index);
    }
    if let Some(mut index) = official {
        index["fallback"] = true.into();
        return Ok(index);
    }
    let mut mirror = read(CATALOG_MIRROR)?;
    mirror["fallback"] = true.into();
    Ok(mirror)
}

#[tauri::command]
pub async fn weather_position(window: tauri::WebviewWindow) -> Result<[f64; 2], String> {
    allow_window(&window, false)?;
    require_community_plugins(&window)?;
    if window.label() != crate::settings::SETTINGS_LABEL {
        let plugins = window
            .state::<crate::settings::Settings>()
            .get("plugins.installed");
        if !plugins
            .as_ref()
            .and_then(Value::as_array)
            .is_some_and(|list| {
                list.iter().any(|p| {
                    p["manifest"]["id"] == "com.island.weather"
                        && p["enabled"] == true
                        && p["customSettings"]["locationMode"] == "windows"
                })
            })
        {
            return Err("denied".into());
        }
    }
    use windows::{Devices::Geolocation::Geolocator, Foundation::TimeSpan};
    let reason = |e: windows_core::Error| {
        if e.code().0 == 0x80070005u32 as i32 {
            "denied"
        } else {
            "location"
        }
    };
    let locator = Geolocator::new().map_err(reason)?;
    let point = locator
        .GetGeopositionAsyncWithAgeAndTimeout(
            TimeSpan {
                Duration: 3_000_000_000,
            },
            TimeSpan {
                Duration: 120_000_000,
            },
        )
        .map_err(reason)?
        .await
        .map_err(reason)?
        .Coordinate()
        .map_err(reason)?;
    Ok([
        point.Latitude().map_err(reason)?,
        point.Longitude().map_err(reason)?,
    ]
    .map(|v| (v * 100.0).round() / 100.0))
}

#[tauri::command]
pub async fn plugin_catalog(window: tauri::WebviewWindow) -> Result<Value, String> {
    allow_window(&window, false)?;
    tauri::async_runtime::spawn_blocking(fetch_catalog)
        .await
        .map_err(|_| "插件目录读取已停止")?
}

#[tauri::command]
pub async fn plugin_download(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    descriptor: Value,
) -> Result<Loaded, String> {
    allow_window(&window, true)?;
    require_community_plugins(&window)?;
    let root = cache_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let id = descriptor["id"].as_str().ok_or("缺少插件 id")?;
        let version = descriptor["version"].as_str().ok_or("缺少插件版本")?;
        let hash = descriptor["sha256"].as_str().ok_or("缺少插件校验值")?;
        if !valid_id(id) || hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("插件目录条目无效".into());
        }
        let upstream = descriptor["packageUrl"].as_str().ok_or("缺少插件包地址")?;
        let mirror = mirrored_package_url(id, version, hash, upstream);
        let content = prefer_mirrored_package(mirror.as_deref(), upstream, hash, |url, is_mirror| {
            if is_mirror {
                download_with(&plugin_http_agent(Duration::from_secs(8)), url)
            } else {
                download(url)
            }
        })?;
        install(&root, &content, Some((id, version, hash)))
    })
    .await
    .map_err(|_| "插件下载已停止")?
}

#[tauri::command]
pub async fn plugin_import(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    content: String,
) -> Result<Loaded, String> {
    allow_window(&window, true)?;
    require_community_plugins(&window)?;
    let root = cache_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || install(&root, &content, None))
        .await
        .map_err(|_| "插件导入已停止")?
}

#[tauri::command]
pub async fn plugin_load(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    id: String,
    sha256: Option<String>,
) -> Result<Loaded, String> {
    allow_window(&window, false)?;
    require_community_plugins(&window)?;
    let root = cache_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let current = load(&root, &id);
        let Some(expected) = sha256 else {
            return current;
        };
        if current
            .as_ref()
            .is_ok_and(|package| package.sha256 == expected)
        {
            return current;
        }
        if let Ok(reviewed) = host_upgrade::load_staged(&root, &id, &expected) {
            return Ok(reviewed);
        }
        let previous = load_version(&root, &id, "previous")?;
        if previous.sha256 != expected {
            return Err("Plugin package does not match the installed record".into());
        }
        Ok(previous)
    })
    .await
    .map_err(|_| "插件加载已停止")?
}

#[tauri::command]
pub fn plugin_rollback(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    id: String,
    sha256: String,
) -> Result<(), String> {
    allow_window(&window, true)?;
    let root = cache_dir(&app)?;
    restore_previous(&root, &id, &sha256)
}

pub(crate) fn previous_available(
    app: &tauri::AppHandle,
    id: &str,
    hash: &str,
    manifest: &Value,
) -> bool {
    let Ok(root) = cache_dir(app) else {
        return false;
    };
    [
        load(&root, id),
        host_upgrade::load_staged(&root, id, hash),
        load_version(&root, id, "previous"),
    ]
    .into_iter()
    .flatten()
    .any(|p| p.sha256 == hash && p.manifest == *manifest)
}

fn restore_previous(root: &Path, id: &str, sha256: &str) -> Result<(), String> {
    // The registry still selects this immutable object; no pointer needs changing.
    if host_upgrade::load_staged(root, id, sha256).is_ok() { return Ok(()); }
    let previous = load_version(root, id, "previous")?;
    if previous.sha256 != sha256 {
        return Err("Previous plugin package does not match the installed record".into());
    }
    let bytes = std::fs::read(root.join(format!("{id}.previous")))
        .map_err(|_| "Could not read the previous package")?;
    write_atomic(&root.join(format!("{id}.json")), &bytes)
}

#[tauri::command]
pub fn plugin_save_settings(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    plugins: Value,
    expected: Value,
) -> Result<Value, String> {
    allow_window(&window, false)?;
    crate::settings::save_plugins(&app, plugins, Some(expected))
}

#[tauri::command]
pub fn plugin_resolve_settings(
    window: tauri::WebviewWindow,
    settings: tauri::State<crate::settings::Settings>,
    id: String,
) -> Result<Value, String> {
    allow_window(&window, false)?;
    require_community_plugins(&window)?;
    if !valid_id(&id) {
        return Err("Invalid plugin identity".into());
    }
    let installed = settings.get("plugins.installed").unwrap_or_default();
    if id == "com.island.navopath"
        && !installed.as_array().is_some_and(|entries| {
            entries.iter().any(|plugin| {
                plugin["manifest"]["id"] == id && plugin["customSettings"].get("token").is_some()
            })
        })
    {
        let token = settings.get("calendar.navopath.token").unwrap_or_default();
        return Ok(serde_json::json!({
            "token": if token.as_str() == Some(crate::providers::credentials::PLUGIN_REFERENCE) {
                crate::providers::credentials::read("DynamicIsland.Plugin/com.island.navopath/legacy-token").unwrap_or_default()
            } else { token.as_str().unwrap_or_default().to_owned() },
            "mcpEndpoint": settings.get("calendar.navopath.endpoint")
        }));
    }
    Ok(installed
        .as_array()
        .and_then(|plugins| plugins.iter().find(|plugin| plugin["manifest"]["id"] == id))
        .map(|plugin| crate::providers::credentials::resolve_plugin_settings(&id, plugin))
        .unwrap_or_default())
}

#[tauri::command]
pub async fn plugin_steam_friends(
    window: tauri::WebviewWindow,
    steam_id: String,
) -> Result<Value, String> {
    allow_window(&window, false)?;
    require_community_plugins(&window)?;
    if steam_id.len() != 17 || !steam_id.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err("steamError".into());
    }
    let installed = window
        .state::<crate::settings::Settings>()
        .get("plugins.installed")
        .unwrap_or_default();
    let plugin = installed
        .as_array()
        .and_then(|items| {
            items
                .iter()
                .find(|item| item["manifest"]["id"] == "com.island.steam-friends")
        })
        .ok_or("steamPrivate")?;
    let resolved =
        crate::providers::credentials::resolve_plugin_settings("com.island.steam-friends", plugin);
    let key = resolved["steamApiKey"]
        .as_str()
        .filter(|key| !key.is_empty())
        .ok_or("steamPrivate")?
        .to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(12)))
            .build()
            .into();
        let request = |method: &str, params: &[(&str, &str)]| -> Result<Value, String> {
            let mut url = url::Url::parse(&format!(
                "https://api.steampowered.com/ISteamUser/{method}/"
            ))
            .map_err(|_| "steamError")?;
            url.query_pairs_mut()
                .append_pair("key", &key)
                .extend_pairs(params.iter().copied());
            let body = agent
                .get(url.as_str())
                .call()
                .map_err(|error| match error {
                    ureq::Error::StatusCode(401 | 403) => "steamPrivate",
                    ureq::Error::StatusCode(429) => "steamRate",
                    _ => "steamError",
                })?
                .body_mut()
                .with_config()
                .limit(LIMIT)
                .read_to_string()
                .map_err(|_| "steamError")?;
            serde_json::from_str(&body).map_err(|_| "steamError".into())
        };
        let list = request(
            "GetFriendList/v0001",
            &[("steamid", &steam_id), ("relationship", "friend")],
        )?;
        let ids = list["friendslist"]["friends"]
            .as_array()
            .ok_or("steamError")?
            .iter()
            .filter_map(|item| item["steamid"].as_str())
            .filter(|id| id.len() == 17 && id.bytes().all(|byte| byte.is_ascii_digit()))
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect::<Vec<_>>();
        let mut players = Vec::new();
        for batch in ids.chunks(100) {
            let summaries = request(
                "GetPlayerSummaries/v0002",
                &[("steamids", &batch.join(","))],
            )?;
            players.extend(
                summaries["response"]["players"]
                    .as_array()
                    .ok_or("steamError")?
                    .iter()
                    .cloned(),
            );
        }
        Ok(Value::Array(players))
    })
    .await
    .map_err(|_| "steamError".to_owned())?
}

#[tauri::command]
pub fn plugin_remove(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    allow_window(&window, true)?;
    if !valid_id(&id) {
        return Err("插件 id 无效".into());
    }
    let root = cache_dir(&app)?;
    if !root.exists() {
        return Ok(());
    }
    for suffix in ["json", "previous", "partial"] {
        let file = root.join(format!("{id}.{suffix}"));
        if file.exists() {
            std::fs::remove_file(file).map_err(|_| "无法删除插件文件")?;
        }
    }
    let staged=root.join("host-packages").join(&id);
    if staged.exists(){std::fs::remove_dir_all(staged).map_err(|_|"无法删除暂存插件")?;}
    // CSS is shared by hash; only remove files no installed/rollback package uses.
    let files: Vec<_> = std::fs::read_dir(&root)
        .map_err(|_| "无法读取插件目录")?
        .flatten()
        .map(|e| e.path())
        .collect();
    let used: Vec<String> = files
        .iter()
        .filter(|p| {
            matches!(
                p.extension().and_then(|s| s.to_str()),
                Some("json" | "previous")
            )
        })
        .filter_map(|p| std::fs::read(p).ok())
        .filter_map(|b| serde_json::from_slice::<Stored>(&b).ok())
        .map(|p| p.css_hash)
        .collect();
    for path in files {
        if path.extension().is_some_and(|ext| ext == "css")
            && path
                .file_stem()
                .and_then(|s| s.to_str())
                .is_some_and(|hash| {
                    hash.len() == 64
                        && hash.bytes().all(|b| b.is_ascii_hexdigit())
                        && !used.iter().any(|u| u == hash)
                })
        {
            let _ = std::fs::remove_file(path);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retries_plugin_catalog_then_uses_the_backup() {
        let valid = r#"{"formatVersion":1,"plugins":[]}"#;
        assert!(parse_catalog("unavailable").is_err());
        assert!(parse_catalog(r#"{"formatVersion":1,"plugins":null}"#).is_err());
        let mut requests = Vec::new();
        let index = read_catalog(|url| {
            requests.push(url.to_owned());
            if url == CATALOG_MIRROR {
                parse_catalog(valid)
            } else {
                Err("temporary error".into())
            }
        }).unwrap();
        assert_eq!(index["fallback"], true);
        assert_eq!(requests[0], OFFICIAL_CATALOG);
        assert!(requests[1].starts_with(&format!("{CATALOG}?refresh=")));
        assert_eq!(requests[2], CATALOG);
        assert_eq!(requests[3], CATALOG_MIRROR);
    }

    #[test]
    fn fresh_catalog_is_preferred_over_a_parseable_stale_response() {
        let index = read_catalog(|url| {
            let version = if url.starts_with(&format!("{CATALOG}?refresh=")) { "new" } else { "old" };
            Ok(serde_json::json!({"formatVersion": 1, "plugins": [], "fixture": version}))
        })
        .unwrap();
        assert_eq!(index["fixture"], "new");
    }

    #[test]
    fn fresh_official_catalog_does_not_contact_github() {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64;
        let result = read_catalog(|url| {
            assert_eq!(url, OFFICIAL_CATALOG);
            Ok(json!({"formatVersion":1,"plugins":[{"id":"test.example"}],"mirrorSyncedAt":now}))
        }).unwrap();
        assert_eq!(result["plugins"][0]["id"], "test.example");
    }

    #[test]
    fn stale_official_catalog_is_only_an_offline_fallback() {
        let result = read_catalog(|url| {
            if url == OFFICIAL_CATALOG {
                Ok(json!({"formatVersion":1,"plugins":[{"id":"test.example"}],"mirrorSyncedAt":1}))
            } else {
                Err("GitHub offline".into())
            }
        }).unwrap();
        assert_eq!(result["fallback"], true);
        assert_eq!(result["plugins"][0]["id"], "test.example");
    }

    #[test]
    fn downloads_mirror_first_and_retries_same_hash_on_corruption() {
        let content = "official bytes";
        let hash = digest(content.as_bytes());
        let upstream = CATALOG.replace("catalog.json", "test.example-1.0.0.island-plugin.json");
        let url = mirrored_package_url("test.example", "1.0.0", &hash, &upstream).unwrap();
        assert_eq!(url, format!("{OFFICIAL_MIRROR}/packages/{hash}/test.example.island-plugin.json"));
        let run = |damaged| {
            let mut calls = Vec::new();
            let downloaded = prefer_mirrored_package(Some(&url), &upstream, &hash, |_, is_mirror| {
                calls.push(is_mirror);
                Ok(if is_mirror && damaged { "wrong bytes" } else { content }.to_owned())
            }).unwrap();
            assert_eq!(downloaded, content);
            calls
        };
        assert_eq!(run(false), [true]);
        assert_eq!(run(true), [true, false]);
        assert!(mirrored_package_url("test.example", "1.0.0", &hash, "https://example.com/pkg").is_none());
        assert!(mirrored_package_url("../test", "1.0.0", &hash, &upstream).is_none());
    }

    use serde_json::json;

    fn fixture(version: &str) -> String {
        json!({"formatVersion":1,"manifest":{"id":"test.example","name":"Example","version":version,"sdkVersion":1},"code":"globalThis.example=true;","css":".example {color:white}"}).to_string()
    }

    #[test]
    fn installs_actual_code_offline_preserves_old_on_hash_failure_and_shares_css() {
        let root = std::env::temp_dir().join(format!(
            "island-plugins-{}-{}",
            std::process::id(),
            super::super::providers::now_ms()
        ));
        let first = fixture("1.0.0");
        let installed = install(
            &root,
            &first,
            Some(("test.example", "1.0.0", &digest(first.as_bytes()))),
        )
        .unwrap();
        assert!(!installed.code.is_empty());
        assert_eq!(
            load(&root, "test.example").unwrap().manifest["version"],
            "1.0.0"
        );
        assert!(
            install(
                &root,
                &fixture("1.1.0"),
                Some(("test.example", "1.1.0", &"0".repeat(64)))
            )
            .is_err()
        );
        assert_eq!(
            load(&root, "test.example").unwrap().manifest["version"],
            "1.0.0"
        );
        install(&root, &fixture("1.1.0"), None).unwrap();
        assert!(root.join("test.example.previous").is_file());
        assert!(restore_previous(&root, "test.example", &"0".repeat(64)).is_err());
        restore_previous(&root, "test.example", &installed.sha256).unwrap();
        assert_eq!(
            load(&root, "test.example").unwrap().manifest["version"],
            "1.0.0"
        );
        assert_eq!(
            std::fs::read_dir(&root)
                .unwrap()
                .flatten()
                .filter(|e| e.path().extension().is_some_and(|x| x == "css"))
                .count(),
            1
        );
        assert!(
            root.canonicalize()
                .unwrap()
                .starts_with(std::env::temp_dir().canonicalize().unwrap())
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_traversal_metadata_only_and_wrong_sdk() {
        for id in ["../outside", "foo/../../bar", "CON", "foo..bar", "a:b.c"] {
            assert!(!valid_id(id));
        }
        let root = std::env::temp_dir();
        assert!(
            install(
                &root,
                "{\"id\":\"test.example\",\"name\":\"Not a package\"}",
                None
            )
            .is_err()
        );
        let mut package: Package = serde_json::from_str(&fixture("1.0.0")).unwrap();
        package.manifest["sdkVersion"] = json!(999);
        assert!(validate(&package).is_err());
    }
}
