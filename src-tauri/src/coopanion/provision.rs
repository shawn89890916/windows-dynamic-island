//! Installs only the release-pinned, fully verified Windows companion distribution.
use super::{approved_portable_tree, portable_tree};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{Emitter, Manager, WebviewWindow};

const PACKAGE_URL: &str = "https://github.com/shawn89890916/windows-dynamic-island/releases/download/v0.9.58/Coopanion-0.2.28-starry-wolf-win-x64-portable.zip";
const PACKAGE_SHA: &str = "38f6c618e845864b0dcddad1193c84802ca624f4176bf9dc348b4154e0317631";
const PACKAGE_TREE: &str = "58ea6a515f20e0ab0e42cb0e8f3ad7474db4cd0c43d37da337dda4ff1cbed304";
const PACKAGE_BYTES: u64 = 214_814_012;
const MAX_EXPANDED: u64 = 900 * 1024 * 1024;
const MAX_ENTRIES: usize = 7000;
const PLUGIN_SHA: &str = "b28e8b6fe5514e78fda68363724f345758172abc6f29e3c6a3ff764d77499cb8";
static INSTALL: Mutex<()> = Mutex::new(());

fn verified_plugin(app: &tauri::AppHandle) -> bool {
    let settings = app.state::<crate::settings::Settings>();
    !settings.community_plugins_restricted()
        && settings
            .get("plugins.installed")
            .and_then(|v| v.as_array().cloned())
            .is_some_and(|plugins| {
                plugins
                    .iter()
                    .any(|p| p["manifest"]["id"] == super::ID && p["packageSha256"] == PLUGIN_SHA)
            })
}

fn linked(m: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        m.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    m.file_type().is_symlink()
}

fn directory(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.is_dir() && !linked(&m))
}

fn is_existing(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => false,
        _ => true,
    }
}

fn normalize(name: &str) -> Option<PathBuf> {
    let name = name.strip_suffix('/').unwrap_or(name);
    if name.is_empty()
        || name.contains(['\\', ':', '<', '>', '"', '|', '?', '*'])
        || name.chars().any(char::is_control)
        || name
            .split('/')
            .any(|n| n.is_empty() || n == "." || n == ".." || n.ends_with([' ', '.']))
    {
        return None;
    }
    let safe = |c: &str| {
        let base = c
            .split('.')
            .next()
            .unwrap_or("")
            .trim_end()
            .to_ascii_uppercase();
        !matches!(
            base.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        ) && !["COM", "LPT"].iter().any(|prefix| {
            base.strip_prefix(prefix).is_some_and(|s| {
                matches!(
                    s,
                    "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
        })
    };
    let p = PathBuf::from(name);
    p.components()
        .all(|c| matches!(c, Component::Normal(s) if s.to_str().is_some_and(safe)))
        .then_some(p)
}

fn unpack(src: &Path, dest: &Path) -> Result<(), &'static str> {
    let bad = |_| "archive-invalid";
    let mut z = zip::ZipArchive::new(File::open(src).map_err(|_| "disk")?).map_err(bad)?;
    if z.len() > MAX_ENTRIES {
        return Err("archive-invalid");
    }
    let mut total = 0u64;
    for i in 0..z.len() {
        let mut e = z.by_index(i).map_err(bad)?;
        if e.is_symlink() || e.encrypted() || (!e.is_dir() && !e.is_file()) {
            return Err("archive-invalid");
        }
        let name = e.name().map_err(bad)?;
        let path = normalize(&name)
            .filter(|_| e.enclosed_name().is_some())
            .ok_or("archive-invalid")?;
        total = total
            .checked_add(e.size())
            .filter(|n| *n <= MAX_EXPANDED)
            .ok_or("archive-invalid")?;
        let out = dest.join(path);
        if e.is_dir() {
            fs::create_dir_all(&out).map_err(|_| "disk")?;
        } else {
            fs::create_dir_all(out.parent().ok_or("archive-invalid")?).map_err(|_| "disk")?;
            let mut f = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(out)
                .map_err(|_| "disk")?;
            let declared = e.size();
            let written = io::copy(&mut e.by_ref().take(declared.saturating_add(1)), &mut f)
                .map_err(|_| "archive-invalid")?;
            if written != declared {
                return Err("archive-invalid");
            }
        }
    }
    Ok(())
}

fn fetch(window: &WebviewWindow, out: &Path) -> Result<(), &'static str> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(3)
        .timeout_connect(Some(Duration::from_secs(20)))
        .timeout_global(Some(Duration::from_secs(600)))
        .build()
        .into();
    let reply = agent.get(PACKAGE_URL).call().map_err(|_| "network")?;
    if reply
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .is_some_and(|n| n != PACKAGE_BYTES)
    {
        return Err("checksum");
    }
    let mut input = reply.into_body().into_reader();
    let mut file = File::create(out).map_err(|_| "disk")?;
    let mut digest = Sha256::new();
    let mut received = 0u64;
    let mut last = 0u64;
    let mut bytes = [0u8; 65536];
    loop {
        let len = input.read(&mut bytes).map_err(|_| "network")?;
        if len == 0 {
            break;
        }
        received += len as u64;
        if received > PACKAGE_BYTES {
            return Err("checksum");
        }
        let bytes = &bytes[..len];
        digest.update(bytes);
        file.write_all(bytes).map_err(|_| "disk")?;
        let percent = received * 100 / PACKAGE_BYTES;
        if percent > last {
            last = percent;
            let _ = window.emit("coopanion://install-progress", percent);
        }
    }
    if received != PACKAGE_BYTES || format!("{:x}", digest.finalize()) != PACKAGE_SHA {
        return Err("checksum");
    }
    file.sync_all().map_err(|_| "disk")
}

fn copy_verified_tree(
    src: &Path,
    dest: &Path,
    depth: usize,
    budget: &mut super::TreeBudget,
) -> Result<(), &'static str> {
    if depth > 22 {
        return Err("unsupported-local");
    }
    for entry in fs::read_dir(src).map_err(|_| "disk")? {
        budget.entries += 1;
        if budget.entries > MAX_ENTRIES {
            return Err("unsupported-local");
        }
        let entry = entry.map_err(|_| "disk")?;
        let file = entry.path();
        let meta = fs::symlink_metadata(&file).map_err(|_| "disk")?;
        if linked(&meta) {
            return Err("unsupported-local");
        }
        let next = dest.join(entry.file_name());
        if meta.is_dir() {
            fs::create_dir(&next).map_err(|_| "disk")?;
            copy_verified_tree(&file, &next, depth + 1, budget)?;
        } else if meta.is_file() {
            let size = meta.len();
            budget.bytes = budget
                .bytes
                .checked_add(size)
                .filter(|v| *v <= MAX_EXPANDED)
                .ok_or("unsupported-local")?;
            let mut from = File::open(file)
                .map_err(|_| "disk")?
                .take(size.saturating_add(1));
            let mut to = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(next)
                .map_err(|_| "disk")?;
            if io::copy(&mut from, &mut to).map_err(|_| "disk")? != size {
                return Err("unsupported-local");
            }
        } else {
            return Err("unsupported-local");
        }
    }
    Ok(())
}

