//! Read-only local environment probing for zero-friction plugin setup:
//! - Clash / Mihomo external controller discovery (`detect_vpn_controller`)
//! - Obsidian vault registry discovery (`detect_obsidian_vaults`)
//! - Voidtools Everything HTTP server port probing (`detect_everything_port`)

use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAX_CONFIG_BYTES: u64 = 512 * 1024;
const MAX_OBSIDIAN_BYTES: u64 = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VpnDetectResult {
    pub found: bool,
    pub endpoint: Option<String>,
    pub secret: Option<String>,
    pub client_name: Option<String>,
    pub mode: Option<String>,
    pub default_group: Option<String>,
    pub groups: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedObsidianVault {
    pub id: String,
    pub name: String,
    pub path: String,
    pub open: bool,
    pub ts: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EverythingDetectResult {
    pub found: bool,
    pub port: Option<u16>,
    pub running: bool,
    pub total_results: Option<u64>,
}

fn ensure_allowed_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    if matches!(
        window.label(),
        crate::window::ISLAND_LABEL | crate::settings::SETTINGS_LABEL
    ) {
        Ok(())
    } else {
        Err("不支持的设置窗口".into())
    }
}

fn read_capped_string(path: &Path, limit: u64) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    let mut text = String::new();
    file.take(limit).read_to_string(&mut text).ok()?;
    Some(text)
}

fn strip_yaml_value(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Some(first @ ('"' | '\'')) = trimmed.chars().next() {
        let mut out = String::new();
        let mut escaped = false;
        for ch in trimmed[1..].chars() {
            if first == '"' && !escaped && ch == '\\' {
                escaped = true;
                continue;
            }
            if !escaped && ch == first {
                return out.trim().to_string();
            }
            escaped = false;
            out.push(ch);
        }
        return out.trim().to_string();
    }
    // Strip inline `# ...` comments outside quotes.
    let without_comment = trimmed
        .split_once('#')
        .map_or(trimmed, |(before, _)| before);
    without_comment.trim().to_string()
}

fn normalize_controller_endpoint(raw: &str) -> Option<String> {
    let val = strip_yaml_value(raw);
    if val.is_empty() {
        return None;
    }
    let candidate = if let Some(port_str) = val.strip_prefix(':') {
        format!("http://127.0.0.1:{port_str}")
    } else if val.starts_with("http://") || val.starts_with("https://") {
        val
    } else {
        format!("http://{val}")
    };
    let parsed = url::Url::parse(&candidate).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let host = parsed.host_str()?;
    let loopback_host = match host {
        "127.0.0.1" | "0.0.0.0" | "localhost" | "[::]" | "::" => "127.0.0.1",
        "[::1]" | "::1" => "[::1]",
        _ => return None,
    };
    let port = parsed.port_or_known_default()?;
    Some(format!("{}://{loopback_host}:{port}", parsed.scheme()))
}

pub(crate) fn parse_clash_yaml_controller(text: &str) -> (Option<String>, Option<String>) {
    let mut endpoint = None;
    let mut secret = None;
    for line in text.lines() {
        let trimmed = line.trim_start();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        // Only inspect top-level keys (zero indentation) so nested rule blocks can't match.
        if line.len() != trimmed.len() {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("external-controller:") {
            if let Some(norm) = normalize_controller_endpoint(rest) {
                endpoint = Some(norm);
            }
        } else if let Some(rest) = trimmed.strip_prefix("secret:") {
            let s = strip_yaml_value(rest);
            if !s.is_empty() {
                secret = Some(s);
            }
        }
    }
    (endpoint, secret)
}

fn clash_config_candidates() -> Vec<(&'static str, PathBuf)> {
    let mut paths = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        let base = PathBuf::from(appdata);
        paths.push((
            "Clash Verge Rev",
            base.join("io.github.clash-verge-rev.clash-verge-rev")
                .join("clash-verge.yaml"),
        ));
        paths.push(("Clash Verge", base.join("clash-verge").join("clash-verge.yaml")));
        paths.push(("Mihomo Party", base.join("mihomo-party").join("config.yaml")));
        paths.push((
            "Mihomo Party",
            base.join("mihomo-party").join("work").join("config.yaml"),
        ));
        paths.push(("FlClash", base.join("FlClash").join("config.yaml")));
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        let base = PathBuf::from(home).join(".config");
        paths.push(("Clash", base.join("clash").join("config.yaml")));
        paths.push(("Mihomo", base.join("mihomo").join("config.yaml")));
    }
    paths
}

