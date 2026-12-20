//! Read the signed-in account through the official Codex app-server protocol.
//! Never open auth files, persist account identifiers, or log RPC payloads.
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use serde_json::Value;
use tauri::Manager;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::oneshot;

use super::{LimitSource, LimitWindow, Limits};
use crate::{hub::Hub, providers::now_ms, settings::Settings};

const PERIOD: u64 = 300_000;

// Recover promptly from a transient app-server startup or network failure.
// Bound repeated launches on machines without a usable signed-in CLI.
const fn refresh_delay(failures: u8) -> u64 {
    match failures {
        0 => PERIOD,
        1 => 30_000,
        2 => 60_000,
        3 => 120_000,
        _ => PERIOD,
    }
}

#[derive(Default)]
pub(super) struct Refresh {
    pub(super) failed: Option<bool>,
    due: u64,
    failures: u8,
    pub(super) failure: Option<&'static str>,
    pending: Option<oneshot::Receiver<Result<Limits, &'static str>>>,
    snapshot: Option<Limits>,
}

impl Refresh {
    pub(super) fn current(
        &mut self,
        hub: &Hub,
        now: u64,
        local: Option<&Limits>,
    ) -> Option<Limits> {
        if let Some(rx) = &mut self.pending {
            match rx.try_recv() {
                Err(oneshot::error::TryRecvError::Empty) => {}
                result => {
                    self.pending = None;
                    let response = result.unwrap_or(Err("unavailable"));
                    self.failure = response.as_ref().err().copied();
                    self.snapshot = response.ok();
                    self.failed = Some(self.snapshot.is_none());
                    self.failures = if self.snapshot.is_some() {
                        0
                    } else {
                        self.failures.saturating_add(1)
                    };
                    self.due = now.saturating_add(refresh_delay(self.failures));
                }
            }
        }
        if self.pending.is_none() && now >= self.due {
            self.due = now + PERIOD;
            if hub
                .app()
                .state::<Settings>()
                .get("module.ai-agents.enabled")
                .and_then(|v| v.as_bool())
                != Some(false)
            {
                let (tx, rx) = oneshot::channel();
                self.pending = Some(rx);
                tauri::async_runtime::spawn(async move {
                    let response = match executable() {
                        None => Err("missing"),
                        Some(path) => {
                            match tokio::time::timeout(Duration::from_secs(25), request(path)).await
                            {
                                Err(_) => Err("timeout"),
                                Ok(limits) => limits.ok_or("unavailable"),
                            }
                        }
                    };
                    let _ = tx.send(response);
                });
            } else {
                self.snapshot = None;
                self.failed = None;
                self.failure = None;
                self.failures = 0;
            }
        }
        // Do not merge windows across buckets, sessions, or accounts.
        valid(self.snapshot.as_ref().or(local), now / 1000)
    }
}

fn valid(snapshot: Option<&Limits>, now_s: u64) -> Option<Limits> {
    let mut limits = snapshot?.clone();
    for slot in [&mut limits.primary, &mut limits.secondary] {
        if slot
            .as_ref()
            .is_some_and(|w| w.resets_at.is_some_and(|t| t <= now_s))
        {
            *slot = None;
        }
    }
    (limits.primary.is_some() || limits.secondary.is_some()).then_some(limits)
}

#[cfg(windows)]
fn desktop_cli() -> Option<PathBuf> {
    use windows::{Management::Deployment::PackageManager, core::HSTRING};
    let packages = PackageManager::new()
        .ok()?
        .FindPackagesByUserSecurityIdPackageFamilyName(
            &HSTRING::new(),
            &HSTRING::from("OpenAI.Codex_2p2nqsd0c76g0"),
        )
        .ok()?;
    let package = packages.First().ok()?.Current().ok()?;
    let exe =
        PathBuf::from(package.InstalledPath().ok()?.to_os_string()).join("app/resources/codex.exe");
    exe.is_file().then_some(exe)
}

fn executable() -> Option<PathBuf> {
    #[cfg(windows)]
    if let Some(path) = desktop_cli() {
        return Some(path);
    }
    // Resolve an executable directly. Never invoke a shell or a project-local shim.
    std::env::split_paths(&std::env::var_os("PATH")?)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(if cfg!(windows) { "codex.exe" } else { "codex" }))
        .find(|path| path.is_file())
}

