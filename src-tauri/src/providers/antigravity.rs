//! Read-only quota integration with the running Antigravity app's local service.
//! Service CSRF tokens stay in this process and are never published to the UI.
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{Value, json};

use super::Provider;
use crate::hub::Hub;

#[derive(Clone, Deserialize, PartialEq, Eq)]
struct LocalServer {
    port: u16,
    csrf: String,
    address: std::net::IpAddr,
}

#[derive(Default, Deserialize)]
struct Discovery {
    running: bool,
    servers: Vec<LocalServer>,
}

#[cfg(windows)]
fn registered_executables() -> Vec<PathBuf> {
    use windows_registry::{CURRENT_USER, LOCAL_MACHINE};

    let mut result = Vec::new();
    for hive in [&CURRENT_USER, &LOCAL_MACHINE] {
        let apps_path = r"Software\Microsoft\Windows\CurrentVersion\App Paths\Antigravity.exe";
        if let Ok(path) = hive.open(apps_path).and_then(|key| key.get_string("")) {
            result.push(PathBuf::from(path.trim_matches('"')));
        }
        for uninstall in [
            r"Software\Microsoft\Windows\CurrentVersion\Uninstall",
            r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ] {
            let Ok(root) = hive.open(uninstall) else {
                continue;
            };
            let Ok(keys) = root.keys() else { continue };
            for name in keys {
                let Ok(entry) = root.open(name) else { continue };
                if !entry.get_string("DisplayName").is_ok_and(|name| {
                    name.split_whitespace()
                        .next()
                        .is_some_and(|word| word.eq_ignore_ascii_case("Antigravity"))
                }) {
                    continue;
                }
                if let Ok(icon) = entry.get_string("DisplayIcon") {
                    let path = icon.split_once(",").map_or(icon.as_str(), |(path, _)| path);
                    result.push(PathBuf::from(path.trim().trim_matches('"')));
                }
                if let Ok(path) = entry.get_string("InstallLocation") {
                    result.push(PathBuf::from(path.trim_matches('"')).join("Antigravity.exe"));
                }
            }
        }
    }
    result
}

#[cfg(not(windows))]
fn registered_executables() -> Vec<PathBuf> {
    vec![]
}

fn executable() -> Option<PathBuf> {
    let standard_locations = [
        ("LOCALAPPDATA", "Programs/antigravity/Antigravity.exe"),
        ("ProgramFiles", "Antigravity/Antigravity.exe"),
        ("ProgramFiles", "Google/Antigravity/Antigravity.exe"),
        ("ProgramFiles(x86)", "Antigravity/Antigravity.exe"),
    ];
    standard_locations
        .into_iter()
        .filter_map(|(base, suffix)| {
            std::env::var_os(base).map(|path| PathBuf::from(path).join(suffix))
        })
        .chain(registered_executables())
        .find(|path| {
            path.is_absolute()
                && path
                    .file_name()
                    .is_some_and(|name| name.eq_ignore_ascii_case("Antigravity.exe"))
                && path.is_file()
        })
}

#[cfg(windows)]
fn discover(executable: Option<&std::path::Path>) -> Discovery {
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    let modern = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default())
        .join("Programs/PowerShell/7.6.6/pwsh.exe");
    let shell = if modern.is_file() {
        modern
    } else {
        PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_default())
            .join("System32/WindowsPowerShell/v1.0/powershell.exe")
    };
    let script = r#"
$ErrorActionPreference='Stop'
$install = $env:ISLAND_ANTIGRAVITY_DIR
$running = $false
$items = @()
Get-CimInstance Win32_Process -Filter "name='Antigravity.exe' OR name='language_server.exe' OR name='language_server_windows_x64.exe' OR name='language_server_windows_arm64.exe'" | ForEach-Object {
    $path = $_.ExecutablePath
    if ($path -and (($install -and $path.StartsWith($install + '\', [StringComparison]::OrdinalIgnoreCase)) -or $path -match '[\\/]antigravity(?:-ide)?[\\/]')) {
        $running = $true
        if ($_.Name -ne 'Antigravity.exe' -and $_.CommandLine -and $items.Count -lt 8) {
            $csrf = [regex]::Match($_.CommandLine,'--csrf_token[=\s]+([^\s"]+)').Groups[1].Value
            if ($csrf) {
                Get-NetTCPConnection -State Listen -OwningProcess $_.ProcessId -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -in '127.0.0.1','::1' } | ForEach-Object {
                    if ($items.Count -lt 8) { $items += @{port=$_.LocalPort; csrf=$csrf; address=$_.LocalAddress} }
                }
            }
        }
    }
}
ConvertTo-Json -InputObject @{running=$running; servers=@($items)} -Compress
"#;
    let Ok(mut child) = Command::new(shell)
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env(
            "ISLAND_ANTIGRAVITY_DIR",
            executable
                .and_then(std::path::Path::parent)
                .unwrap_or_else(|| std::path::Path::new(""))
                .as_os_str(),
        )
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .spawn()
    else {
        return Discovery::default();
    };
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    return Discovery::default();
                }
                break;
            }
            Ok(None) if started.elapsed() < Duration::from_secs(8) => {
                std::thread::sleep(Duration::from_millis(100))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Discovery::default();
            }
        }
    }
    let mut output = String::new();
    if let Some(stdout) = child.stdout.take() {
        let _ = stdout.take(16 * 1024).read_to_string(&mut output);
    }
    let mut found: Discovery =
        serde_json::from_str(output.trim_start_matches('\u{feff}').trim()).unwrap_or_default();
    found.servers.retain(|server| {
        server.port > 0 && server.address.is_loopback() && !server.csrf.is_empty()
    });
    found
}

