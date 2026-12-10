use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{net::Ipv4Addr, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    time::timeout,
};

pub const PORT: u16 = 43937;
pub const MAX_FILES: usize = 64;
pub const CHUNK: usize = 60 * 1024;
pub type Result<T> = std::result::Result<T, String>;
const PATTERN: &str = "Noise_XX_25519_ChaChaPoly_SHA256";
const PRIVATE_BEACON: &str = "Noise_K_25519_ChaChaPoly_SHA256";
const DEADLINE: Duration = Duration::from_secs(15);

pub fn builder() -> snow::Builder<'static> {
    snow::Builder::new(PATTERN.parse().expect("fixed Noise protocol parameters"))
}

pub fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8] = b"0123456789abcdef";
    bytes
        .iter()
        .flat_map(|&byte| {
            [
                DIGITS[(byte >> 4) as usize] as char,
                DIGITS[(byte & 15) as usize] as char,
            ]
        })
        .collect()
}

pub fn identity(public_key: &[u8]) -> String {
    hex(&Sha256::digest(public_key))
}

pub fn private_beacon(secret: &[u8], peer: &[u8], data: &[u8], send: bool) -> Option<Vec<u8>> {
    let builder = snow::Builder::new(PRIVATE_BEACON.parse().ok()?)
        .local_private_key(secret)
        .ok()?
        .remote_public_key(peer)
        .ok()?
        .prologue(b"Island Drop private discovery v1")
        .ok()?;
    let mut state = if send {
        builder.build_initiator()
    } else {
        builder.build_responder()
    }
    .ok()?;
    let mut output = vec![0; 1024];
    let size = if send {
        state.write_message(data, &mut output)
    } else {
        state.read_message(data, &mut output)
    }
    .ok()?;
    output.truncate(size);
    Some(output)
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct FileInfo {
    pub name: String,
    pub size: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Control {
    Hello { name: String },
    Offer { files: Vec<FileInfo> },
    Accept,
    Decline,
    Done,
    Saved,
    Error { message: String },
}

pub fn validate(files: &[FileInfo]) -> Result<u64> {
    if files.is_empty() || files.len() > MAX_FILES {
        return Err("Select between 1 and 64 files".into());
    }
    files.iter().try_fold(0u64, |total, file| {
        if !safe_name(&file.name) {
            return Err("A file name is unsafe on Windows".into());
        }
        total
            .checked_add(file.size)
            .ok_or_else(|| "Total file size is too large".into())
    })
}

fn safe_name(name: &str) -> bool {
    if name.is_empty()
        || name.encode_utf16().count() > 220
        || name.ends_with([' ', '.'])
        || name.chars().any(|c| {
            c.is_control()
                || matches!(c, '/' | '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*'
            | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
    {
        return false;
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    !matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) && !["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|rest| {
            matches!(
                rest,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    })
}

pub fn on_link(remote: Ipv4Addr, interfaces: &[(Ipv4Addr, Ipv4Addr)]) -> bool {
    if remote.is_loopback() || remote.is_unspecified() || remote.is_multicast() {
        return false;
    }
    let remote = u32::from(remote);
    interfaces.iter().any(|&(local, mask)| {
        let mask = u32::from(mask);
        let local = u32::from(local);
        mask != 0
            && mask != u32::MAX
            && remote != local
            && remote & mask == local & mask
            && (remote | mask) != u32::MAX
            && remote & !mask != 0
    })
}

async fn read_frame(stream: &mut TcpStream, limit: usize, deadline: Duration) -> Result<Vec<u8>> {
    timeout(deadline, async {
        let size = stream.read_u16().await? as usize;
        if size == 0 || size > limit {
            return Err(std::io::Error::from(std::io::ErrorKind::InvalidData));
        }
        let mut bytes = vec![0; size];
        stream.read_exact(&mut bytes).await?;
        Ok(bytes)
    })
    .await
    .map_err(|_| {
        "The device did not respond. Check Wi-Fi isolation and Windows Firewall".to_string()
    })?
    .map_err(|_| "The peer disconnected or sent an invalid frame".into())
}

async fn write_frame(stream: &mut TcpStream, bytes: &[u8]) -> Result<()> {
    timeout(DEADLINE, async {
        stream.write_u16(bytes.len() as u16).await?;
        stream.write_all(bytes).await
    })
    .await
    .map_err(|_| "The connection timed out".to_string())?
    .map_err(|_| "The connection was interrupted".into())
}

pub struct Session {
    stream: TcpStream,
    cipher: snow::TransportState,
    pub remote: String,
    pub remote_key: Vec<u8>,
    pub code: String,
}

impl Session {
    pub async fn connect(mut stream: TcpStream, secret: &[u8], initiator: bool) -> Result<Self> {
        let builder = builder()
            .local_private_key(secret)
            .map_err(|_| "Invalid device key")?;
        let mut cipher = if initiator {
            builder.build_initiator()
        } else {
            builder.build_responder()
        }
        .map_err(|_| "Could not initialize encryption")?;
        let mut buffer = [0; 256];
        let mut write = initiator;
        while !cipher.is_handshake_finished() {
            if write {
                let size = cipher
                    .write_message(&[], &mut buffer)
                    .map_err(|_| "Encryption handshake failed")?;
                write_frame(&mut stream, &buffer[..size]).await?;
            } else {
                let frame = read_frame(&mut stream, buffer.len(), DEADLINE).await?;
                cipher
                    .read_message(&frame, &mut buffer)
                    .map_err(|_| "Encryption handshake failed")?;
            }
            write = !write;
        }
        let remote_key = cipher
            .get_remote_static()
            .ok_or("Peer did not present a device key")?
            .to_vec();
        let remote = identity(&remote_key);
        let code = hex(&cipher.get_handshake_hash()[..4]);
        let cipher = cipher
            .into_transport_mode()
            .map_err(|_| "Could not establish encryption")?;
        Ok(Self {
            stream,
            cipher,
            remote,
            remote_key,
            code,
        })
    }

    pub async fn send(&mut self, bytes: &[u8]) -> Result<()> {
        if bytes.len() > CHUNK {
            return Err("Transfer record exceeds its limit".into());
        }
        let mut encrypted = vec![0; bytes.len() + 16];
        let size = self
            .cipher
            .write_message(bytes, &mut encrypted)
            .map_err(|_| "Encryption failed")?;
        write_frame(&mut self.stream, &encrypted[..size]).await
    }

    pub async fn read(&mut self, deadline: Duration) -> Result<Vec<u8>> {
        let encrypted = read_frame(&mut self.stream, CHUNK + 16, deadline).await?;
        let mut clear = vec![0; encrypted.len()];
        let size = self
            .cipher
            .read_message(&encrypted, &mut clear)
            .map_err(|_| "Peer authentication failed")?;
        clear.truncate(size);
        Ok(clear)
    }

    pub async fn control(&mut self, message: &Control) -> Result<()> {
        self.send(&serde_json::to_vec(message).map_err(|_| "Invalid transfer request")?)
            .await
    }

    pub async fn read_control(&mut self, deadline: Duration) -> Result<Control> {
        serde_json::from_slice(&self.read(deadline).await?)
            .map_err(|_| "Invalid transfer request".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal_and_windows_devices() {
        for name in [
            "../x",
            "parent\\\\x",
            "x:alternate",
            "aux.txt",
            "COM².zip",
            "a.",
            "NUL .txt",
        ] {
            assert!(!safe_name(name), "{name}");
        }
        assert!(safe_name("课堂资料 (1).pdf"));
    }

    #[test]
    fn accepts_only_directly_connected_ipv4_peers() {
        let links = [(
            "192.168.1.4".parse().unwrap(),
            "255.255.255.0".parse().unwrap(),
        )];
        assert!(on_link("192.168.1.32".parse().unwrap(), &links));
        for ip in ["192.168.2.32", "127.0.0.1", "192.168.1.255", "192.168.1.4"] {
            assert!(!on_link(ip.parse().unwrap(), &links));
        }
    }

    #[tokio::test]
    async fn noise_authenticates_both_devices_and_protects_transfer_records() {
        let client = builder().generate_keypair().unwrap();
        let server = builder().generate_keypair().unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let (received, sent) = tokio::join!(
            async {
                let (stream, _) = listener.accept().await.unwrap();
                let mut session = Session::connect(stream, &server.private, false)
                    .await
                    .unwrap();
                assert_eq!(session.remote, identity(&client.public));
                assert_eq!(session.read(DEADLINE).await.unwrap(), b"test file");
                session.code
            },
            async {
                let stream = TcpStream::connect(address).await.unwrap();
                let mut session = Session::connect(stream, &client.private, true)
                    .await
                    .unwrap();
                assert_eq!(session.remote, identity(&server.public));
                session.send(b"test file").await.unwrap();
                session.code
            }
        );
        assert_eq!(received, sent);
    }

    #[test]
    fn trusted_beacon_requires_both_paired_static_keys() {
        let sender = builder().generate_keypair().unwrap();
        let recipient = builder().generate_keypair().unwrap();
        let stranger = builder().generate_keypair().unwrap();
        let packet = private_beacon(&sender.private, &recipient.public, b"test", true).unwrap();
        assert_eq!(
            private_beacon(&recipient.private, &sender.public, &packet, false).unwrap(),
            b"test"
        );
        assert!(private_beacon(&stranger.private, &sender.public, &packet, false).is_none());
        assert!(private_beacon(&recipient.private, &stranger.public, &packet, false).is_none());
    }
}
