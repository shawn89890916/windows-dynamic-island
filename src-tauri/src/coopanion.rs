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
        mpsc::{self, SyncSender},
    },
    time::Duration,
};
use tauri::{Emitter, Manager};
use tiny_http::{Method, Response, Server};

const ID: &str = "com.island.coopanion";
const EVENTS: &[&str] = &[
    "hydration.due",
    "hydration.completed",
    "timer.started",
    "timer.completed",
    "ai.waiting_approval",
    "ai.completed",
    "power.low_battery",
    "pet.sleep",
];
type Tx = SyncSender<(String, Value)>;
#[derive(Default)]
struct Runtime(Mutex<Option<Worker>>);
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

fn callback(req: &mut tiny_http::Request, token: &str) -> Option<Value> {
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
        "/pet/docked" => Some(json!({"docked":true,"magnet":false})),
        "/pet/magnet" => Some(json!({"magnet":v["active"].as_bool()?})),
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
            Some(
                json!({"state":v["state"],"ai":v["ai"].as_bool()?,"docked":v["docked"].as_bool()?,"figure":figure,"portrait":portrait,"nativeDock":v["nativeDock"] == true}),
            )
        }
        _ => None,
    }
}

const LEGACY_COO_TREE_SHA256: &str =
    "de4e08338d87baeeafde058a737346d6ed8a8858bd232572fa04f271d58bcde7";

fn approved_portable_tree(actual: &str, expected: &str) -> bool {
    actual == expected || actual == LEGACY_COO_TREE_SHA256 || actual == provision::PACKAGE_TREE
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
        return Err("便携包完整性校验失败".into());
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
    let (tx, rx) = mpsc::sync_channel::<(String, Value)>(12);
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
                if let Some(data) = callback(&mut req, &token) {
                    ready = true;
                    let _ = handle.emit("coopanion://state", data);
                    let _ = req.respond(Response::empty(204));
                } else {
                    let _ = req.respond(Response::empty(403));
                }
            }
            match rx.try_recv() {
                Ok((action, data)) if ready => {
                    if client
                        .post(format!("http://127.0.0.1:{port}/island/{action}"))
                        .header("X-Island-Token", &token)
                        .header("Content-Type", "application/json")
                        .send(data.to_string().as_bytes())
                        .is_err()
                    {
                        let _ = handle.emit("coopanion://error", "桌宠连接中断");
                        break;
                    }
                }
                Err(mpsc::TryRecvError::Disconnected) => break,
                _ => {}
            }
        }
        drop(process);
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
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let runtime = app.state::<Runtime>();
        let mut slot = runtime
            .0
            .lock()
            .map_err(|_| "Bridge unavailable".to_string())?;
        if action == "stop" {
            *slot = None;
            return Ok(());
        }
        if !enabled(&app) {
            return Err("请在插件设置中允许启动桌宠".to_string());
        }
        if action == "start" {
            if slot.as_ref().is_none_or(|w| {
                w.thread
                    .as_ref()
                    .is_none_or(std::thread::JoinHandle::is_finished)
            }) {
                *slot = Some(run(&app)?);
            }
            return Ok(());
        }
        if !matches!(action.as_str(), "release" | "bounds" | "dock" | "event" | "dress")
            || data.to_string().len() > 4096
            || (action == "event" && !EVENTS.contains(&data["event"].as_str().unwrap_or("")))
        {
            return Err("Invalid event".to_string());
        }
        slot.as_ref()
            .and_then(|w| w.sender.as_ref())
            .ok_or("Not started")?
            .try_send((action, data))
            .map_err(|_| "Bridge busy".to_string())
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
        assert!(EVENTS.contains(&"hydration.due"));
        assert!(!EVENTS.contains(&"computer.click"));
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
