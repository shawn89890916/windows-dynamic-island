use super::*;
use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncWriteExt},
};
use wire::{CHUNK, Control, Session};

const RESPONSE: Duration = Duration::from_secs(55);
const FRAME: Duration = Duration::from_secs(15);

fn begin(
    service: &Service,
    device: String,
    peer: String,
    incoming: bool,
    phase: Phase,
    files: Vec<FileInfo>,
) -> Result<(u64, oneshot::Receiver<()>)> {
    let total = if phase == Phase::Verifying {
        0
    } else {
        wire::validate(&files)?
    };
    let id = service.sequence();
    let (cancel, canceled) = oneshot::channel();
    service.update(|data| {
        data.cancel = Some(cancel);
        data.downloads.clear();
        data.verified_key.clear();
        data.transfer = Some(Transfer {
            id,
            incoming,
            device,
            peer,
            files,
            total,
            bytes: 0,
            speed: 0,
            code: None,
            confirmed: false,
            phase,
            error: None,
            saved: Vec::new(),
        });
    });
    Ok((id, canceled))
}

struct Progress {
    total: u64,
    last: u64,
    at: Instant,
}

impl Progress {
    fn new() -> Self {
        Self {
            total: 0,
            last: 0,
            at: Instant::now(),
        }
    }

    fn update(&mut self, service: &Service, bytes: usize) {
        self.total += bytes as u64;
        let elapsed = self.at.elapsed();
        if elapsed < Duration::from_millis(250) {
            return;
        }
        let speed = ((self.total - self.last) as f64 / elapsed.as_secs_f64()) as u64;
        self.last = self.total;
        self.at = Instant::now();
        service.update(|data| {
            if let Some(row) = &mut data.transfer {
                row.bytes = self.total;
                row.speed = speed;
            }
        });
    }
}

pub fn send(service: &Arc<Service>, peer: &str) -> Result<()> {
    let permit = service
        .gate
        .clone()
        .try_acquire_owned()
        .map_err(|_| "Another transfer is active")?;
    let (device, files) = {
        let data = service.data.lock().unwrap();
        let device = data
            .devices
            .get(peer)
            .filter(|device| device.device.receive && device.at.elapsed() < LEASE)
            .ok_or("This device is offline or no longer accepts files")?;
        (device.device.clone(), data.staged.clone())
    };
    if !wire::on_link(device.address, &storage::links()) {
        return Err("The device is no longer on a directly connected network".into());
    }
    let offer: Vec<_> = files.iter().map(|row| row.info.clone()).collect();
    let (id, canceled) = begin(
        service,
        device.name.clone(),
        device.id.clone(),
        false,
        Phase::Connecting,
        offer.clone(),
    )?;
    let service = service.clone();
    tauri::async_runtime::spawn(async move {
        let _permit = permit;
        let mut stop = service.stop.subscribe();
        let result = tokio::select! {
            biased;
            _ = stop.wait_for(|stop| *stop) => return,
            _ = canceled => Ok(Phase::Canceled),
            result = upload(&service, device, &files, offer) => result,
        };
        if matches!(result, Ok(Phase::Complete)) {
            service
                .data
                .lock()
                .unwrap()
                .staged
                .retain(|row| !files.iter().any(|sent| sent.id == row.id));
        }
        service.finish(id, result);
    });
    Ok(())
}

