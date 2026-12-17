//! Optional build only. No URL, executable, token, arguments or environment supplied by the WebView.
#[path = "coopanion/provision.rs"]
pub mod provision;
#[path = "coopanion/local.rs"]
mod local;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::Read,
    net::TcpListener,
    path::Path,
    process::{Child, Command},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, SyncSender},
    },
    time::Duration,
};
use tauri::{Emitter, Manager};
use tiny_http::{Method, Response, Server};

const ID: &str = "com.island.coopanion";
fn island_actions() -> &'static Value {
    static ACTIONS: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    ACTIONS.get_or_init(|| serde_json::from_str(include_str!("../coopanion-runtime/web/ruian-wolf/island-actions.json"))
        .expect("verified Island companion action vocabulary"))
}

fn valid_reaction(action: &str, data: &Value) -> bool {
    if action == "visibility" {
        return data.as_object().is_some_and(|m| m.len() == 1)
            && matches!(data["mode"].as_str(), Some("hide" | "show" | "mask" | "unmask"));
    }
    if !matches!(action, "event" | "preview") { return true; }
    if !data.as_object().is_some_and(|m| m.len() == 3) || data["source"] != "dynamic-island"
        || !matches!(data["motion"].as_str(), Some("low" | "medium" | "high")) {
        return false;
    }
    if action == "event" {
        return data["event"].as_str().and_then(|event| island_actions()["events"].get(event)).is_some();
    }
    data["word"].as_str().is_some_and(|word| {
        island_actions()["preview"].as_array().is_some_and(|v| v.iter().any(|a| a["id"] == word))
    })
}
struct BridgeAction {
    action: String,
    data: Value,
    reply: Option<SyncSender<Result<(), String>>>,
}
type Tx = SyncSender<BridgeAction>;
#[derive(Default)]
struct Runtime(Mutex<Option<Worker>>, Mutex<Option<(usize, u32)>>, Mutex<Option<Value>>, AtomicBool);

/// The Windows updater exits directly, bypassing RunEvent::Exit. Join only
/// our existing worker before launching the installer. Never touch stock.
#[cfg(windows)]
pub(crate) fn pause_for_update(app: &tauri::AppHandle) -> Result<bool, &'static str> {
    let runtime = app.state::<Runtime>();
    let mut slot = runtime.0.lock().map_err(|_| "Bridge unavailable")?;
    runtime.3.store(true, Ordering::Relaxed);
    let resume = slot.as_ref().and_then(|worker| worker.thread.as_ref())
        .is_some_and(|thread| !thread.is_finished())
        && runtime.2.lock().is_ok_and(|state| state.as_ref().is_some_and(|v| v["hidden"] == false));
    *slot = None;
    Ok(resume)
}

#[cfg(windows)]
pub(crate) fn recover_failed_update(app: &tauri::AppHandle, resume: bool) {
    let runtime = app.state::<Runtime>();
    if let Ok(mut slot) = runtime.0.lock() {
        runtime.3.store(false, Ordering::Relaxed);
        if resume && slot.is_none() && enabled(app) {
            match run(app) {
                Ok(worker) => *slot = Some(worker),
                Err(e) => { let _ = app.emit("coopanion://error", e); }
            }
        }
    }
}

// Coopanion's verified launcher starts Core and then a separate renderer
// process. Accept a surface only from that process tree, not just its name.
#[cfg(windows)]
fn linked_paint_window(handle: usize, root: u32) -> Option<(usize, u32)> {
    use std::{collections::BTreeMap, mem::size_of};
    use windows::Win32::{
        Foundation::{CloseHandle, HWND},
        System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
            TH32CS_SNAPPROCESS,
        },
        UI::WindowsAndMessaging::GetWindowThreadProcessId,
    };
    let mut pid = 0;
    unsafe {
        if GetWindowThreadProcessId(HWND(handle as *mut core::ffi::c_void), Some(&mut pid)) == 0 {
            return None;
        }
        if pid == root {
            return Some((handle, pid));
        }
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        let mut parents = BTreeMap::new();
        while more {
            parents.insert(entry.th32ProcessID, entry.th32ParentProcessID);
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
        let mut ancestor = pid;
        for _ in 0..6 {
            ancestor = *parents.get(&ancestor)?;
            if ancestor == root {
                return Some((handle, pid));
            }
        }
    }
    None
}
#[cfg(not(windows))]
fn linked_paint_window(_: usize, _: u32) -> Option<(usize, u32)> {
    None
}