async fn request(path: PathBuf) -> Option<Limits> {
    let mut cmd = tokio::process::Command::new(path);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let mut child = cmd
        .args(["app-server", "--listen", "stdio://"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let mut input = child.stdin.take()?;
    let mut output = BufReader::new(child.stdout.take()?.take(512 * 1024)).lines();
    input.write_all(b"{\"id\":1,\"method\":\"initialize\",\"params\":{\"clientInfo\":{\"name\":\"island\",\"version\":\"1.0.0\"}}}\n").await.ok()?;
    let mut initialized = false;
    while let Some(line) = output.next_line().await.ok()? {
        if line.trim().is_empty() {
            continue;
        }
        let msg: Value = serde_json::from_str(&line).ok()?;
        // Server requests have their own ID space, independent of our two calls.
        if msg.get("method").is_some() {
            continue;
        }
        match msg["id"].as_u64() {
            Some(1) if !initialized && msg["result"].is_object() => {
                initialized = true;
                input.write_all(b"{\"method\":\"initialized\"}\n{\"id\":2,\"method\":\"account/rateLimits/read\"}\n").await.ok()?;
            }
            Some(2) if initialized => {
                let limits = parse(&msg["result"], now_ms());
                drop(input);
                let _ = tokio::time::timeout(Duration::from_secs(1), child.wait()).await;
                return limits;
            }
            Some(1 | 2) => return None,
            _ => {}
        }
    }
    None
}

fn parse(result: &Value, updated_at: u64) -> Option<Limits> {
    let buckets = result["rateLimitsByLimitId"].as_object();
    let bucket = match buckets {
        Some(map) if !map.is_empty() && !map.contains_key("codex") => {
            return Some(Limits {
                updated_at,
                source: LimitSource::Account,
                ..Limits::default()
            });
        }
        Some(map) if !map.is_empty() => map.get("codex")?,
        _ => &result["rateLimits"],
    };
    if bucket["limitId"].as_str().is_some_and(|id| id != "codex") {
        return None;
    }
    // Plan type and window length alone cannot prove that ChatGPT is included.
    let plan = bucket["planType"].as_str().or(result["planType"].as_str());
    let source = match bucket["limitName"].as_str() {
        Some(name) if name.eq_ignore_ascii_case("Shared Usage") => LimitSource::Shared,
        _ if plan.is_some_and(|v| {
            matches!(v.to_ascii_lowercase().as_str(), "plus" | "pro" | "business")
        }) =>
        {
            LimitSource::Shared
        }
        _ => LimitSource::Account,
    };
    let window = |w: &Value| {
        let pct = w["usedPercent"].as_f64()?;
        (0.0..=100.0).contains(&pct).then(|| LimitWindow {
            used_pct: pct,
            window_minutes: w["windowDurationMins"].as_u64(),
            resets_at: w["resetsAt"].as_u64(),
        })
    };
    if !bucket.is_object() {
        return None;
    }
    let limits = Limits {
        primary: window(&bucket["primary"]),
        secondary: window(&bucket["secondary"]),
        source,
        updated_at,
    };
    if limits.primary.is_none()
        && limits.secondary.is_none()
        && (!bucket["primary"].is_null() || !bucket["secondary"].is_null())
    {
        return None;
    }
    Some(limits)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn transient_failures_retry_early_then_return_to_normal_cadence() {
        assert_eq!(refresh_delay(1), 30_000);
        assert_eq!(refresh_delay(2), 60_000);
        assert_eq!(refresh_delay(3), 120_000);
        assert_eq!(refresh_delay(u8::MAX), PERIOD);
        assert_eq!(refresh_delay(0), PERIOD);
    }

    #[test]
    fn empty_is_authoritative_and_zero_is_a_real_window() {
        let empty = parse(&json!({"rateLimits":{"primary":null,"secondary":null}}), 1).unwrap();
        assert!(valid(Some(&empty), 1).is_none());
        assert!(parse(&json!({"error":{}}), 1).is_none());
        let weekly = parse(
            &json!({"rateLimits":{"secondary":{"usedPercent":0,"windowDurationMins":10080}}}),
            1,
        )
        .unwrap();
        assert_eq!(weekly.secondary.unwrap().used_pct, 0.0);
    }

    #[test]
    fn uses_only_the_account_bucket_even_for_weekly_only_plans() {
        let data = json!({"rateLimits":{"primary":{"usedPercent":90}},
            "rateLimitsByLimitId":{"codex":{"limitId":"codex","planType":"pro",
            "primary":{"usedPercent":35.5,"windowDurationMins":10080,"resetsAt":500}},
            "model":{"primary":{"usedPercent":100}}}});
        let limits = parse(&data, 1000).unwrap();
        assert_eq!(limits.source, LimitSource::Shared);
        assert_eq!(limits.primary.as_ref().unwrap().used_pct, 35.5);
        assert_eq!(limits.primary.as_ref().unwrap().window_minutes, Some(10080));
        assert!(valid(Some(&limits), 500).is_none());
    }

    #[test]
    fn shared_scope_requires_explicit_label_or_supported_chatgpt_plan() {
        for plan in ["plus", "pro", "business"] {
            let response = json!({"rateLimits":{"planType":plan,"limitId":"codex",
                "primary":{"usedPercent":42,"windowDurationMins":300,"resetsAt":9_999_999_999_u64}}});
            assert_eq!(parse(&response, 1).unwrap().source, LimitSource::Shared);
        }
        let response = json!({"rateLimits":{"planType":"unknown","limitId":"codex",
            "primary":{"usedPercent":42}}});
        assert_eq!(parse(&response, 1).unwrap().source, LimitSource::Account);
        let response = json!({"rateLimits":{"limitName":"Shared Usage","limitId":"codex",
            "primary":{"usedPercent":42}}});
        assert_eq!(parse(&response, 1).unwrap().source, LimitSource::Shared);
    }

    #[test]
    fn legacy_and_explicit_scope_and_expiration() {
        let data = json!({"rateLimits":{"planType":"plus",
            "primary":{"usedPercent":100,"resetsAt":10},
            "secondary":{"usedPercent":55,"resetsAt":20}}});
        let limits = valid(parse(&data, 10000).as_ref(), 10).unwrap();
        assert_eq!(limits.source, LimitSource::Shared);
        assert!(limits.primary.is_none());
        assert_eq!(limits.secondary.unwrap().resets_at, Some(20));
        assert!(
            parse(
                &json!({"rateLimits":{"limitId":"model","primary":{"usedPercent":2}}}),
                0
            )
            .is_none()
        );
        assert!(parse(&json!({"rateLimits":{"primary":{"usedPercent":-1}}}), 0).is_none());
        assert!(parse(&Value::Null, 0).is_none());
    }
}
