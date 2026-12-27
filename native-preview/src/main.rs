#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(windows)]
#[path = "../../src-tauri/src/providers/activities/battery/source.rs"]
pub mod battery;

#[cfg(windows)]
mod layout;
#[cfg(windows)]
mod media;
#[cfg(windows)]
mod monitor;
#[cfg(windows)]
mod motion;
#[cfg(windows)]
mod panel;
#[cfg(windows)]
#[path = "../../src-tauri/src/native_shell.rs"]
mod native_shell;
#[cfg(windows)]
#[path = "../../src-tauri/src/providers/monitor/pdh.rs"]
pub mod pdh;
#[cfg(windows)]
#[path = "../../src-tauri/src/providers/music/session.rs"]
mod session;

#[cfg(windows)]
use std::path::PathBuf;

#[cfg(not(windows))]
fn main() {
    eprintln!("Windows only");
}
#[cfg(windows)]
fn main() {
    let mut layout = layout::Layout::default();
    let mut snapshot = None;
    for arg in std::env::args_os().skip(1) {
        if arg.to_string_lossy().starts_with("--") {
            if layout.apply(&arg.to_string_lossy()).is_err() {
                std::process::exit(2);
            }
        } else if snapshot.is_none() {
            snapshot = Some(PathBuf::from(arg));
        } else {
            std::process::exit(2);
        }
    }
    #[cfg(windows)]
    let _apartment = media::Apartment::init();
    if let Err(error) = native_shell::run_from_path(snapshot.as_deref(), layout) {
        eprintln!("native island preview failed: {error}");
        std::process::exit(1);
    }
}