async fn upload(
    service: &Service,
    device: Device,
    files: &[Staged],
    offer: Vec<FileInfo>,
) -> Result<Phase> {
    let stream = timeout(Duration::from_secs(6), TcpStream::connect(SocketAddrV4::new(device.address, PORT))).await
        .map_err(|_| "Could not reach this device. Check Wi-Fi isolation and Windows Firewall")?
        .map_err(|_| "The device is unreachable or is not accepting a transfer. Check its status and Windows Firewall")?;
    let mut session = Session::connect(stream, &service.secret, true).await?;
    if session.remote != device.id {
        return Err("The device identity changed. Wait for it to reappear before retrying".into());
    }
    let name = service.config.lock().unwrap().name.clone();
    let (verify, decision) = oneshot::channel();
    service.update(|data| {
        data.confirmation = Some(verify);
        if let Some(row) = &mut data.transfer {
            row.code = Some(session.code.clone());
            row.phase = Phase::Waiting;
        }
    });
    service.data.lock().unwrap().verified_key = session.remote_key.clone();
    session.control(&Control::Hello { name }).await?;
    // Disclose selected filenames only after the local user verifies the code.
    let verified = tokio::select! {
        answer = timeout(RESPONSE, decision) => matches!(answer, Ok(Ok(true))),
        response = session.read_control(RESPONSE) => {
            return if matches!(response, Ok(Control::Decline)) { Ok(Phase::Declined) }
                else { Err("The device ended verification".into()) };
        }
    };
    if !verified {
        return Err("The connection code was not confirmed on the sending device".into());
    }
    session.control(&Control::Offer { files: offer }).await?;
    match session.read_control(RESPONSE).await? {
        Control::Accept => {}
        Control::Decline => return Ok(Phase::Declined),
        Control::Error { message } => return Err(device_name(&message)),
        _ => return Err("The peer sent an unexpected response".into()),
    }
    service.update(|data| {
        if let Some(row) = &mut data.transfer {
            row.phase = Phase::Sending;
        }
    });
    let mut progress = Progress::new();
    let mut buffer = vec![0; CHUNK];
    for row in files {
        let meta = tokio::fs::symlink_metadata(&row.path)
            .await
            .map_err(|_| "A selected file is no longer available")?;
        if !meta.is_file() || meta.len() != row.info.size {
            return Err("A selected file changed. Remove it and select it again".into());
        }
        let mut file = File::open(&row.path)
            .await
            .map_err(|_| "Could not open a selected file")?;
        if file
            .metadata()
            .await
            .map_err(|_| "Could not read the selected file")?
            .len()
            != row.info.size
        {
            return Err("A selected file changed. Remove it and select it again".into());
        }
        let mut remaining = row.info.size;
        while remaining > 0 {
            let size = remaining.min(CHUNK as u64) as usize;
            file.read_exact(&mut buffer[..size])
                .await
                .map_err(|_| "Could not read a selected file")?;
            session.send(&buffer[..size]).await?;
            remaining -= size as u64;
            progress.update(service, size);
        }
    }
    session.control(&Control::Done).await?;
    match session.read_control(RESPONSE).await? {
        Control::Saved => {
            service.update(|data| {
                if let Some(row) = &mut data.transfer {
                    row.bytes = row.total;
                }
            });
            Ok(Phase::Complete)
        }
        Control::Error { message } => Err(device_name(&message)),
        _ => Err("The receiving device did not confirm saving the files".into()),
    }
}

