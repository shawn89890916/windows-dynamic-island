#[path = "../../src-tauri/src/native_shell.rs"]
mod native_shell;

use std::path::PathBuf;

fn main() {
    let snapshot = std::env::args_os().nth(1).map(PathBuf::from);
    if let Err(error) = native_shell::run_from_path(snapshot.as_deref()) {
        eprintln!("native island preview failed: {error}");
        std::process::exit(1);
    }
}