fn build_local_agent(timeout_ms: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .proxy(None)
        .http_status_as_error(false)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_millis(timeout_ms)))
        .build()
        .into()
}

fn probe_clash_controller(
    agent: &ureq::Agent,
    endpoint: &str,
    secret: &str,
    client_name: Option<String>,
) -> Option<VpnDetectResult> {
    let auth = format!("Bearer {}", secret.trim());
    let mut cfg_res = agent
        .get(format!("{endpoint}/configs"))
        .header("Authorization", &auth)
        .call()
        .ok()?;
    if !matches!(cfg_res.status().as_u16(), 200..=299) {
        return None;
    }
    let cfg_body = cfg_res
        .body_mut()
        .with_config()
        .limit(MAX_CONFIG_BYTES)
        .read_to_string()
        .ok()?;
    let cfg_json: Value = serde_json::from_str(&cfg_body).ok()?;
    let mode = cfg_json.get("mode")?.as_str()?.to_string();

    let mut groups = Vec::new();
    let mut default_group = None;
    if let Ok(mut proxies_res) = agent
        .get(format!("{endpoint}/proxies"))
        .header("Authorization", &auth)
        .call()
        && matches!(proxies_res.status().as_u16(), 200..=299)
        && let Ok(proxies_body) = proxies_res
            .body_mut()
            .with_config()
            .limit(2 * 1024 * 1024)
            .read_to_string()
        && let Ok(proxies_json) = serde_json::from_str::<Value>(&proxies_body)
        && let Some(map) = proxies_json.get("proxies").and_then(Value::as_object)
    {
        for (name, node) in map {
            if node.get("type").and_then(Value::as_str) == Some("Selector") {
                groups.push(name.clone());
            }
        }
        groups.sort();
        default_group = groups
            .iter()
            .find(|g| g.as_str() != "GLOBAL")
            .cloned()
            .or_else(|| groups.first().cloned());
    }

    Some(VpnDetectResult {
        found: true,
        endpoint: Some(endpoint.to_string()),
        secret: (!secret.trim().is_empty()).then(|| secret.trim().to_string()),
        client_name,
        mode: Some(mode),
        default_group,
        groups,
    })
}

fn detect_vpn_controller_blocking() -> VpnDetectResult {
    let mut probes: Vec<(String, String, Option<String>)> = Vec::new();
    let mut secrets = Vec::new();

    for (client_name, path) in clash_config_candidates() {
        let Some(content) = read_capped_string(&path, MAX_CONFIG_BYTES) else {
            continue;
        };
        let (ep, sec) = parse_clash_yaml_controller(&content);
        if let Some(s) = &sec
            && !secrets.contains(s)
        {
            secrets.push(s.clone());
        }
        if let Some(ep) = ep {
            probes.push((ep, sec.unwrap_or_default(), Some(client_name.to_string())));
        }
    }
    secrets.push(String::new());

    for port in [9090u16, 9097, 9091, 9099, 50000] {
        let ep = format!("http://127.0.0.1:{port}");
        for sec in &secrets {
            probes.push((ep.clone(), sec.clone(), None));
        }
    }

    let agent = build_local_agent(700);
    let mut seen = HashSet::new();
    for (ep, sec, client_name) in probes {
        if !seen.insert((ep.clone(), sec.clone())) {
            continue;
        }
        if let Some(result) = probe_clash_controller(&agent, &ep, &sec, client_name) {
            return result;
        }
    }

    VpnDetectResult {
        found: false,
        endpoint: None,
        secret: None,
        client_name: None,
        mode: None,
        default_group: None,
        groups: Vec::new(),
    }
}

#[derive(Deserialize)]
struct ObsidianVaultEntry {
    path: String,
    #[serde(default)]
    ts: u64,
    #[serde(default)]
    open: bool,
}

#[derive(Deserialize)]
struct ObsidianConfigFile {
    #[serde(default)]
    vaults: std::collections::HashMap<String, ObsidianVaultEntry>,
}

pub(crate) fn parse_obsidian_vaults_json(raw: &str, check_exists: bool) -> Vec<DetectedObsidianVault> {
    let Ok(parsed) = serde_json::from_str::<ObsidianConfigFile>(raw) else {
        return Vec::new();
    };
    let mut list: Vec<DetectedObsidianVault> = parsed
        .vaults
        .into_iter()
        .filter_map(|(id, entry)| {
            let trimmed = entry.path.trim();
            if trimmed.is_empty() {
                return None;
            }
            let p = Path::new(trimmed);
            if check_exists && !p.is_dir() {
                return None;
            }
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| trimmed.to_string());
            Some(DetectedObsidianVault {
                id,
                name,
                path: trimmed.to_string(),
                open: entry.open,
                ts: entry.ts,
            })
        })
        .collect();

    list.sort_by(|a, b| {
        b.open
            .cmp(&a.open)
            .then(b.ts.cmp(&a.ts))
            .then(a.name.cmp(&b.name))
    });
    list
}