/// The authenticated companion may place its own transparent surface in the
/// island stack, never a different app's window or its own settings popup.
#[cfg(windows)]
pub(crate) fn paint_window(app: &tauri::AppHandle) -> Option<windows::Win32::Foundation::HWND> {
    use windows::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            GWL_EXSTYLE, GetWindowLongPtrW, GetWindowThreadProcessId, IsWindowVisible,
            WS_EX_TOPMOST,
        },
    };
    let runtime = app.try_state::<Runtime>()?;
    let (handle, process) = (*runtime.1.try_lock().ok()?)?;
    let candidate = HWND(handle as *mut core::ffi::c_void);
    let mut current_pid = 0;
    unsafe {
        if GetWindowThreadProcessId(candidate, Some(&mut current_pid)) == 0
            || current_pid != process
            || !IsWindowVisible(candidate).as_bool()
            || GetWindowLongPtrW(candidate, GWL_EXSTYLE) & WS_EX_TOPMOST.0 as isize == 0
        {
            return None;
        }
    }
    Some(candidate)
}
struct Worker {
    sender: Option<Tx>,
    thread: Option<std::thread::JoinHandle<()>>,
}
impl Drop for Worker {
    fn drop(&mut self) {
        self.sender.take();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

struct Process(Child);
impl Drop for Process {
    fn drop(&mut self) {
        if matches!(self.0.try_wait(), Ok(None)) {
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                let system = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
                let _ = Command::new(Path::new(&system).join("System32").join("taskkill.exe"))
                    .args(["/PID", &self.0.id().to_string(), "/T", "/F"])
                    .creation_flags(0x08000000)
                    .status();
            }
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
}

// Bind the entire portable distribution, including resources, to a build-time digest.
// The mutable profile is a sibling, not part of the executable directory.
#[derive(Default)]
struct TreeBudget {
    entries: usize,
    bytes: u64,
}

fn inventory(
    root: &Path,
    dir: &Path,
    files: &mut Vec<String>,
    budget: &mut TreeBudget,
) -> Result<(), String> {
    if dir
        .strip_prefix(root)
        .map_err(|_| "Invalid sidecar path")?
        .components()
        .count()
        > 22
    {
        return Err("Sidecar tree exceeds maximum depth".into());
    }
    for item in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let path = item.map_err(|e| e.to_string())?.path();
        budget.entries += 1;
        if budget.entries > 7000 {
            return Err("Sidecar has too many files".into());
        }
        let metadata = std::fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
        #[cfg(windows)]
        let reparse = std::os::windows::fs::MetadataExt::file_attributes(&metadata) & 0x400 != 0;
        #[cfg(not(windows))]
        let reparse = metadata.file_type().is_symlink();
        if reparse || (!metadata.is_dir() && !metadata.is_file()) {
            return Err("Sidecar links are not allowed".into());
        }
        if path.is_dir() {
            inventory(root, &path, files, budget)?;
            continue;
        }
        let name = path
            .strip_prefix(root)
            .map_err(|e| e.to_string())?
            .to_str()
            .ok_or("Invalid name")?
            .replace('\\', "/");
        let file = std::fs::File::open(&path).map_err(|e| e.to_string())?;
        let size = metadata.len();
        budget.bytes = budget
            .bytes
            .checked_add(size)
            .filter(|v| *v <= 900 * 1024 * 1024)
            .ok_or("Sidecar too large")?;
        let mut digest = Sha256::new();
        let read = std::io::copy(&mut file.take(size.saturating_add(1)), &mut digest)
            .map_err(|e| e.to_string())?;
        if read != size {
            return Err("Sidecar contents changed while being checked".into());
        }
        files.push(format!("{:x}  {name}\n", digest.finalize()));
    }
    Ok(())
}

fn portable_tree(root: &Path) -> Result<String, String> {
    let mut files = Vec::new();
    inventory(root, root, &mut files, &mut TreeBudget::default())?;
    files.sort();
    Ok(format!("{:x}", Sha256::digest(files.concat().as_bytes())))
}

fn enabled(app: &tauri::AppHandle) -> bool {
    let s = app.state::<crate::settings::Settings>();
    !s.community_plugins_restricted()
        && s.get("plugins.installed")
            .and_then(|v| v.as_array().cloned())
            .is_some_and(|a| {
                a.iter().any(|v| {
                    v["manifest"]["id"] == ID
                        && v["enabled"] == true
                        && v["customSettings"]["allowSidecar"] == true
                })
            })
}

fn callback(req: &mut tiny_http::Request, token: &str) -> Option<(Value, Option<Option<usize>>)> {
    if req.method() != &Method::Post
        || req.body_length()? > 9216
        || req.headers().iter().any(|h| h.field.equiv("Origin"))
        || !req
            .headers()
            .iter()
            .any(|h| h.field.equiv("X-Island-Token") && h.value.as_str() == token)
    {
        return None;
    }
    let v: Value = serde_json::from_reader(req.as_reader().take(9216)).ok()?;
    match req.url() {
        // Ack the intent; only the native settled state changes frontend placement.
        "/pet/docked" => Some((json!({"magnet":false}), None)),
        "/pet/magnet" => Some((json!({"magnet":v["active"].as_bool()?}), None)),
        "/pet/state"
            if matches!(
                v["state"].as_str()?,
                "idle" | "drinking" | "waiting_approval" | "low_battery" | "sleepy"
            ) =>
        {
            let figure = v["figure"]
                .as_str()?
                .chars()
                .filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '_' || *c == '-')
                .take(64)
                .collect::<String>();
            let portrait = v["portrait"].as_str().filter(|p| {
                p.len() < 8600
                    && p.starts_with("data:image/png;base64,iVBORw0KGgo")
                    && p[22..]
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b))
            });
            let docked = v["docked"].as_bool()?;
            let window = docked
                .then(|| usize::try_from(v["paintWindow"].as_u64()?).ok())
                .flatten()
                .filter(|value| *value != 0);
            Some((
                json!({"state":v["state"],"ai":v["ai"].as_bool()?,"docked":docked,"figure":figure,"portrait":portrait,"nativeDock":v["nativeDock"] == true,"hidden":v["hidden"] == true,"experienceV1":v["experienceV1"] == true}),
                Some(window),
            ))
        }
        _ => None,
    }
}

