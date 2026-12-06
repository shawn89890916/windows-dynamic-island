//! Non-blocking island permission approvals for Codex and local agent bridges
//! via `POST /agent/permission` (alias `/codex/permission`) and `DELETE /agent/permission/{id}`.

use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::Manager;
use tiny_http::{Header, Request, Response};

use super::CodexState;
use crate::providers::activities::Activities;
use crate::providers::claude::activity::Activity;
use crate::providers::claude::permissions::{Decision, PermissionView};
use crate::providers::claude::{project_name, Status};
use crate::providers::now_ms;
use crate::settings::Settings;

const ENABLED_KEY: &str = "agents.approveInIsland";
const DEFAULT_TIMEOUT_S: u64 = 300;
const MIN_TIMEOUT_S: u64 = 5;
const MAX_TIMEOUT_S: u64 = 590;
const DETAIL_CHARS: usize = 400;

struct Pending {
    view: PermissionView,
    session_id: String,
    project: String,
    cwd: String,
    request: Request,
    expires_at: Instant,
}

static PENDING: OnceLock<Mutex<Vec<Pending>>> = OnceLock::new();

fn queue() -> &'static Mutex<Vec<Pending>> {
    PENDING.get_or_init(|| Mutex::new(Vec::new()))
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedRequest {
    id: String,
    session_id: String,
    project: String,
    cwd: String,
    tool: String,
    detail: Option<String>,
    always: Option<String>,
    timeout_s: u64,
}

fn parse_request(v: &Value) -> Option<ParsedRequest> {
    let trim_opt = |k: &str, max: usize| -> Option<String> {
        let s = v.get(k).and_then(Value::as_str)?.trim();
        (!s.is_empty()).then(|| s.chars().take(max).collect())
    };
    let tool = trim_opt("tool", 64)?;
    let cwd = trim_opt("cwd", 300).unwrap_or_default();
    let project = trim_opt("project", 120)
        .or_else(|| (!cwd.is_empty()).then(|| project_name(&cwd)))
        .unwrap_or_else(|| "Codex".into());
    let session_id = trim_opt("sessionId", 128).unwrap_or_else(|| {
        if cwd.is_empty() {
            format!("codex:{}", now_ms())
        } else {
            format!("codex:{cwd}")
        }
    });
    let id = trim_opt("id", 128).unwrap_or_else(|| format!("perm-{:x}", now_ms()));
    let timeout_s = v
        .get("timeout")
        .and_then(Value::as_u64)
        .unwrap_or(DEFAULT_TIMEOUT_S)
        .clamp(MIN_TIMEOUT_S, MAX_TIMEOUT_S);

    Some(ParsedRequest {
        id,
        session_id,
        project,
        cwd,
        tool,
        detail: trim_opt("detail", DETAIL_CHARS),
        always: trim_opt("always", 160),
        timeout_s,
    })
}

fn enabled(activities: &Activities) -> bool {
    activities
        .app()
        .state::<Settings>()
        .get(ENABLED_KEY)
        .and_then(|v| v.as_bool())
        .unwrap_or(true)
}

/// Holds a local agent permission request open until decided in the island or timed out.
pub fn hold(activities: &Activities, v: &Value, request: Request) -> Result<Option<Request>, (u16, Value, Request)> {
    let Some(parsed) = parse_request(v) else {
        return Err((400, json!({ "error": "missing required 'tool' field" }), request));
    };
    if !enabled(activities) {
        return Ok(Some(request));
    }

    let view = PermissionView {
        id: parsed.id,
        tool: parsed.tool,
        detail: parsed.detail,
        always: parsed.always,
        since: now_ms(),
    };
    let pending = Pending {
        view,
        session_id: parsed.session_id,
        project: parsed.project,
        cwd: parsed.cwd,
        request,
        expires_at: Instant::now() + Duration::from_secs(parsed.timeout_s),
    };
    queue().lock().unwrap().push(pending);
    super::republish();
    Ok(None)
}

fn decision_payload(id: &str, decision: Decision) -> Value {
    let name = match decision {
        Decision::Allow => "allow",
        Decision::Always => "always",
        Decision::Deny => "deny",
    };
    json!({ "id": id, "decision": name })
}

fn respond(request: Request, status: u16, body: &Value) {
    let json_hdr = Header::from_bytes("Content-Type", "application/json; charset=utf-8").unwrap();
    let _ = request.respond(
        Response::from_string(body.to_string())
            .with_status_code(status)
            .with_header(json_hdr),
    );
}