fn detect_obsidian_vaults_blocking() -> Vec<DetectedObsidianVault> {
    let Ok(appdata) = std::env::var("APPDATA") else {
        return Vec::new();
    };
    let path = PathBuf::from(appdata).join("obsidian").join("obsidian.json");
    let Some(raw) = read_capped_string(&path, MAX_OBSIDIAN_BYTES) else {
        return Vec::new();
    };
    parse_obsidian_vaults_json(&raw, true)
}

fn detect_everything_port_blocking() -> EverythingDetectResult {
    let running = crate::providers::process::find_exe("everything").is_some();
    let agent = build_local_agent(600);
    for port in [8080u16, 80, 8081, 8888, 8000] {
        let url = format!("http://127.0.0.1:{port}/?search=&json=1&count=1");
        let Ok(mut res) = agent.get(&url).call() else {
            continue;
        };
        if !matches!(res.status().as_u16(), 200..=299) {
            continue;
        }
        let Ok(body) = res
            .body_mut()
            .with_config()
            .limit(MAX_CONFIG_BYTES)
            .read_to_string()
        else {
            continue;
        };
        if let Ok(json) = serde_json::from_str::<Value>(&body)
            && json.get("results").is_some_and(Value::is_array)
        {
            return EverythingDetectResult {
                found: true,
                port: Some(port),
                running,
                total_results: json.get("totalResults").and_then(Value::as_u64),
            };
        }
    }

    EverythingDetectResult {
        found: false,
        port: None,
        running,
        total_results: None,
    }
}

#[tauri::command]
pub async fn detect_vpn_controller(window: tauri::WebviewWindow) -> Result<VpnDetectResult, String> {
    ensure_allowed_window(&window)?;
    tauri::async_runtime::spawn_blocking(detect_vpn_controller_blocking)
        .await
        .map_err(|_| "探测任务被取消".into())
}

#[tauri::command]
pub async fn detect_obsidian_vaults(window: tauri::WebviewWindow) -> Result<Vec<DetectedObsidianVault>, String> {
    ensure_allowed_window(&window)?;
    tauri::async_runtime::spawn_blocking(detect_obsidian_vaults_blocking)
        .await
        .map_err(|_| "探测任务被取消".into())
}

#[tauri::command]
pub async fn detect_everything_port(window: tauri::WebviewWindow) -> Result<EverythingDetectResult, String> {
    ensure_allowed_window(&window)?;
    tauri::async_runtime::spawn_blocking(detect_everything_port_blocking)
        .await
        .map_err(|_| "探测任务被取消".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_clash_yaml_controller_and_secret_formats() {
        let yaml = r#"
port: 7890
external-controller: '0.0.0.0:9097' # clash verge default
secret: "my-secret-token"
proxies:
  - name: nested
    external-controller: 192.168.1.5:9090
"#;
        let (ep, sec) = parse_clash_yaml_controller(yaml);
        assert_eq!(ep.as_deref(), Some("http://127.0.0.1:9097"));
        assert_eq!(sec.as_deref(), Some("my-secret-token"));

        let short = "external-controller: :9090\nsecret: plain # inline comment\n";
        let (ep2, sec2) = parse_clash_yaml_controller(short);
        assert_eq!(ep2.as_deref(), Some("http://127.0.0.1:9090"));
        assert_eq!(sec2.as_deref(), Some("plain"));

        let remote = "external-controller: 10.0.0.2:9090\n";
        assert_eq!(parse_clash_yaml_controller(remote).0, None);
    }

    #[test]
    fn parses_and_sorts_obsidian_vaults_with_open_first() {
        let raw = r#"{
            "vaults": {
                "a1": { "path": "D:\\Notes\\Archive", "ts": 1000, "open": false },
                "b2": { "path": "D:\\Notes\\Work", "ts": 500, "open": true },
                "c3": { "path": "D:\\Notes\\Daily", "ts": 2000, "open": false }
            }
        }"#;
        let list = parse_obsidian_vaults_json(raw, false);
        assert_eq!(list.len(), 3);
        assert_eq!(list[0].name, "Work");
        assert!(list[0].open);
        assert_eq!(list[1].name, "Daily");
        assert_eq!(list[2].name, "Archive");
    }
}