pub async fn receive(service: &Service, stream: TcpStream) {
    let Ok(mut session) = Session::connect(stream, &service.secret, false).await else {
        return;
    };
    let Ok(Control::Hello { name }) = session.read_control(FRAME).await else {
        return;
    };
    let config = service.config.lock().unwrap().clone();
    if !config.receive
        || (!config.discoverable
            && (!config.trusted_only
                || !trusted(&service.app)
                    .iter()
                    .any(|device| device.id == session.remote)))
    {
        let _ = session.control(&Control::Decline).await;
        return;
    }
    let name = device_name(&name);
    if name.is_empty() || session.remote == service.id {
        return;
    }
    let Ok((id, canceled)) = begin(
        service,
        name,
        session.remote.clone(),
        true,
        Phase::Verifying,
        Vec::new(),
    ) else {
        return;
    };
    let (answer, decision) = oneshot::channel();
    service.update(|data| {
        data.verified_key = session.remote_key.clone();
        data.confirmation = Some(answer);
        if let Some(row) = &mut data.transfer {
            row.code = Some(session.code.clone());
        }
    });
    let offer = tokio::select! {
        _ = decision => {
            let _ = session.control(&Control::Decline).await;
            service.finish(id, Ok(Phase::Declined));
            return;
        },
        offer = session.read_control(RESPONSE) => offer,
    };
    let Ok(Control::Offer { files }) = offer else {
        service.finish(id, Ok(Phase::Canceled));
        return;
    };
    let total = match wire::validate(&files) {
        Ok(total) => total,
        Err(error) => {
            let _ = session
                .control(&Control::Error {
                    message: error.clone(),
                })
                .await;
            service.finish(id, Err(error));
            return;
        }
    };
    let (answer, decision) = oneshot::channel();
    service.update(|data| {
        data.confirmation = Some(answer);
        if let Some(row) = &mut data.transfer {
            row.phase = Phase::Request;
            row.files.clone_from(&files);
            row.total = total;
        }
    });
    let result = tokio::select! {
        response = timeout(Duration::from_secs(45), decision) => {
            if matches!(response, Ok(Ok(true))) { None } else { Some(Phase::Declined) }
        }
        // No data is valid while the request is pending. Detect a disconnect
        // immediately, without waiting for the acceptance deadline.
        _ = session.read(RESPONSE) => Some(Phase::Canceled),
    };
    if let Some(phase) = result {
        if phase == Phase::Declined {
            let _ = session.control(&Control::Decline).await;
        }
        service.finish(id, Ok(phase));
        return;
    }
    let result = tokio::select! {
        biased;
        _ = canceled => Ok(Phase::Canceled),
        result = download(service, &mut session, &files, total) => result,
    };
    if let Err(message) = &result {
        let _ = session
            .control(&Control::Error {
                message: message.clone(),
            })
            .await;
    }
    service.finish(id, result);
}

async fn download(
    service: &Service,
    session: &mut Session,
    files: &[FileInfo],
    total: u64,
) -> Result<Phase> {
    let config = service.config.lock().unwrap().clone();
    if !config.receive
        || (!config.discoverable
            && (!config.trusted_only
                || !trusted(&service.app)
                    .iter()
                    .any(|device| device.id == session.remote)))
    {
        return Err("Receiving files is disabled for this device".into());
    }
    let folder = tokio::fs::canonicalize(config.folder)
        .await
        .map_err(|_| "Choose an available download folder in settings")?;
    if !storage::local_folder(&folder) {
        return Err("Choose a download folder on a local drive".into());
    }
    storage::has_space(&folder, total)?;
    let temporary = storage::Scratch::create(&folder)?;
    session.control(&Control::Accept).await?;
    service.update(|data| {
        if let Some(row) = &mut data.transfer {
            row.phase = Phase::Receiving;
        }
    });
    let mut progress = Progress::new();
    for (index, info) in files.iter().enumerate() {
        let mut file = File::create_new(temporary.file(index))
            .await
            .map_err(|_| "Could not create a temporary download")?;
        let mut remaining = info.size;
        while remaining > 0 {
            let bytes = session.read(FRAME).await?;
            if bytes.is_empty() || bytes.len() as u64 > remaining {
                return Err("The sender exceeded the confirmed file size".into());
            }
            file.write_all(&bytes)
                .await
                .map_err(|_| "Could not write the file. Check available disk space")?;
            remaining -= bytes.len() as u64;
            progress.update(service, bytes.len());
        }
        file.flush()
            .await
            .map_err(|_| "Could not finish saving the file")?;
    }
    if !matches!(session.read_control(FRAME).await?, Control::Done) {
        return Err("The sender failed to finish the transfer".into());
    }
    let mut saved = Vec::new();
    for (index, info) in files.iter().enumerate() {
        saved.push(storage::save_without_overwriting(
            &temporary.file(index),
            &folder,
            &info.name,
        )?);
    }
    service.update(|data| {
        if let Some(row) = &mut data.transfer {
            row.bytes = row.total;
            row.saved = saved
                .iter()
                .filter_map(|path| path.file_name()?.to_str().map(str::to_owned))
                .collect();
        }
        data.downloads = saved;
    });
    // Files are already committed locally even if the sender drops the acknowledgment.
    let _ = session.control(&Control::Saved).await;
    Ok(Phase::Complete)
}
