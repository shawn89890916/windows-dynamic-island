mod storage;
mod wire;

use std::{
    collections::BTreeMap,
    net::{Ipv4Addr, SocketAddr, SocketAddrV4},
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tokio::{
    net::{TcpListener, TcpStream, UdpSocket},
    sync::{Semaphore, oneshot, watch},
    time::{interval, timeout},
};
use wire::{FileInfo, MAX_FILES, PORT, Result};

mod transfer;

const PLUGIN: &str = "com.island.island-drop";
const EVENT: &str = "island-drop://state";
const IDENTITY: &str = "IslandForWindows/IslandDropIdentityV1";
const HISTORY: &str = "islandDrop.history";
const TRUSTED: &str = "islandDrop.trusted";
const DOWNLOAD_FOLDER: &str = "islandDrop.downloadFolder";
const LEASE: Duration = Duration::from_secs(16);

#[derive(Clone)]
struct Config {
    name: String,
    discoverable: bool,
    receive: bool,
    trusted_only: bool,
    completion_sound: bool,
    folder: PathBuf,
}

fn device_name(value: &str) -> String {
    value
        .chars()
        .filter(|c| {
            !c.is_control() && !matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
        .take(48)
        .collect::<String>()
        .trim()
        .to_string()
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct TrustedDevice {
    id: String,
    name: String,
    #[serde(rename = "key")]
    public_key: Vec<u8>,
}

#[derive(Serialize)]
struct History {
    name: String,
    count: usize,
    device: String,
    direction: &'static str,
    state: String,
    time: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
struct Beacon {
    protocol: String,
    id: String,
    name: String,
    receive: bool,
    time: u64,
}

#[derive(Clone, Serialize, PartialEq, Eq)]
struct Device {
    id: String,
    name: String,
    receive: bool,
    #[serde(skip)]
    address: Ipv4Addr,
}

#[derive(Clone)]
struct Seen {
    device: Device,
    at: Instant,
}

#[derive(Clone)]
struct Staged {
    id: u64,
    info: FileInfo,
    path: PathBuf,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Phase {
    Connecting,
    Waiting,
    Verifying,
    Request,
    Sending,
    Receiving,
    Declined,
    Canceled,
    Failed,
    Complete,
}

impl Phase {
    fn finished(self) -> bool {
        matches!(
            self,
            Self::Declined | Self::Canceled | Self::Failed | Self::Complete
        )
    }
    fn label(self) -> &'static str {
        match self {
            Self::Declined => "declined",
            Self::Canceled => "canceled",
            Self::Failed => "failed",
            Self::Complete => "complete",
            _ => "active",
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Transfer {
    id: u64,
    incoming: bool,
    device: String,
    peer: String,
    files: Vec<FileInfo>,
    total: u64,
    bytes: u64,
    speed: u64,
    code: Option<String>,
    confirmed: bool,
    phase: Phase,
    error: Option<String>,
    saved: Vec<String>,
}

#[derive(Default)]
struct Data {
    devices: BTreeMap<String, Seen>,
    staged: Vec<Staged>,
    transfer: Option<Transfer>,
    confirmation: Option<oneshot::Sender<bool>>,
    cancel: Option<oneshot::Sender<()>>,
    verified_key: Vec<u8>,
    downloads: Vec<PathBuf>,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    id: String,
    devices: Vec<Device>,
    staged: Vec<StagedView>,
    transfer: Option<Transfer>,
    error: Option<String>,
    download_folder: PathBuf,
    trusted: Vec<TrustedDevice>,
    history: Vec<serde_json::Value>,
}

#[derive(Serialize)]
struct StagedView {
    id: u64,
    #[serde(flatten)]
    info: FileInfo,
}

struct Service {
    app: AppHandle,
    secret: Vec<u8>,
    id: String,
    config: Mutex<Config>,
    data: Mutex<Data>,
    stop: watch::Sender<bool>,
    gate: Arc<Semaphore>,
    next: AtomicU64,
    picker: AtomicBool,
}

#[derive(Default)]
pub struct DropHost {
    service: Mutex<Option<Arc<Service>>>,
    dropped: Mutex<Option<(Instant, Vec<PathBuf>)>>,
    start_error: Mutex<Option<String>>,
}

impl Service {
    fn snapshot(&self) -> Snapshot {
        let data = self.data.lock().unwrap();
        let mut devices: Vec<_> = data
            .devices
            .values()
            .map(|seen| seen.device.clone())
            .collect();
        devices.sort_by(|a, b| {
            a.name
                .to_lowercase()
                .cmp(&b.name.to_lowercase())
                .then(a.id.cmp(&b.id))
        });
        let settings = self.app.state::<crate::settings::Settings>();
        Snapshot {
            id: self.id.clone(),
            devices,
            staged: data
                .staged
                .iter()
                .map(|row| StagedView {
                    id: row.id,
                    info: row.info.clone(),
                })
                .collect(),
            transfer: data.transfer.clone(),
            error: data.error.clone(),
            download_folder: self.config.lock().unwrap().folder.clone(),
            trusted: trusted(&self.app),
            history: settings
                .get(HISTORY)
                .and_then(|rows| rows.as_array().cloned())
                .unwrap_or_default(),
        }
    }

    fn publish(&self) {
        if !*self.stop.borrow() {
            let snapshot = self.snapshot();
            let _ = self
                .app
                .emit_to(crate::window::ISLAND_LABEL, EVENT, &snapshot);
            let _ = self
                .app
                .emit_to(crate::settings::SETTINGS_LABEL, EVENT, &snapshot);
        }
    }

    fn update(&self, edit: impl FnOnce(&mut Data)) {
        edit(&mut self.data.lock().unwrap());
        self.publish();
    }

    fn set_error(&self, message: &str) {
        self.update(|data| data.error = Some(message.into()));
    }

    fn sequence(&self) -> u64 {
        self.next.fetch_add(1, Ordering::Relaxed)
    }

    fn finish(&self, id: u64, result: Result<Phase>) {
        let history = {
            let mut data = self.data.lock().unwrap();
            let Some(transfer) = data.transfer.as_mut().filter(|transfer| transfer.id == id) else {
                return;
            };
            match result {
                Ok(phase) => transfer.phase = phase,
                Err(error) => {
                    transfer.phase = Phase::Failed;
                    transfer.error = Some(error);
                }
            }
            transfer.code = None;
            transfer.speed = 0;
            let history = History {
                name: transfer
                    .files
                    .first()
                    .map(|entry| entry.name.clone())
                    .unwrap_or_default(),
                count: transfer.files.len(),
                device: transfer.device.clone(),
                direction: if transfer.incoming { "receive" } else { "send" },
                state: transfer.phase.label().into(),
                time: SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64,
            };
            data.confirmation = None;
            data.cancel = None;
            history
        };
        if !*self.stop.borrow() {
            let settings = self.app.state::<crate::settings::Settings>();
            let mut rows = settings
                .get(HISTORY)
                .and_then(|value| value.as_array().cloned())
                .unwrap_or_default();
            if let Ok(value) = serde_json::to_value(&history) {
                rows.insert(0, value);
            }
            rows.truncate(50);
            crate::settings::set(&self.app, HISTORY, rows.into());
            if history.state == "complete" && self.config.lock().unwrap().completion_sound {
                crate::sound::system("Notification.Default");
            }
            self.publish();
        }
    }
}

fn config(app: &AppHandle) -> Option<Config> {
    let settings = app.state::<crate::settings::Settings>();
    if settings.community_plugins_restricted() {
        return None;
    }
    let installed = settings.get("plugins.installed")?;
    let plugin = installed.as_array()?.iter().find(|value| {
        value["manifest"]["id"] == PLUGIN
            && value["enabled"] == true
            && value["packageSha256"]
                .as_str()
                .is_some_and(|hash| hash.len() == 64)
    })?;
    let options = &plugin["customSettings"];
    let name = device_name(options["deviceName"].as_str().unwrap_or_default());
    let folder = settings
        .get(DOWNLOAD_FOLDER)
        .and_then(|value| value.as_str().map(PathBuf::from))
        .or_else(|| app.path().download_dir().ok())
        .unwrap_or_default();
    let visibility = options["visibility"].as_str();
    Some(Config {
        name: if name.is_empty() {
            "Windows PC".into()
        } else {
            name
        },
        discoverable: visibility == Some("everyone"),
        receive: options["receiveFiles"] == true,
        trusted_only: visibility == Some("trusted"),
        completion_sound: options["completionSound"] == true,
        folder,
    })
}

fn trusted(app: &AppHandle) -> Vec<TrustedDevice> {
    app.state::<crate::settings::Settings>()
        .get(TRUSTED)
        .and_then(|value| serde_json::from_value(value).ok())
        .unwrap_or_default()
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn new_service(app: &AppHandle, config: Config) -> Result<Arc<Service>> {
    let keypair = if let Some(pair) = crate::providers::credentials::read(IDENTITY) {
        let decoded = STANDARD
            .decode(pair)
            .map_err(|_| "Stored Island Drop identity is invalid")?;
        if decoded.len() != 64 {
            return Err("Stored Island Drop identity is invalid".into());
        }
        (decoded[..32].to_vec(), decoded[32..].to_vec())
    } else {
        let pair = wire::builder()
            .generate_keypair()
            .map_err(|_| "Could not generate device identity")?;
        crate::providers::credentials::write(
            IDENTITY,
            &STANDARD.encode([pair.private.as_slice(), pair.public.as_slice()].concat()),
        )?;
        (pair.private, pair.public)
    };
    let (stop, _) = watch::channel(false);
    Ok(Arc::new(Service {
        app: app.clone(),
        secret: keypair.0,
        id: wire::identity(&keypair.1),
        config: Mutex::new(config),
        data: Mutex::new(Data::default()),
        stop,
        gate: Arc::new(Semaphore::new(1)),
        next: AtomicU64::new(1),
        picker: AtomicBool::new(false),
    }))
}

pub fn sync(app: &AppHandle) {
    let host = app.state::<DropHost>();
    let mut running = host.service.lock().unwrap();
    match (config(app), running.as_ref()) {
        (Some(config), Some(service)) => {
            let mut current = service.config.lock().unwrap();
            let disable_requests = (current.receive && !config.receive)
                || (current.discoverable && !config.discoverable);
            *current = config;
            drop(current);
            if disable_requests {
                let mut data = service.data.lock().unwrap();
                if let Some(decision) = data.confirmation.take() {
                    let _ = decision.send(false);
                }
            }
        }
        (Some(config), None) => match new_service(app, config) {
            Ok(service) => {
                *host.start_error.lock().unwrap() = None;
                *running = Some(service.clone());
                tauri::async_runtime::spawn(discovery(service));
            }
            Err(error) => *host.start_error.lock().unwrap() = Some(error),
        },
        (None, _) => {
            if let Some(service) = running.take() {
                service.stop.send_replace(true);
            }
            *host.dropped.lock().unwrap() = None;
            *host.start_error.lock().unwrap() = None;
        }
    }
}

async fn discovery(service: Arc<Service>) {
    let mut stop = service.stop.subscribe();
    loop {
        tokio::select! {
            biased;
            _ = stop.wait_for(|stop| *stop) => return,
            outcome = run_discovery(&service) => {
                if let Err(error) = outcome { service.set_error(&error); }
            }
        }
        tokio::select! {
            _ = stop.wait_for(|stop| *stop) => return,
            _ = tokio::time::sleep(Duration::from_secs(5)) => {},
        }
    }
}

async fn run_discovery(service: &Arc<Service>) -> Result<()> {
    let udp = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, PORT))
        .await
        .map_err(|_| "Could not open Island Drop discovery. Check that the port is available")?;
    udp.set_broadcast(true)
        .map_err(|_| "Could not enable local discovery")?;
    let tcp = TcpListener::bind((Ipv4Addr::UNSPECIFIED, PORT)).await
        .map_err(|_| "Could not listen for Island Drop transfers. Check Windows Firewall and port availability")?;
    if service.data.lock().unwrap().error.is_some() {
        service.update(|data| data.error = None);
    }
    let mut tick = interval(Duration::from_secs(4));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut links = storage::links();
    let mut peers = trusted(&service.app);
    let mut packet = [0; 1024];
    let mut last_request = None::<Instant>;
    loop {
        tokio::select! {
            _ = tick.tick() => {
                links = storage::links();
                peers = trusted(&service.app);
                let changed = {
                    let mut data = service.data.lock().unwrap();
                    let before = data.devices.len();
                    data.devices.retain(|_, seen| seen.at.elapsed() < LEASE && wire::on_link(seen.device.address, &links));
                    before != data.devices.len()
                };
                if changed { service.publish(); }
                let config = service.config.lock().unwrap().clone();
                if config.discoverable || config.trusted_only {
                    let beacon = Beacon { protocol: "island-drop/v1".into(), id: service.id.clone(), name: config.name, receive: config.receive, time: now() };
                    if let Ok(bytes) = serde_json::to_vec(&beacon) {
                        let mut beacons = Vec::new();
                        if config.discoverable {
                            beacons.push(bytes);
                        } else {
                            for peer in &peers {
                                if let Some(packet) = wire::private_beacon(&service.secret, &peer.public_key, &bytes, true) {
                                    beacons.push([b"ISDP1".as_slice(), &packet].concat());
                                }
                            }
                        }
                        for &(ip, mask) in &links {
                            let mask = u32::from(mask);
                            if mask == 0 || mask >= u32::MAX - 1 { continue; }
                            let broadcast = Ipv4Addr::from(u32::from(ip) | !mask);
                            for bytes in &beacons { let _ = udp.send_to(bytes, (broadcast, PORT)).await; }
                        }
                    }
                }
            }
            result = udp.recv_from(&mut packet) => {
                let Ok((length, SocketAddr::V4(address))) = result else { continue };
                if !wire::on_link(*address.ip(), &links) { continue; }
                let frame = &packet[..length];
                let private;
                let (bytes, expected) = if let Some(encrypted) = frame.strip_prefix(b"ISDP1") {
                    let Some((clear, peer)) = peers.iter().find_map(|peer| {
                        wire::private_beacon(&service.secret, &peer.public_key, encrypted, false).map(|clear| (clear, peer))
                    }) else { continue };
                    private = clear;
                    (private.as_slice(), Some(peer.id.as_str()))
                } else { (frame, None) };
                let Ok(beacon) = serde_json::from_slice::<Beacon>(bytes) else { continue };
                if beacon.protocol != "island-drop/v1" || beacon.id == service.id
                    || expected.is_some_and(|id| id != beacon.id) || now().abs_diff(beacon.time) > 15
                    || beacon.id.len() != 64 || !beacon.id.bytes().all(|b| b.is_ascii_hexdigit())
                    || beacon.name != device_name(&beacon.name) || beacon.name.is_empty()
                { continue; }
                let device = Device { id: beacon.id, name: beacon.name, receive: beacon.receive, address: *address.ip() };
                let mut data = service.data.lock().unwrap();
                if data.devices.len() >= 96 && !data.devices.contains_key(&device.id) { continue; }
                let changed = data.devices.get(&device.id).is_none_or(|previous| previous.device != device);
                data.devices.insert(device.id.clone(), Seen { device, at: Instant::now() });
                drop(data);
                if changed { service.publish(); }
            }
            result = tcp.accept() => {
                let Ok((stream, SocketAddr::V4(address))) = result else { continue };
                let config = service.config.lock().unwrap().clone();
                if !config.receive || (!config.discoverable && !config.trusted_only)
                    || !wire::on_link(*address.ip(), &links)
                    || last_request.is_some_and(|at| at.elapsed() < Duration::from_secs(2))
                { continue; }
                let Ok(permit) = service.gate.clone().try_acquire_owned() else { continue };
                last_request = Some(Instant::now());
                let service = service.clone();
                tauri::async_runtime::spawn(async move {
                    let _permit = permit;
                    let mut stop = service.stop.subscribe();
                    tokio::select! {
                        biased;
                        _ = stop.wait_for(|stop| *stop) => {},
                        _ = transfer::receive(&service, stream) => {},
                    }
                });
            }
        }
    }
}

fn authorized(window: &WebviewWindow) -> Result<Arc<Service>> {
    if !matches!(
        window.label(),
        crate::window::ISLAND_LABEL | crate::settings::SETTINGS_LABEL
    ) {
        return Err("Island Drop is only available in the island and settings".into());
    }
    let host = window.state::<DropHost>();
    host.service.lock().unwrap().clone().ok_or_else(|| {
        host.start_error
            .lock()
            .unwrap()
            .clone()
            .unwrap_or_else(|| "Install and enable Island Drop to use local transfers".into())
    })
}

pub fn remember_drop(app: &AppHandle, paths: &[String]) {
    let host = app.state::<DropHost>();
    if host.service.lock().unwrap().is_some() {
        *host.dropped.lock().unwrap() = Some((
            Instant::now(),
            paths
                .iter()
                .take(MAX_FILES + 1)
                .map(PathBuf::from)
                .collect(),
        ));
    }
}

async fn stage(service: &Arc<Service>, paths: Vec<PathBuf>) -> Result<()> {
    if paths.len() > MAX_FILES {
        return Err("Select at most 64 files at a time".into());
    }
    let mut staged = Vec::new();
    for path in paths {
        let metadata = tokio::fs::symlink_metadata(&path)
            .await
            .map_err(|_| "Could not read a selected file")?;
        if !metadata.is_file() || !storage::local_folder(&path) {
            return Err("Select regular files from a local drive".into());
        }
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or("Invalid file name")?;
        staged.push(Staged {
            id: service.sequence(),
            info: FileInfo {
                name: name.into(),
                size: metadata.len(),
            },
            path,
        });
    }
    let mut data = service.data.lock().unwrap();
    staged.retain(|row| !data.staged.iter().any(|old| old.path == row.path));
    if staged.is_empty() {
        return Ok(());
    }
    let files: Vec<_> = data
        .staged
        .iter()
        .chain(&staged)
        .map(|row| row.info.clone())
        .collect();
    wire::validate(&files)?;
    data.staged.extend(staged);
    drop(data);
    service.publish();
    Ok(())
}

#[tauri::command]
pub fn island_drop_state(window: WebviewWindow) -> Result<Snapshot> {
    Ok(authorized(&window)?.snapshot())
}

async fn choose(window: WebviewWindow, service: &Service, folder: bool) -> Result<Vec<PathBuf>> {
    if service.picker.swap(true, Ordering::AcqRel) {
        return Err("File selection is already open".into());
    }
    struct Release<'a>(&'a AtomicBool);
    impl Drop for Release<'_> {
        fn drop(&mut self) {
            self.0.store(false, Ordering::Release);
        }
    }
    let _guard = Release(&service.picker);
    crate::file_picker::pick_paths(window, folder).await
}

#[tauri::command]
pub async fn island_drop_pick(window: WebviewWindow) -> Result<()> {
    let service = authorized(&window)?;
    let paths = choose(window.clone(), &service, false).await?;
    if !Arc::ptr_eq(&service, &authorized(&window)?) {
        return Err("Island Drop was restarted".into());
    }
    stage(&service, paths).await
}

#[tauri::command]
pub async fn island_drop_download_folder(window: WebviewWindow) -> Result<()> {
    if window.label() != crate::settings::SETTINGS_LABEL {
        return Err("Use Island Drop settings to choose a folder".into());
    }
    let service = authorized(&window)?;
    let paths = choose(window.clone(), &service, true).await?;
    if !Arc::ptr_eq(&service, &authorized(&window)?) {
        return Err("Island Drop was restarted".into());
    }
    if let Some(folder) = paths.into_iter().next() {
        if !storage::local_folder(&folder) {
            return Err("Choose a folder on a local drive".into());
        }
        crate::settings::set(
            &service.app,
            DOWNLOAD_FOLDER,
            serde_json::to_value(&folder).map_err(|_| "Invalid download folder")?,
        );
        service.config.lock().unwrap().folder = folder;
        service.publish();
    }
    Ok(())
}

#[tauri::command]
pub async fn island_drop_action(
    window: WebviewWindow,
    action: String,
    id: Option<u64>,
    peer: Option<String>,
) -> Result<()> {
    let service = authorized(&window)?;
    match action.as_str() {
        "claimDrop" if window.label() == crate::window::ISLAND_LABEL => {
            let offer = window
                .state::<DropHost>()
                .dropped
                .lock()
                .unwrap()
                .take()
                .filter(|(at, _)| at.elapsed() < Duration::from_secs(5))
                .ok_or("Drop files directly onto the island")?;
            let result = stage(&service, offer.1).await;
            if let Err(error) = &result {
                service.set_error(error);
            }
            result
        }
        "remove" => {
            service.update(|data| data.staged.retain(|row| Some(row.id) != id));
            Ok(())
        }
        "clear" => {
            service.update(|data| data.staged.clear());
            Ok(())
        }
        "send" => transfer::send(&service, peer.as_deref().ok_or("Choose a nearby device")?),
        "accept" | "decline" | "verify" | "cancel" | "dismiss" => {
            {
                let mut data = service.data.lock().unwrap();
                let row = data
                    .transfer
                    .as_ref()
                    .filter(|row| Some(row.id) == id)
                    .ok_or("The transfer is no longer current")?;
                match (action.as_str(), row.phase) {
                    ("accept" | "decline", Phase::Request)
                    | ("decline", Phase::Verifying)
                    | ("verify", Phase::Waiting) => {
                        if let Some(answer) = data.confirmation.take() {
                            let confirmed = action != "decline";
                            if let Some(row) = &mut data.transfer {
                                row.confirmed = confirmed;
                            }
                            let _ = answer.send(confirmed);
                        }
                    }
                    ("cancel", _) => {
                        if let Some(cancel) = data.cancel.take() {
                            let _ = cancel.send(());
                        }
                    }
                    ("dismiss", phase) if phase.finished() => {
                        data.transfer = None;
                        data.downloads.clear();
                    }
                    _ => return Err("The selected action is unavailable".into()),
                }
            }
            service.publish();
            Ok(())
        }
        "openFile" | "openFolder" => {
            let path = {
                let data = service.data.lock().unwrap();
                if data.transfer.as_ref().is_none_or(|row| {
                    Some(row.id) != id || row.phase != Phase::Complete || !row.incoming
                }) {
                    return Err("The download is no longer current".into());
                }
                let path = data
                    .downloads
                    .first()
                    .ok_or("The downloaded file is unavailable")?;
                if action == "openFolder" {
                    path.parent()
                        .ok_or("The download folder is unavailable")?
                        .to_path_buf()
                } else {
                    path.clone()
                }
            };
            std::process::Command::new("explorer.exe")
                .arg(path)
                .spawn()
                .map_err(|_| "Could not open the downloaded item")?;
            Ok(())
        }
        "clearHistory" if window.label() == crate::settings::SETTINGS_LABEL => {
            crate::settings::set(&service.app, HISTORY, serde_json::Value::Array(Vec::new()));
            service.publish();
            Ok(())
        }
        "forget" if window.label() == crate::settings::SETTINGS_LABEL => {
            let mut list = trusted(&service.app);
            list.retain(|device| Some(device.id.as_str()) != peer.as_deref());
            crate::settings::set(
                &service.app,
                TRUSTED,
                serde_json::to_value(list).map_err(|_| "Could not update trusted devices")?,
            );
            service.publish();
            Ok(())
        }
        "trust" if window.label() == crate::window::ISLAND_LABEL => {
            let device = {
                let data = service.data.lock().unwrap();
                let row = data
                    .transfer
                    .as_ref()
                    .filter(|row| Some(row.id) == id && row.phase == Phase::Complete)
                    .ok_or("Complete a verified transfer before pairing")?;
                if wire::identity(&data.verified_key) != row.peer {
                    return Err("Could not verify the peer's identity".into());
                }
                TrustedDevice {
                    id: row.peer.clone(),
                    name: row.device.clone(),
                    public_key: data.verified_key.clone(),
                }
            };
            let mut list = trusted(&service.app);
            list.retain(|row| row.id != device.id);
            if list.len() >= 16 {
                return Err("Remove a trusted device before adding another one".into());
            }
            list.push(device);
            crate::settings::set(
                &service.app,
                TRUSTED,
                serde_json::to_value(list).map_err(|_| "Could not save trusted devices")?,
            );
            service.publish();
            Ok(())
        }
        _ => Err("Unsupported Island Drop action".into()),
    }
}