pub async fn request(
    app: tauri::AppHandle,
    window: WebviewWindow,
    action: String,
) -> Result<String, String> {
    if !cfg!(all(target_os = "windows", target_arch = "x86_64"))
        || window.label() != crate::settings::SETTINGS_LABEL
        || (action != "market-status" && !verified_plugin(&app))
    {
        return Err("unavailable".into());
    }
    let expected = option_env!("ISLAND_COOPANION_TREE_SHA256")
        .filter(|hash| *hash == PACKAGE_TREE)
        .ok_or("unavailable")?;
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "disk")?
        .join("coopanion");
    let target = root.join("portable");
    let src = match action.as_str() {
        "market-status" | "status" => {
            return tauri::async_runtime::spawn_blocking(move || {
                if !is_existing(&target) {
                    "missing"
                } else if directory(&target)
                    && portable_tree(&target)
                        .is_ok_and(|tree| approved_portable_tree(&tree, expected))
                {
                    "present"
                } else {
                    "invalid"
                }
            })
            .await
            .map(str::to_owned)
            .map_err(|_| "disk".into());
        }
        "install" => None,
        "reuse" => {
            let chosen = crate::file_picker::pick_paths(window.clone(), true)
                .await
                .map_err(|_| "disk")?;
            if chosen.is_empty() {
                return Ok("cancelled".into());
            }
            if chosen.len() != 1 {
                return Err("unsupported-local".into());
            }
            chosen.into_iter().next()
        }
        _ => return Err("unavailable".into()),
    };
    tauri::async_runtime::spawn_blocking(move || -> Result<String, &'static str> {
        let _guard = INSTALL.try_lock().map_err(|_| "busy")?;
        if is_existing(&target) {
            return if directory(&target)
                && portable_tree(&target).is_ok_and(|tree| approved_portable_tree(&tree, expected))
            {
                Ok("present".into())
            } else {
                Err("existing-invalid")
            };
        }
        fs::create_dir_all(&root).map_err(|_| "disk")?;
        if !directory(&root) {
            return Err("disk");
        }
        let stage = tempfile::Builder::new()
            .prefix(".companion-")
            .tempdir_in(&root)
            .map_err(|_| "disk")?;
        let staged = stage.path().join("portable");
        fs::create_dir(&staged).map_err(|_| "disk")?;
        let allowed = if let Some(src) = src {
            if !directory(&src) || !src.join("Coopanion.exe").is_file() || staged.starts_with(&src)
            {
                return Err("unsupported-local");
            }
            let tree = portable_tree(&src).map_err(|_| "unsupported-local")?;
            if !approved_portable_tree(&tree, expected) {
                return Err("unsupported-local");
            }
            copy_verified_tree(&src, &staged, 0, &mut super::TreeBudget::default())?;
            tree
        } else {
            let zip = stage.path().join("sidecar.zip");
            fetch(&window, &zip)?;
            unpack(&zip, &staged)?;
            PACKAGE_TREE.into()
        };
        if !staged.join("Coopanion.exe").is_file()
            || portable_tree(&staged).map_err(|_| "checksum")? != allowed
        {
            return Err("checksum");
        }
        if is_existing(&target) {
            return Err("existing-invalid");
        }
        fs::rename(&staged, &target).map_err(|_| "disk")?;
        Ok("installed".into())
    })
    .await
    .map_err(|_| "disk".to_string())?
    .map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn companion_archive_paths_are_portable() {
        for name in ["Coopanion.exe", "resources/app/figure.json", "locales/"] {
            assert!(normalize(name).is_some(), "{name}");
        }
        for name in [
            "../run.exe",
            "a/../b",
            "/x",
            "a\\b",
            "a:stream",
            "a/NUL.txt",
            "a/LPT¹",
            "b//c",
            "a./b",
            "a/boo ",
            "\u{7}",
        ] {
            assert!(normalize(name).is_none(), "{name}");
        }
    }

    #[test]
    fn real_starry_wolf_archive_when_supplied() {
        let Ok(src) = std::env::var("ISLAND_COOPANION_TEST_ZIP") else {
            return;
        };
        let dest = tempfile::tempdir().unwrap();
        unpack(Path::new(&src), dest.path()).unwrap();
        assert_eq!(portable_tree(dest.path()).unwrap(), PACKAGE_TREE);
    }
}
