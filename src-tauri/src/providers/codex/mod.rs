//! OpenAI Codex: live session status, token usage, plan limits, and island
//! permission approvals via the local HTTP API (`permissions.rs`).

pub mod permissions;
mod account;
mod rollout;

use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use serde::Serialize;
use serde_json::Value;

use super::claude::activity::Activity;
use super::claude::permissions::{Decision, PermissionView};
use super::claude::{Status, TokenStats, Usage};
use super::Provider;
use crate::hub::Hub;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LimitSource {
    #[default]
    Local,
    Account,
    Shared,
}

pub const ID: &str = "codex";

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    pub project: String,
    pub cwd: String,
    pub status: Status,
    pub activity: Option<Activity>,
    pub turn_started_at: Option<u64>,
    pub finished_at: Option<u64>,
    pub last_event_at: u64,
    pub model: Option<String>,
    pub context_pct: Option<f64>,
    /// Start of the last reply, once the turn ended.
    pub summary: Option<String>,
    pub prompt: Option<String>,
    pub permission: Option<PermissionView>,
}

/// One rate-limit window as Codex reports it.
#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LimitWindow {
    pub used_pct: f64,
    /// Length of the window (300 = 5h, 10080 = a week).
    pub window_minutes: Option<u64>,
    /// Unix seconds.
    pub resets_at: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Limits {
    pub primary: Option<LimitWindow>,
    pub secondary: Option<LimitWindow>,
    pub source: LimitSource,
    /// Unix ms of the account response or local event.
    pub updated_at: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CodexState {
    /// Codex has been used on this computer (`~/.codex` exists).
    pub available: bool,
    pub sessions: Vec<Session>,
    pub limits: Option<Limits>,
    pub limits_failed: Option<bool>,
    pub limits_failure: Option<&'static str>,
    pub model: Option<String>,
    pub tokens_today: TokenStats,
    pub usage: Usage,
}

static HUB: OnceLock<Arc<Hub>> = OnceLock::new();
static LAST_STATE: OnceLock<Mutex<CodexState>> = OnceLock::new();

fn last_state() -> &'static Mutex<CodexState> {
    LAST_STATE.get_or_init(|| Mutex::new(CodexState::default()))
}

pub(crate) fn publish_rollout(state: CodexState) {
    *last_state().lock().unwrap() = state.clone();
    let mut merged = state;
    permissions::apply(&mut merged);
    if let Some(hub) = HUB.get() {
        hub.publish(ID, &merged);
    }
}

pub(crate) fn republish() {
    let mut merged = last_state().lock().unwrap().clone();
    permissions::apply(&mut merged);
    if let Some(hub) = HUB.get() {
        hub.publish(ID, &merged);
    }
}

/// `$CODEX_HOME`, or `~/.codex`.
pub fn codex_home() -> PathBuf {
    if let Some(dir) = std::env::var_os("CODEX_HOME") {
        return PathBuf::from(dir);
    }
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_default();
    home.join(".codex")
}

pub struct CodexProvider;

impl Provider for CodexProvider {
    fn id(&self) -> &'static str {
        ID
    }

    fn start(self: Arc<Self>, hub: Arc<Hub>) {
        let _ = HUB.set(hub.clone());
        std::thread::spawn(permissions::watch);
        std::thread::spawn(move || rollout::scan_loop(hub));
    }

    fn action(&self, action: &str, payload: Value) -> Result<Value, String> {
        match action {
            // Clicking a session opens its project in VS Code.
            "openProject" => {
                let cwd = payload.as_str().unwrap_or_default();
                if !cwd.is_empty() {
                    crate::settings::open_url(&super::claude::vscode_url(cwd));
                }
                Ok(Value::Null)
            }
            "permission" => {
                let id = payload["id"].as_str().ok_or("missing request id")?;
                let decision = payload["decision"].as_str().and_then(Decision::parse).ok_or("bad decision")?;
                permissions::decide(id, decision)?;
                Ok(Value::Null)
            }
            _ => Err(format!("codex: unknown action '{action}'")),
        }
    }
}