const LEGACY_COO_TREE_SHA256: &str =
    "de4e08338d87baeeafde058a737346d6ed8a8858bd232572fa04f271d58bcde7";

fn approved_portable_tree(actual: &str, expected: &str) -> bool {
    actual == expected || actual == provision::PET_TREE || actual == LEGACY_COO_TREE_SHA256 || actual == provision::PACKAGE_TREE
}

#[cfg(test)]
#[test]
fn accepts_only_two_verified_portable_trees() {
    let next = "7".repeat(64);
    assert!(approved_portable_tree(&next, &next));
    assert!(approved_portable_tree(LEGACY_COO_TREE_SHA256, &next));
    assert!(!approved_portable_tree(&"8".repeat(64), &next));
}

fn stop_for_provision(app: &tauri::AppHandle) -> Result<(), &'static str> {
    let runtime = app.state::<Runtime>();
    let mut slot = runtime.0.lock().map_err(|_| "busy")?;
    *slot = None;
    Ok(())
}

fn run(app: &tauri::AppHandle) -> Result<Worker, String> {
    let _install = provision::guard()?;
    let expected = option_env!("ISLAND_COOPANION_TREE_SHA256").ok_or("尚未绑定已验证的便携包")?;
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("coopanion");
    if local::standalone_is_open(&base) {
        return Err("standalone-running".into());
    }
    let root = base.join("portable");
    if !root.join("Coopanion.exe").is_file() {
        return Err("Desktop pet files are missing. Install Coopanion from its plugin settings.".into());
    }
    if root.is_symlink() {
        return Err("Invalid portable root".into());
    }
    let actual = portable_tree(&root)?;
    if !approved_portable_tree(&actual, expected) {
        if provision::needs_update(&actual) { return Err("pet-update-available".into()); }
        return Err("便携包完整性校验失败".into());
    }
    // A bridge from a previous Island process has no way to accept this
    // session's new token. Never start a second process against its profile.
    if local::managed_process_is_open(&root) {
        return Err("managed-rebind-unavailable".into());
    }
    let server = Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let callback_port = server
        .server_addr()
        .to_ip()
        .ok_or("Invalid callback")?
        .port();
    let port = TcpListener::bind("127.0.0.1:0")
        .and_then(|s| s.local_addr())
        .map_err(|e| e.to_string())?
        .port();
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    let token = format!("{:x}", Sha256::digest(bytes));
    if !enabled(app) {
        return Err("插件未授权".into());
    }
    let mut command = Command::new(root.join("Coopanion.exe"));
    // Clear inherited values: only our own verified opt-in may choose an optional local skin.
    command.env_remove("COOPANION_ISLAND_LOCAL_WHALE");
    if let Some(figure) = local::linked_figure(&base) {
        command.env("COOPANION_ISLAND_LOCAL_WHALE", figure);
    }
    let mut process = Process(
        command
            .current_dir(&root)
            .env("COOPANION_PACK_ROOTS", root.join("figures"))
            .env("ISLAND_BRIDGE_TOKEN", &token)
            .env("ISLAND_BRIDGE_PORT", callback_port.to_string())
            .env("COOPANION_ISLAND_PORT", port.to_string())
            .env("CORTICO_COMPANION_DATA", base.join("profile"))
            .spawn()
            .map_err(|e| e.to_string())?,
    );
    let child_id = process.0.id();
    let (tx, rx) = mpsc::sync_channel::<BridgeAction>(12);
    let handle = app.clone();
    let thread = std::thread::spawn(move || {
        let client: ureq::Agent = ureq::Agent::config_builder()
            .proxy(None)
            .max_redirects(0)
            .timeout_global(Some(Duration::from_millis(800)))
            .build()
            .into();
        let mut ready = false;
        let mut auth_check = std::time::Instant::now();
        let startup = std::time::Instant::now();
        while matches!(process.0.try_wait(), Ok(None)) {
            if auth_check.elapsed() >= Duration::from_secs(1) {
                if !enabled(&handle) {
                    break;
                }
                auth_check = std::time::Instant::now();
            }
            if !ready && startup.elapsed() > Duration::from_secs(60) {
                let _ = handle.emit("coopanion://error", "桌宠连接超时");
                break;
            }
            if let Ok(Some(mut req)) = server.recv_timeout(Duration::from_millis(25)) {
                if let Some((data, surface)) = callback(&mut req, &token) {
                    ready = true;
                    if let Some(surface) = surface
                        && let Ok(mut stored) = handle.state::<Runtime>().1.lock()
                    {
                        *stored = surface.and_then(|window| linked_paint_window(window, child_id));
                    }
                    if data["nativeDock"].is_boolean()
                        && let Ok(mut state) = handle.state::<Runtime>().2.lock() {
                        *state = Some(data.clone());
                    }
                    let _ = handle.emit("coopanion://state", data);
                    let _ = req.respond(Response::empty(204));
                } else {
                    let _ = req.respond(Response::empty(403));
                }
            }
            match rx.try_recv() {
                Ok(BridgeAction { action, data, reply }) if ready => {
                    let result = client
                        .post(format!("http://127.0.0.1:{port}/island/{action}"))
                        .header("X-Island-Token", &token)
                        .header("Content-Type", "application/json")
                        .send(data.to_string().as_bytes());
                    let tolerate_rejection = reply.is_some() || action == "event";
                    if let Some(reply) = reply {
                        let confirmation = result
                            .as_ref()
                            .map_err(|e| match e {
                                ureq::Error::StatusCode(503) => "pet-ui-starting".to_string(),
                                _ => "pet-ui-unavailable".to_string(),
                            })
                            .and_then(|response| {
                                if response.status().as_u16() == 204 { Ok(()) } else { Err("pet-ui-unavailable".into()) }
                            });
                        let _ = reply.send(confirmation);
                    }
                    if result.is_err() && !tolerate_rejection {
                        let _ = handle.emit("coopanion://error", "桌宠连接中断");
                        break;
                    }
                }
                Ok(BridgeAction { reply: Some(reply), .. }) => {
                    let _ = reply.send(Err("pet-ui-starting".into()));
                }
                Err(mpsc::TryRecvError::Disconnected) => break,
                _ => {}
            }
        }
        if let Ok(mut stored) = handle.state::<Runtime>().1.lock() {
            *stored = None;
        }
        drop(process);
        if let Ok(mut state) = handle.state::<Runtime>().2.lock() { *state = None; }
        let _ = handle.emit("coopanion://state", json!({"offline":true}));
    });
    Ok(Worker {
        sender: Some(tx),
        thread: Some(thread),
    })
}

