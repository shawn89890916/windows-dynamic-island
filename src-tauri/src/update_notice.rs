//! First-launch release summary. No network or version inference from old user data.

use std::fs::{self, OpenOptions};
use std::sync::Mutex;
use tauri::{Manager, WebviewWindow};

const MARKER: &str = "update-notice.pending";
const LAST_VERSION: &str = "update-last-launched";
static CLAIM: Mutex<()> = Mutex::new(());

fn stable_version(value: &str) -> Option<[u64; 3]> {
	let mut fields = value.split('.');
	let version = [
		fields.next()?.parse().ok()?,
		fields.next()?.parse().ok()?,
		fields.next()?.parse().ok()?,
	];
	fields.next().is_none().then_some(version)
}

pub(crate) fn should_show(marker: &str, previous: &str, current: &str) -> bool {
	let Some(now) = stable_version(current) else {
		return false;
	};
	let installer_upgrade = marker
		.trim()
		.split_once('|')
		.is_some_and(|(from, to)| to == current && stable_version(from).is_some_and(|old| old < now));
	let profile_upgrade = stable_version(previous.trim()).is_some_and(|old| old < now);
	installer_upgrade || profile_upgrade
}

/// Called only by the island on startup. An exact-version durable claim prevents
/// repeats even if the process is closed without clicking the notice.
#[tauri::command]
pub fn take_update_notice(window: WebviewWindow) -> Option<String> {
	if window.label() != "island" || cfg!(debug_assertions) {
		return None;
	}
	let _guard = CLAIM.lock().ok()?;
	let dir = window.path().app_config_dir().ok()?;
	let version = window.package_info().version.to_string();
	fs::create_dir_all(&dir).ok()?;
	let last = dir.join(LAST_VERSION);
	let marker = dir.join(MARKER);
	let old_launch = fs::read_to_string(&last).unwrap_or_default();
	let installed = fs::read_to_string(&marker).unwrap_or_default();

	// Preserve evidence on a write failure, and record the version prospectively
	// so future MSI/portable upgrades with the same profile can also be recognized.
	crate::plugins::host_upgrade::remember(&dir, &installed, &old_launch, &version);
	let temp = dir.join("update-last-launched.tmp");
	fs::write(&temp, &version).ok()?;
	fs::rename(temp, last).ok()?;
	let _ = fs::remove_file(marker);
	if !should_show(&installed, &old_launch, &version) {
		return None;
	}
	OpenOptions::new()
		.write(true)
		.create_new(true)
		.open(dir.join(format!("update-notice-seen-{version}")))
		.ok()?;
	Some(version)
}

#[cfg(test)]
mod tests {
	use super::should_show;

	#[test]
	fn notice_requires_confirmed_forward_upgrade() {
		assert!(should_show("0.9.24|0.9.25", "", "0.9.25"));
		assert!(should_show("", "0.9.24", "0.9.25"));
		assert!(should_show("0.9.9|0.9.25", "", "0.9.25"));
		assert!(!should_show("", "", "0.9.25"));
		assert!(!should_show("0.9.25|0.9.25", "0.9.25", "0.9.25"));
		assert!(!should_show("0.9.26|0.9.25", "0.9.26", "0.9.25"));
		assert!(!should_show("0.9.24|0.9.26", "", "0.9.25"));
		assert!(!should_show("bad|0.9.25", "", "0.9.25"));
	}
}
