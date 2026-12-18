//! Optional build only. No URL, executable, token, arguments or environment supplied by the WebView.
#[path = "coopanion/provision.rs"]
pub mod provision;
#[path = "coopanion/local.rs"]
mod local;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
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
    cooperative: bool,
    sender: Option<Tx>,
    thread: Option<std::thread::JoinHandle<()>>,
}
impl Worker {
    fn stop_cooperatively(&self) -> Result<(), &'static str> {
        let Some(thread) = &self.thread else { return Ok(()); };
        if thread.is_finished() { return Ok(()); }
        let (reply, confirmation) = mpsc::sync_channel(1);
        self.sender.as_ref().ok_or("pet-files-in-use")?
            .try_send(BridgeAction { action: "owner-quit".into(), data: Value::Null, reply: Some(reply) })
            .map_err(|_| "pet-files-in-use")?;
        confirmation.recv_timeout(Duration::from_secs(20))
            .ok().and_then(Result::ok).ok_or("pet-files-in-use")
    }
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
            let ink_aspect = v["inkAspect"].as_f64().filter(|v| (1.18..=2.65).contains(v));
            let docked = v["docked"].as_bool()?;
            let window = docked
                .then(|| usize::try_from(v["paintWindow"].as_u64()?).ok())
                .flatten()
                .filter(|value| *value != 0);
            Some((
                json!({"state":v["state"],"ai":v["ai"].as_bool()?,"docked":docked,"figure":figure,"portrait":portrait,"inkAspect":ink_aspect,"nativeDock":v["nativeDock"] == true,"hidden":v["hidden"] == true,"experienceV1":v["experienceV1"] == true,"visibilityMemoryV1":v["visibilityMemoryV1"] == true}),
                Some(window),
            ))
        }
        _ => None,
    }
}

const LEGACY_COO_TREE_SHA256: &str =
    "de4e08338d87baeeafde058a737346d6ed8a8858bd232572fa04f271d58bcde7";

fn approved_portable_tree(actual: &str, expected: &str) -> bool {
    actual == expected || matches!(actual, provision::PET_TREE | provision::PET_TREE_0974 | provision::NATIVE_TREE_0974 | provision::NATIVE_TREE_0972 | provision::PET_TREE_0972 | provision::NATIVE_TREE_0971 | provision::PET_TREE_0971 | provision::NATIVE_TREE_0970 | provision::PET_TREE_0970 | provision::NATIVE_TREE_PRE_YYQ | provision::PET_TREE_PRE_YYQ | provision::NATIVE_TREE_PRE_BADGE | provision::PET_TREE_PRE_BADGE | provision::NATIVE_TREE_PRE_LXK | provision::PET_TREE_PRE_LXK) || actual == LEGACY_COO_TREE_SHA256 || actual == provision::PACKAGE_TREE
}

#[cfg(test)]
#[test]
fn accepts_only_two_verified_portable_trees() {
    let next = "7".repeat(64);
    assert!(approved_portable_tree(&next, &next));
    assert!(approved_portable_tree(LEGACY_COO_TREE_SHA256, &next));
    assert!(!approved_portable_tree(&"8".repeat(64), &next));
}

#[cfg(windows)]
fn managed_executable_open(portable: &Path) -> bool {
    let Ok(owned_exe) = std::fs::canonicalize(portable.join("Coopanion.exe")) else {
        return false;
    };
    crate::providers::process::find_exes("coopanion", 24)
        .iter()
        .any(|exe| std::fs::canonicalize(exe).is_ok_and(|running| running == owned_exe))
}

#[cfg(not(windows))]
fn managed_executable_open(_: &Path) -> bool {
    false
}

fn stop_for_provision(app: &tauri::AppHandle) -> Result<(), &'static str> {
    let runtime = app.state::<Runtime>();
    let mut slot = runtime.0.lock().map_err(|_| "busy")?;
    // A .70 worker may know that the user hid the pet, even though that
    // predecessor did not persist it across component updates.
    let hidden = runtime.2.lock().ok().and_then(|snapshot| {
        snapshot.as_ref().and_then(|state| state["hidden"].as_bool())
    });
    if let Some(hidden) = hidden {
        crate::settings::set(app, MANUAL_HIDDEN_KEY, json!(hidden));
    }
    if let Some(worker) = slot.as_ref() {
        worker.stop_cooperatively()?;
    }
    *slot = None;
    Ok(())
}

/// Scope updater shutdown to the worker held by this Island process.
/// Do not touch separately launched or standalone companion instances.
pub(crate) struct HostUpdateGuard {
    app: tauri::AppHandle,
    was_running: bool,
}

