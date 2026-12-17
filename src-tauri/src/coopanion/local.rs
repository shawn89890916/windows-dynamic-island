//! Optional read-only pairing with a separately installed Coopanion.
//! This path is never used as an executable or as a profile. No account tokens,
//! chat histories, configuration, or unverified third-party assets are copied.
use std::{
    fs::{self, File},
    io,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const EXE_BYTES: u64 = 350 * 1024 * 1024;
const FIGURE_DIR: &str = "resources/app/node_modules/cortico-world-desktop-pet/web/whale";
const LOCAL_LINK: &str = "local-skin-source.json";

#[derive(Deserialize, Serialize)]
struct Link {
    installation: PathBuf,
}

fn no_links(m: &fs::Metadata) -> bool {
    if m.file_type().is_symlink() {
        return false;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    true
}

fn regular_directory(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.is_dir() && no_links(&m))
}

fn sha(path: &Path) -> Option<String> {
    let m = fs::symlink_metadata(path).ok()?;
    if !m.is_file() || !no_links(&m) || m.len() > EXE_BYTES {
        return None;
    }
    let mut hash = Sha256::new();
    let file = File::open(path).ok()?;
    let bytes = io::copy(
        &mut io::Read::take(file, m.len().saturating_add(1)),
        &mut hash,
    )
    .ok()?;
    (bytes == m.len()).then(|| format!("{:x}", hash.finalize()))
}

fn pin(value: Option<&'static str>) -> Option<&'static str> {
    value.filter(|v| {
        v.len() == 64
            && v.as_bytes()
                .iter()
                .all(|&b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    })
}

fn approved_figure(installation: &Path, managed: &Path) -> Option<PathBuf> {
    let exe_pin = pin(option_env!("ISLAND_COOPANION_STOCK_EXE_SHA256"))?;
    let figure_pin = pin(option_env!("ISLAND_COOPANION_STOCK_WHALE_TREE_SHA256"))?;
    if !installation.is_absolute() || !regular_directory(installation) {
        return None;
    }
    let installation = installed_local_path(installation)?;
    if fs::canonicalize(managed).is_ok_and(|m| installation.starts_with(m)) {
        return None;
    }
    let mut figure = installation.clone();
    for part in FIGURE_DIR.split('/') {
        figure.push(part);
        if !regular_directory(&figure) {
            return None;
        }
    }
    let exe = installation.join("Coopanion.exe");
    if sha(&exe).as_deref() != Some(exe_pin) {
        return None;
    }
    // The whole known official character, not just the JSON or one executable,
    // must match. In particular, don't accept unverified JS from a local folder.
    if super::portable_tree(&figure).ok()?.as_str() != figure_pin {
        return None;
    }
    Some(figure)
}

#[cfg(windows)]
fn installed_local_path(p: &Path) -> Option<PathBuf> {
    use std::path::{Component, Prefix};
    fn disk(p: &Path) -> bool {
        matches!(p.components().next(), Some(Component::Prefix(c)) if matches!(c.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
    }
    if !disk(p) {
        return None;
    }
    let fixed = fs::canonicalize(p).ok()?;
    // Reject reparse points in parent paths as well as in the pack.
    if !disk(&fixed)
        || p.ancestors()
            .filter(|p| p.parent().is_some())
            .any(|p| !regular_directory(p))
    {
        return None;
    }
    Some(fixed)
}

#[cfg(not(windows))]
fn installed_local_path(_p: &Path) -> Option<PathBuf> {
    None
}

fn candidates(managed: &Path) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    #[cfg(windows)]
    for exe in crate::providers::process::find_exes("coopanion", 24) {
        if let Some(parent) = exe.parent() {
            paths.push(parent.to_owned());
        }
    }
    for name in ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(parent) = std::env::var_os(name).map(PathBuf::from) {
            paths.push(parent.join("Coopanion"));
            if name == "LOCALAPPDATA" {
                paths.push(parent.join("Programs").join("Coopanion"));
            }
        }
    }
    let mut found = Vec::new();
    for p in paths {
        let Some(p) = installed_local_path(&p) else {
            continue;
        };
        if !found.contains(&p) && approved_figure(&p, managed).is_some() {
            found.push(p);
        }
    }
    found
}

// A separately launched vendor app does not implement our dock protocol. Do not
// start a second copy behind the user’s back; preserve its window and its profile.
#[cfg(windows)]
pub(super) fn standalone_is_open(managed: &Path) -> bool {
    if pin(option_env!("ISLAND_COOPANION_STOCK_EXE_SHA256")).is_none() {
        return false;
    }
    crate::providers::process::find_exes("coopanion", 24)
        .into_iter()
        .any(|p| {
            p.parent()
                .is_some_and(|p| approved_figure(p, managed).is_some())
        })
}
#[cfg(not(windows))]
pub(super) fn standalone_is_open(_managed: &Path) -> bool {
    false
}

// The caller has already verified the entire portable tree. A path match
// here is only grounds to refuse a duplicate; it never grants trust or control.
#[cfg(windows)]
pub(super) fn managed_process_is_open(root: &Path) -> bool {
    let Ok(expected) = fs::canonicalize(root.join("Coopanion.exe")) else {
        return false;
    };
    crate::providers::process::find_exes("coopanion", 24)
        .into_iter()
        .any(|path| fs::canonicalize(path).is_ok_and(|path| path == expected))
}
#[cfg(not(windows))]
pub(super) fn managed_process_is_open(_root: &Path) -> bool {
    false
}

fn link_path(managed: &Path) -> PathBuf {
    managed.join(LOCAL_LINK)
}

pub(super) fn linked_figure(managed: &Path) -> Option<PathBuf> {
    if !regular_directory(managed) {
        return None;
    }
    let link = link_path(managed);
    let m = fs::symlink_metadata(&link).ok()?;
    if !m.is_file() || !no_links(&m) || m.len() > 8192 {
        return None;
    }
    let link: Link = serde_json::from_slice(&fs::read(link).ok()?).ok()?;
    approved_figure(&link.installation, managed)
}

pub(super) fn action(
    managed: &Path,
    action: &str,
    chosen: Option<&Path>,
) -> Result<String, &'static str> {
    if pin(option_env!("ISLAND_COOPANION_STOCK_EXE_SHA256")).is_none()
        || pin(option_env!("ISLAND_COOPANION_STOCK_WHALE_TREE_SHA256")).is_none()
    {
        return Ok("local-unavailable".into());
    }
    if action == "local-status" {
        if linked_figure(managed).is_some() {
            return Ok("local-linked".into());
        }
        let status = match candidates(managed).len() {
            0 => "local-not-found",
            1 => "local-found",
            _ => "local-multiple",
        };
        return Ok(status.into());
    }
    if action == "local-unlink" {
        if !regular_directory(managed) {
            return Ok("local-not-found".into());
        }
        return match fs::remove_file(link_path(managed)) {
            Ok(()) => Ok("local-not-found".into()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok("local-not-found".into()),
            Err(_) => Err("disk"),
        };
    }
    if action != "local-link" && action != "local-choose" {
        return Err("unavailable");
    }
    let installation = if let Some(chosen) = chosen {
        installed_local_path(chosen).ok_or("unsupported-local")?
    } else {
        let mut detected = candidates(managed);
        if detected.len() != 1 {
            return Err("choose-local");
        }
        detected.pop().ok_or("choose-local")?
    };
    if approved_figure(&installation, managed).is_none() {
        return Err("unsupported-local");
    }
    fs::create_dir_all(managed).map_err(|_| "disk")?;
    if !regular_directory(managed) {
        return Err("disk");
    }
    let tmp = tempfile::NamedTempFile::new_in(managed).map_err(|_| "disk")?;
    serde_json::to_writer(tmp.as_file(), &Link { installation }).map_err(|_| "disk")?;
    tmp.as_file().sync_all().map_err(|_| "disk")?;
    tmp.persist(link_path(managed)).map_err(|_| "disk")?;
    Ok("local-linked".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_exact_lowercase_verifier_pins_are_valid() {
        assert!(
            pin(Some(
                "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef"
            ))
            .is_some()
        );
        assert!(pin(Some("a")).is_none());
        assert!(pin(None).is_none());
    }

    #[test]
    fn absent_record_does_not_guess_a_profile() {
        let dir = tempfile::tempdir().unwrap();
        assert!(linked_figure(dir.path()).is_none());
    }
}
