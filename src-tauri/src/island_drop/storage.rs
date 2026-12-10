use super::wire::{self, Result};
use std::{
    net::Ipv4Addr,
    path::{Path, PathBuf},
};

pub fn links() -> Vec<(Ipv4Addr, Ipv4Addr)> {
    use windows::Win32::NetworkManagement::IpHelper::{
        GetIpAddrTable, MIB_IPADDRROW_XP, MIB_IPADDRTABLE,
    };
    let mut bytes = 0u32;
    // The first call obtains the platform's required buffer size.
    unsafe { GetIpAddrTable(None, &mut bytes, false) };
    if !(4..=262_144).contains(&bytes) {
        return Vec::new();
    }
    let mut buffer = vec![0u32; (bytes as usize).div_ceil(4)];
    let table = buffer.as_mut_ptr().cast::<MIB_IPADDRTABLE>();
    if unsafe { GetIpAddrTable(Some(table), &mut bytes, false) } != 0 {
        return Vec::new();
    }
    let count = buffer[0] as usize;
    if count > (buffer.len() * 4 - 4) / std::mem::size_of::<MIB_IPADDRROW_XP>() {
        return Vec::new();
    }
    // MIB_IPADDRTABLE is a count followed by its variable-length array.
    let rows = unsafe {
        std::slice::from_raw_parts(buffer.as_ptr().add(1).cast::<MIB_IPADDRROW_XP>(), count)
    };
    rows.iter()
        .filter_map(|row| {
            let ip = Ipv4Addr::from(row.dwAddr.to_ne_bytes());
            let mask = Ipv4Addr::from(row.dwMask.to_ne_bytes());
            (!ip.is_loopback() && !ip.is_unspecified()).then_some((ip, mask))
        })
        .collect()
}

pub fn local_folder(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    matches!(path.components().next(), Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
        && path.is_absolute()
}

pub fn has_space(folder: &Path, size: u64) -> Result<()> {
    use windows::{Win32::Storage::FileSystem::GetDiskFreeSpaceExW, core::HSTRING};
    let mut remaining = 0;
    let folder = HSTRING::from(folder.as_os_str());
    unsafe { GetDiskFreeSpaceExW(&folder, Some(&mut remaining), None, None) }
        .map_err(|_| "Could not check available disk space")?;
    if remaining < size {
        return Err("Not enough free space in the download folder".into());
    }
    Ok(())
}

pub struct Scratch(PathBuf);

impl Scratch {
    pub fn create(folder: &Path) -> Result<Self> {
        let mut nonce = [0; 16];
        getrandom::fill(&mut nonce).map_err(|_| "Could not initialize storage")?;
        let path = folder.join(format!(".island-drop-{}", wire::hex(&nonce)));
        std::fs::create_dir(&path).map_err(|_| "Could not create temporary download storage")?;
        Ok(Self(path))
    }

    pub fn file(&self, index: usize) -> PathBuf {
        self.0.join(index.to_string())
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

pub fn save_without_overwriting(source: &Path, folder: &Path, name: &str) -> Result<PathBuf> {
    use windows::{
        Win32::{
            Foundation::{ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS},
            Storage::FileSystem::{MOVE_FILE_FLAGS, MoveFileExW},
        },
        core::{HRESULT, HSTRING},
    };
    let source = HSTRING::from(source.as_os_str());
    let name = Path::new(name);
    let stem = name
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("file");
    let extension = name
        .extension()
        .and_then(|value| value.to_str())
        .map_or_else(String::new, |ext| format!(".{ext}"));
    for index in 0..=999u16 {
        let target = if index == 0 {
            folder.join(name)
        } else {
            folder.join(format!("{stem} ({index}){extension}"))
        };
        let destination = HSTRING::from(target.as_os_str());
        match unsafe { MoveFileExW(&source, &destination, MOVE_FILE_FLAGS(0)) } {
            Ok(()) => return Ok(target),
            Err(error)
                if [ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS]
                    .into_iter()
                    .any(|code| error.code() == HRESULT::from_win32(code.0)) => {}
            Err(_) => return Err("Could not save the received file".into()),
        }
    }
    Err("Too many files share this name".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_to_a_new_name_and_cleans_partial_downloads() {
        let temp = Scratch::create(&std::env::temp_dir()).unwrap();
        let root = &temp.0;
        let existing = root.join("test.txt");
        std::fs::write(&existing, b"existing").unwrap();
        let download = Scratch::create(root).unwrap();
        std::fs::write(download.file(0), b"new download").unwrap();
        std::fs::write(download.file(1), b"interrupted").unwrap();
        let staged = download.0.clone();
        let destination = save_without_overwriting(&download.file(0), root, "test.txt").unwrap();
        assert_eq!(destination.file_name().unwrap(), "test (1).txt");
        assert_eq!(std::fs::read(destination).unwrap(), b"new download");
        assert_eq!(std::fs::read(existing).unwrap(), b"existing");
        drop(download);
        assert!(!staged.exists());
    }
}