#[cfg(not(windows))]
fn discover(_executable: Option<&std::path::Path>) -> Discovery {
    Discovery::default()
}

fn parse_limits(payload: &Value) -> Vec<Value> {
    let Some(groups) = payload
        .pointer("/response/groups")
        .and_then(Value::as_array)
    else {
        return vec![];
    };
    let mut limits = vec![];
    for (i, group) in groups.iter().take(8).enumerate() {
        let label = group["displayName"].as_str().unwrap_or("Antigravity");
        if let Some(buckets) = group["buckets"].as_array() {
            for bucket in buckets.iter().take(8) {
                let Some(remaining) = bucket["remainingFraction"].as_f64() else {
                    continue;
                };
                if !(0.0..=1.0).contains(&remaining) {
                    continue;
                }
                let window = bucket["window"].as_str().unwrap_or("quota");
                let duration = match window {
                    "5h" => "5 小时",
                    "weekly" => "每周",
                    other => other,
                };
                let reset = bucket["resetTime"]
                    .as_str()
                    .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
                    .map(|d| d.timestamp_millis());
                limits.push(json!({"id":format!("antigravity-{i}-{window}"),"label":format!("{label} · {duration}"),"usedPct":(1.0-remaining)*100.0,"resetsAt":reset}));
            }
        }
    }
    limits
}

fn quota(server: &LocalServer) -> Result<Vec<Value>, ()> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(3)))
        .build()
        .into();
    let endpoint = std::net::SocketAddr::new(server.address, server.port);
    let mut response = agent.post(&format!("http://{endpoint}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary"))
        .header("x-codeium-csrf-token", &server.csrf).header("Connect-Protocol-Version", "1").header("Content-Type", "application/json").send(b"{}").map_err(|_| ())?;
    let body = response
        .body_mut()
        .with_config()
        .limit(512 * 1024)
        .read_to_string()
        .map_err(|_| ())?;
    let payload: Value = serde_json::from_str(&body).map_err(|_| ())?;
    let limits = parse_limits(&payload);
    if limits.is_empty() {
        Err(())
    } else {
        Ok(limits)
    }
}

#[derive(Default)]
pub struct AntigravityProvider;

fn status(installed: bool, running: bool, quota: Option<&[Value]>) -> Value {
    json!({
        "available": installed || running,
        "installed": installed,
        "running": running,
        "connected": quota.is_some(),
        "limits": quota.unwrap_or_default(),
        "sessions": [],
    })
}

impl Provider for AntigravityProvider {
    fn id(&self) -> &'static str {
        "gemini"
    }
    fn start(self: Arc<Self>, hub: Arc<Hub>) {
        std::thread::spawn(move || {
            let mut installed_exe = executable();
            hub.publish(self.id(), status(installed_exe.is_some(), false, None));
            let mut last = None::<(LocalServer, Vec<Value>, Instant)>;
            loop {
                let found = discover(installed_exe.as_deref());
                if let Some((server, _, _)) = &last
                    && !found.servers.contains(server)
                {
                    last = None;
                }
                if !found.servers.is_empty()
                    && last
                        .as_ref()
                        .is_none_or(|(_, _, time)| time.elapsed() >= Duration::from_secs(60))
                {
                    last = found.servers.iter().find_map(|server| {
                        quota(server)
                            .ok()
                            .map(|limits| (server.clone(), limits, Instant::now()))
                    });
                }
                hub.publish(
                    self.id(),
                    status(
                        installed_exe.is_some(),
                        found.running,
                        last.as_ref().map(|(_, limits, _)| limits.as_slice()),
                    ),
                );
                std::thread::sleep(Duration::from_secs(12));
                if installed_exe.as_ref().is_none_or(|path| !path.is_file()) {
                    installed_exe = executable();
                }
            }
        });
    }
    fn action(&self, action: &str, _payload: Value) -> Result<Value, String> {
        if action != "launch" {
            return Err("不支持的 Antigravity 操作".into());
        }
        let exe = executable().ok_or("未找到 Antigravity 安装程序")?;
        std::process::Command::new(exe)
            .spawn()
            .map_err(|_| "无法启动 Antigravity")?;
        Ok(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn installation_runtime_and_quota_are_independent() {
        let installed = status(true, false, None);
        assert_eq!(installed["available"], true);
        assert_eq!(installed["installed"], true);
        assert_eq!(installed["running"], false);
        assert_eq!(installed["connected"], false);

        let running = status(false, true, None);
        assert_eq!(running["available"], true);
        assert_eq!(running["running"], true);
        assert_eq!(running["connected"], false);

        let connected = status(true, true, Some(&[json!({"usedPct": 25})]));
        assert_eq!(connected["connected"], true);
        assert_eq!(connected["limits"][0]["usedPct"], 25);
    }

    #[test]
    fn reads_real_remaining_fractions_and_reset_dates() {
        let data = json!({"response":{"groups":[{"displayName":"Gemini Models","buckets":[{"window":"5h","remainingFraction":0.75,"resetTime":"2026-11-03T08:22:05Z"},{"window":"weekly","remainingFraction":0.4}]}]}});
        let limits = parse_limits(&data);
        assert_eq!(limits.len(), 2);
        assert_eq!(limits[0]["usedPct"], 25.0);
        assert!(limits[0]["resetsAt"].as_i64().unwrap() > 0);
        assert_eq!(limits[1]["resetsAt"], Value::Null);
        assert!(
            parse_limits(&json!({"response":{"groups":[{"buckets":[{"remainingFraction":2.0}]}]}}))
                .is_empty()
        );
    }
}