/// Answers a held request from the island UI.
pub fn decide(id: &str, decision: Decision) -> Result<(), String> {
    let pending = {
        let mut list = queue().lock().unwrap();
        let idx = list
            .iter()
            .position(|p| p.view.id == id)
            .ok_or("this request was already answered")?;
        list.remove(idx)
    };
    let body = decision_payload(&pending.view.id, decision);
    respond(pending.request, 200, &body);
    super::republish();
    Ok(())
}

/// Cancels a held request via `DELETE /agent/permission/{id}`.
pub fn cancel(id: &str) -> bool {
    let removed = {
        let mut list = queue().lock().unwrap();
        if let Some(idx) = list.iter().position(|p| p.view.id == id) {
            Some(list.remove(idx))
        } else {
            None
        }
    };
    let Some(pending) = removed else {
        return false;
    };
    let body = json!({ "id": pending.view.id, "decision": "cancelled" });
    respond(pending.request, 200, &body);
    super::republish();
    true
}

/// Background reaper releasing timed-out permission holds.
pub fn watch() {
    loop {
        std::thread::sleep(Duration::from_secs(1));
        let now = Instant::now();
        let expired: Vec<Pending> = {
            let mut list = queue().lock().unwrap();
            let (done, kept): (Vec<_>, Vec<_>) = list.drain(..).partition(|p| p.expires_at <= now);
            *list = kept;
            done
        };
        if expired.is_empty() {
            continue;
        }
        for pending in expired {
            let body = json!({ "id": pending.view.id, "decision": "timeout" });
            respond(pending.request, 408, &body);
        }
        super::republish();
    }
}

/// Merges pending requests into `CodexState` sessions so the UI can approve them inline.
pub fn apply(state: &mut CodexState) {
    let list = queue().lock().unwrap();
    if list.is_empty() {
        return;
    }
    state.available = true;
    let now = now_ms();
    for pending in list.iter() {
        let idx = state
            .sessions
            .iter()
            .position(|s| s.id == pending.session_id || (!pending.cwd.is_empty() && s.cwd == pending.cwd));
        let activity = Some(Activity {
            kind: "run",
            arg: pending.view.detail.clone().or_else(|| Some(pending.view.tool.clone())),
            permission: true,
        });
        if let Some(i) = idx {
            let s = &mut state.sessions[i];
            s.status = Status::Waiting;
            s.activity = activity;
            s.permission = Some(pending.view.clone());
            s.last_event_at = s.last_event_at.max(now);
        } else {
            state.sessions.insert(
                0,
                super::Session {
                    id: pending.session_id.clone(),
                    project: pending.project.clone(),
                    cwd: pending.cwd.clone(),
                    status: Status::Waiting,
                    activity,
                    last_event_at: now,
                    permission: Some(pending.view.clone()),
                    ..Default::default()
                },
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_clamps_request_fields() {
        assert!(parse_request(&json!({})).is_none());
        assert!(parse_request(&json!({ "tool": "   " })).is_none());

        let parsed = parse_request(&json!({
            "id": "p1",
            "cwd": "D:/work/demo",
            "tool": "Bash",
            "detail": "a".repeat(500),
            "always": "Bash(bun test)",
            "timeout": 9999
        }))
        .unwrap();
        assert_eq!(parsed.id, "p1");
        assert_eq!(parsed.project, "demo");
        assert_eq!(parsed.timeout_s, MAX_TIMEOUT_S);
        assert_eq!(parsed.detail.as_deref().map(|s| s.chars().count()), Some(DETAIL_CHARS));
        assert_eq!(parsed.always.as_deref(), Some("Bash(bun test)"));
    }

    #[test]
    fn formats_decision_payload() {
        assert_eq!(decision_payload("r1", Decision::Allow), json!({ "id": "r1", "decision": "allow" }));
        assert_eq!(decision_payload("r2", Decision::Always), json!({ "id": "r2", "decision": "always" }));
        assert_eq!(decision_payload("r3", Decision::Deny), json!({ "id": "r3", "decision": "deny" }));
    }

    #[test]
    fn apply_is_noop_when_queue_empty() {
        let mut state = CodexState::default();
        apply(&mut state);
        assert!(!state.available);
        assert!(state.sessions.is_empty());
    }
}