pub(crate) fn prepare_for_host_update(app: &tauri::AppHandle) -> Result<HostUpdateGuard, &'static str> {
    let runtime = app.state::<Runtime>();
    let mut worker = runtime.0.lock().map_err(|_| "Bridge unavailable")?;
    let was_running = worker.as_ref().is_some_and(|w| {
        w.thread.as_ref().is_some_and(|thread| !thread.is_finished())
    });
    runtime.3.store(true, Ordering::Release);
    // The worker persists every authenticated visibility change; preserve the
    // older snapshot too, before joining the worker and discarding session state.
    if let Some(hidden) = runtime.2.lock().ok().and_then(|state| {
        state.as_ref().and_then(|value| value["hidden"].as_bool())
    }) {
        crate::settings::set(app, MANUAL_HIDDEN_KEY, json!(hidden));
    }
    if let Some(active) = worker.as_ref()
        && let Err(error) = active.stop_cooperatively()
    {
        runtime.3.store(false, Ordering::Release);
        return Err(error);
    }
    *worker = None;
    Ok(HostUpdateGuard { app: app.clone(), was_running })
}

impl Drop for HostUpdateGuard {
    fn drop(&mut self) {
        // On Windows the updater exits the process on success. A normal drop
        // is rollback: unblock starts and restore only a previously live pet.
        self.app.state::<Runtime>().3.store(false, Ordering::Release);
        if self.was_running {
            resume_after_provision(&self.app);
        }
    }
}

const MANUAL_HIDDEN_KEY: &str = "coopanion.manualHidden";

/// Reuse the authenticated worker, including its current native state.
/// Healthy connections must never be stopped merely to retry a stale view.
fn hidden_preference(app: &tauri::AppHandle) -> bool {
    app.state::<crate::settings::Settings>()
        .get(MANUAL_HIDDEN_KEY).as_ref().and_then(Value::as_bool).unwrap_or(false)
}

fn sleeping_snapshot() -> Value {
    json!({"docked":false,"hidden":true,"nativeDock":true,"experienceV1":true,"dormant":true})
}

fn connect(app: &tauri::AppHandle, show_hidden: bool) -> Result<Value, String> {
    let runtime = app.state::<Runtime>();
    let mut slot = runtime.0.lock().map_err(|_| "Bridge unavailable")?;
    if runtime.3.load(Ordering::Acquire) {
        return Err("host-update-in-progress".into());
    }
    if !enabled(app) {
        return Err("请在插件设置中允许启动桌宠".into());
    }
    if slot.as_ref().is_some_and(|worker| {
        worker.thread.as_ref().is_some_and(|thread| !thread.is_finished())
    }) {
        let state = runtime.2.lock().map_err(|_| "Bridge busy")?;
        return Ok(state.clone().unwrap_or(Value::Null));
    }
    if !show_hidden && hidden_preference(app) {
        return Ok(sleeping_snapshot());
    }
    *slot = Some(run(app, show_hidden)?);
    Ok(Value::Null)
}

fn resume_after_provision(app: &tauri::AppHandle) {
    if enabled(app) {
        match connect(app, false) {
            Ok(snapshot) if !snapshot.is_null() => { let _ = app.emit("coopanion://state", snapshot); }
            Err(error) => { let _ = app.emit("coopanion://error", error); }
            Ok(_) => {}
        }
    }
}