pub async fn coopanion_control(
    app: tauri::AppHandle,
    action: String,
    data: Value,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let runtime = app.state::<Runtime>();
        let mut slot = runtime
            .0
            .lock()
            .map_err(|_| "Bridge unavailable".to_string())?;
        if action == "stop" {
            *slot = None;
            return Ok(Value::Null);
        }
        if !enabled(&app) {
            return Err("请在插件设置中允许启动桌宠".to_string());
        }
        if action == "state" {
            let state = runtime.2.lock().map_err(|_| "Bridge busy")?;
            return Ok(state.clone().unwrap_or(Value::Null));
        }
        if action == "start" {
            if runtime.3.load(Ordering::Relaxed) {
                return Err("pet-update-in-progress".into());
            }
            if slot.as_ref().is_none_or(|w| {
                w.thread
                    .as_ref()
                    .is_none_or(std::thread::JoinHandle::is_finished)
            }) {
                *slot = Some(run(&app)?);
            }
            return Ok(Value::Null);
        }
        if !matches!(action.as_str(), "release" | "bounds" | "dock" | "event" | "preview" | "visibility" | "dress" | "settings")
            || data.to_string().len() > 4096
            || !valid_reaction(&action, &data)
        {
            return Err("Invalid event".to_string());
        }
        // UI controls and visibility wait for native acceptance. Reactions are best effort.
        let (reply, confirmation) = if matches!(action.as_str(), "dress" | "settings" | "preview" | "visibility" | "dock" | "release") {
            let (tx, rx) = mpsc::sync_channel(1);
            (Some(tx), Some(rx))
        } else {
            (None, None)
        };
        slot.as_ref()
            .and_then(|w| w.sender.as_ref())
            .ok_or("Not started")?
            .try_send(BridgeAction { action, data, reply })
            .map_err(|_| "Bridge busy".to_string())?;
        drop(slot);
        if let Some(confirmation) = confirmation {
            confirmation.recv_timeout(Duration::from_secs(2))
                .map_err(|_| "pet-ui-unavailable".to_string())??;
        }
        Ok(Value::Null)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("coopanion")
        .setup(|app, _| {
            app.manage(Runtime::default());
            Ok(())
        })
        .on_event(|app, event| {
            if matches!(event, tauri::RunEvent::Exit)
                && let Ok(mut slot) = app.state::<Runtime>().0.lock()
            {
                *slot = None;
            }
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allowlist_excludes_commands() {
        assert!(valid_reaction("event", &json!({"event":"hydration.due","source":"dynamic-island","motion":"low"})));
        assert!(!valid_reaction("event", &json!({"event":"computer.click","source":"dynamic-island","motion":"low"})));
        assert!(!valid_reaction("event", &json!({"event":"hydration.due","source":"dynamic-island","motion":"low","text":"private"})));
        assert!(valid_reaction("preview", &json!({"word":"wolf-focus","source":"dynamic-island","motion":"low"})));
        assert!(!valid_reaction("preview", &json!({"word":"arbitrary","source":"dynamic-island","motion":"low"})));
        assert!(valid_reaction("visibility", &json!({"mode":"mask"})));
        assert!(!valid_reaction("visibility", &json!({"mode":"show","extra":true})));
    }
    #[test]
    fn inventory_covers_relative_name_and_content() {
        let root = std::env::temp_dir().join(format!("island-test-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let file = root.join("test");
        std::fs::write(&file, b"one").unwrap();
        let mut before = vec![];
        inventory(&root, &root, &mut before, &mut TreeBudget::default()).unwrap();
        assert!(before[0].ends_with("  test\n"));
        std::fs::write(&file, b"two").unwrap();
        let mut after = vec![];
        inventory(&root, &root, &mut after, &mut TreeBudget::default()).unwrap();
        assert_ne!(before, after);
        std::fs::remove_file(file).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