fn run(app: &tauri::AppHandle, show_hidden: bool) -> Result<Worker, String> {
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
    // Exact older managed bytes can still be in use after the old host's
    // updater returns. This is distinct from a separately installed pet.
    if provision::pinned_legacy_0972(&actual) && managed_executable_open(&root) {
        return Err(provision::LEGACY_HELD.into());
    }
    // Do not start a pre-handoff portable during an authorized host-upgrade
    // migration; it cannot cooperate once its files are in use.
    if !provision::cooperative_tree(&actual)
        && provision::needs_update(&actual)
        && provision::automatic_allowed(app)
    {
        return Err("pet-update-available".into());
    }
    // A manually started verified portable without this worker's random
    // session cannot be attached safely. Never start a duplicate or kill it.
    if managed_executable_open(&root) {
        return Err("standalone-running".into());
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
    let hidden = hidden_preference(app);
    let mut command = Command::new(root.join("Coopanion.exe"));
    // Clear inherited values: only our own verified opt-in may choose an optional local skin.
    command.env_remove("COOPANION_ISLAND_LOCAL_WHALE");
    command.env_remove("ISLAND_OWNER_QUIT_PATH");
    if let Some(figure) = local::linked_figure(&base) {
        command.env("COOPANION_ISLAND_LOCAL_WHALE", figure);
    }
    let cooperative = provision::cooperative_tree(&actual);
    let owner_quit = if cooperative {
        let lease = tempfile::Builder::new().prefix(".island-owner-").tempdir_in(&base)
            .map_err(|e| e.to_string())?;
        command.env("ISLAND_OWNER_QUIT_PATH", lease.path().join("quit.v1"));
        Some(lease)
    } else {
        None
    };
    let mut process = Process(
        command
            .current_dir(&root)
            .env("COOPANION_PACK_ROOTS", root.join("figures"))
            .env("ISLAND_BRIDGE_TOKEN", &token)
            .env("ISLAND_PET_MANUALLY_HIDDEN", if hidden && !show_hidden { "1" } else { "0" })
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
        let mut manual_hidden = hidden;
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
                    // A magnet event is not native readiness: the control
                    // server or pet window can still be starting.
                    ready |= data["nativeDock"].is_boolean();
                    if let Some(surface) = surface
                        && let Ok(mut stored) = handle.state::<Runtime>().1.lock()
                    {
                        *stored = surface.and_then(|window| linked_paint_window(window, child_id));
                    }
                    if data["nativeDock"].is_boolean()
                        && let Ok(mut state) = handle.state::<Runtime>().2.lock() {
                        *state = Some(data.clone());
                    }
                    // Older read-only predecessors do not restore this setting
                    // at launch, so their first snapshot must not overwrite it.
                    if data["visibilityMemoryV1"] == true
                        && let Some(next) = data["hidden"].as_bool()
                        && next != manual_hidden
                    {
                        manual_hidden = next;
                        crate::settings::set(&handle, MANUAL_HIDDEN_KEY, json!(next));
                    }
                    let _ = handle.emit("coopanion://state", data);
                    let _ = req.respond(Response::empty(204));
                } else {
                    let _ = req.respond(Response::empty(403));
                }
            }
            match rx.try_recv() {
                Ok(BridgeAction { action, reply: Some(reply), .. }) if action == "owner-quit" => {
                    let request = owner_quit.as_ref().map(|lease| lease.path().join("quit.v1"));
                    let written = request.as_ref().is_some_and(|path| {
                        let proof = format!("{:x}", Sha256::digest(format!("island-owner-quit/v1:{token}")));
                        std::fs::OpenOptions::new().write(true).create_new(true).open(path)
                            .and_then(|mut file| file.write_all(proof.as_bytes())).is_ok()
                    });
                    let deadline = std::time::Instant::now() + Duration::from_secs(15);
                    let mut exited = false;
                    while written && std::time::Instant::now() < deadline {
                        match process.0.try_wait() {
                            Ok(Some(status)) if status.success() => { exited = true; break; }
                            Ok(Some(_)) | Err(_) => break,
                            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
                        }
                    }
                    if exited {
                        // The renderer observes Core exit asynchronously. An
                        // installer must not replace the verified tree while
                        // it still has executable files open.
                        let deadline = std::time::Instant::now() + Duration::from_secs(3);
                        while managed_executable_open(&root) && std::time::Instant::now() < deadline {
                            std::thread::sleep(Duration::from_millis(75));
                        }
                        let _ = reply.send(if managed_executable_open(&root) {
                            Err("pet-files-in-use".into())
                        } else {
                            Ok(())
                        });
                        break;
                    }
                    let reason = if request.as_ref().is_some_and(|path| path.exists()) {
                        if let Some(path) = &request { let _ = std::fs::remove_file(path); }
                        "pet-files-in-use: owner request not acknowledged"
                    } else {
                        "pet-files-in-use: stop not confirmed"
                    };
                    let _ = reply.send(Err(reason.into()));
                }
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
        cooperative,
        sender: Some(tx),
        thread: Some(thread),
    })
}

pub(crate) async fn update_on_host_upgrade(app: tauri::AppHandle) -> Result<(), String> {
    provision::auto_update(app).await
}

pub async fn coopanion_control(
    app: tauri::AppHandle,
    action: String,
    data: Value,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if action == "start" {
            return connect(&app, false);
        }
        let runtime = app.state::<Runtime>();
        let mut slot = runtime
            .0
            .lock()
            .map_err(|_| "Bridge unavailable".to_string())?;
        if action == "stop" {
            if let Some(active) = slot.as_ref().filter(|worker| worker.cooperative) {
                active.stop_cooperatively()?;
            }
            *slot = None;
            return Ok(Value::Null);
        }
        if !enabled(&app) {
            return Err("请在插件设置中允许启动桌宠".to_string());
        }
        if action == "state" {
            let state = runtime.2.lock().map_err(|_| "Bridge busy")?;
            return Ok(state.clone().unwrap_or_else(|| if hidden_preference(&app) {
                sleeping_snapshot()
            } else {
                Value::Null
            }));
        }
        if action == "visibility" && data == json!({"mode":"show"})
            && slot.as_ref().is_none_or(|w| w.thread.as_ref().is_none_or(std::thread::JoinHandle::is_finished))
            && hidden_preference(&app)
        {
            drop(slot);
            return connect(&app, true);
        }
        if !matches!(action.as_str(), "release" | "bounds" | "dock" | "event" | "preview" | "visibility" | "dress" | "settings")
            || data.to_string().len() > 4096
            || !valid_reaction(&action, &data)
        {
            return Err("Invalid event".to_string());
        }
        // UI controls and geometry wait for native acceptance. The host
        // retries unacknowledged geometry without killing a healthy process.
        // Reactions are best effort.
        let (reply, confirmation) = if matches!(action.as_str(), "dress" | "settings" | "preview" | "visibility" | "dock" | "release" | "bounds") {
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
