import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
assert.equal(process.platform, "win32");
const source = readFileSync("src-tauri/src/coopanion/provision.rs", "utf8").replaceAll("\r\n", "\n");
function body(start, next) {
	const from = source.indexOf(start);
	const to = source.indexOf(next, from + start.length);
	assert.ok(from >= 0 && to > from, `missing exact production source delimiters: ${start}`);
	return source.slice(from, to).trimEnd();
}
const watcher = body("fn watch_legacy_release(", "\nasync fn provision_runtime(");
const swap = body("fn install_native(", "\nfn verified_plugin(");
const nativeRename = body("fn disk_error(", "\n#[cfg(windows)]\nfn ensure_space(");
const shim = `
#![cfg(windows)]
use std::{fs, future::Future, io, path::{Path,PathBuf}, sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}}, task::{Context,Poll,Waker}, time::{Duration,Instant}};
use std::os::windows::fs::OpenOptionsExt;

fn block_on<F: Future>(future: F) -> F::Output {
    let mut pinned=std::pin::pin!(future);
    let mut context=Context::from_waker(Waker::noop());
    loop {
        if let Poll::Ready(output)=pinned.as_mut().poll(&mut context) {return output;}
        std::thread::yield_now();
    }
}
mod tokio { pub mod time {
    pub async fn sleep(_:std::time::Duration) { std::thread::sleep(std::time::Duration::from_millis(25)); }
} }
mod tauri {
    #[derive(Clone)]
    pub struct AppHandle(pub std::sync::Arc<crate::Fixture>);
    pub mod async_runtime {
        pub fn spawn<F:std::future::Future<Output=()>+Send+'static>(f:F) {
            std::thread::spawn(move || crate::block_on(f));
        }
        pub async fn spawn_blocking<F:FnOnce()->T,T>(f:F) -> Result<T,()> {Ok(f())}
    }
}
#[derive(Default)]
struct Fixture {
    allowed: AtomicBool,
    attempts: std::sync::atomic::AtomicUsize,
    simulated_reconnect: AtomicBool,
}
fn managed_executable_open(path:&Path)->bool {
    const DELETE_ACCESS:u32=0x10000;
    const SHARE_ALL:u32=7;
    let file=path.join("fixture.bin");
    match fs::OpenOptions::new().access_mode(DELETE_ACCESS).share_mode(SHARE_ALL).open(file) {
        Ok(_) => false,
        Err(error) if error.raw_os_error()==Some(32) => true,
        Err(error) => panic!("unexpected lock-probe result: {error}"),
    }
}
mod actual {
    use super::*;
    static LEGACY_WATCH_ACTIVE:AtomicBool=AtomicBool::new(false);
    static RUNTIME_SWAP:Mutex<()>=Mutex::new(());
    const LEGACY_HELD:&str="legacy-managed-in-use";
    fn automatic_allowed(app:&tauri::AppHandle)->bool {app.0.allowed.load(Ordering::Acquire)}
    fn is_existing(path:&Path)->bool {path.exists()}
    // The synthetic archive is not an approved product package and is left intact.
    fn current_tree(_:&Path)->Result<Option<String>,&'static str> {Ok(None)}
    fn needs_update(_:&str)->bool {false}
    async fn provision_runtime(app:tauri::AppHandle, root:PathBuf, action:String, src:Option<PathBuf>, automatic:bool)->Result<String,String> {
        assert_eq!(action,"update"); assert!(src.is_none() && automatic);
        assert!(app.0.allowed.load(Ordering::Acquire));
        app.0.attempts.fetch_add(1,Ordering::AcqRel);
        let target=root.join("portable");
        if super::managed_executable_open(&target) {return Err(LEGACY_HELD.into());}
        install_native(&root.join("staged"),&target,&root.join("portable.previous"),true).map_err(str::to_owned)?;
        // Instrument a component completion signal; this is not the real desktop-pet bridge.
        app.0.simulated_reconnect.store(true,Ordering::Release);
        Ok("updated".into())
    }
`;
const test = `
    fn until(mut predicate:impl FnMut()->bool) {
        let end=Instant::now()+Duration::from_secs(5);
        loop {if predicate(){return;} assert!(Instant::now()<end,"Windows fixture timeout"); std::thread::sleep(Duration::from_millis(10));}
    }
    fn setup(name:&str)->(PathBuf,Arc<Fixture>) {
        let root=PathBuf::from(std::env::var_os("LOCK_FIXTURE_ROOT").unwrap()).join(name);
        fs::create_dir_all(root.join("portable")).unwrap();
        fs::create_dir_all(root.join("staged")).unwrap();
        fs::create_dir_all(root.join("profile")).unwrap();
        fs::write(root.join("portable/fixture.bin"),b"original runtime").unwrap();
        fs::write(root.join("staged/fixture.bin"),b"next runtime").unwrap();
        fs::write(root.join("profile/sentinel"),b"existing profile").unwrap();
        let flags=Arc::new(Fixture::default());
        flags.allowed.store(true,Ordering::Release);
        (root, flags)
    }
    fn lock_owned(root:&Path)->(std::sync::mpsc::Sender<()>,std::thread::JoinHandle<()>) {
        let path=root.join("portable/fixture.bin");
        let (release,wait)=std::sync::mpsc::channel();
        let (holding,ready)=std::sync::mpsc::channel();
        let holder=std::thread::spawn(move || {
            let file=fs::OpenOptions::new().read(true).share_mode(3).open(path).unwrap();
            holding.send(()).unwrap();
            wait.recv_timeout(Duration::from_secs(5)).unwrap();
            drop(file); // natural release by the fixture that actually opened the handle
        });
        ready.recv_timeout(Duration::from_secs(5)).unwrap();
        (release,holder)
    }
    #[test]
    fn actual_watch_waits_for_explicit_windows_lock_release_and_respects_opt_out() {
        let (root, flags)=setup("authorized");
        let (release,holder)=lock_owned(&root);
        assert!(super::managed_executable_open(&root.join("portable")));
        watch_legacy_release(tauri::AppHandle(flags.clone()),root.clone());
        watch_legacy_release(tauri::AppHandle(flags.clone()),root.clone()); // dedup
        std::thread::sleep(Duration::from_millis(150));
        assert_eq!(flags.attempts.load(Ordering::Acquire),0);
        assert_eq!(fs::read(root.join("portable/fixture.bin")).unwrap(),b"original runtime");
        assert_eq!(fs::read(root.join("profile/sentinel")).unwrap(),b"existing profile");
        release.send(()).unwrap();
        holder.join().unwrap();
        until(|| flags.simulated_reconnect.load(Ordering::Acquire));
        until(|| !LEGACY_WATCH_ACTIVE.load(Ordering::Acquire));
        assert_eq!(flags.attempts.load(Ordering::Acquire),1);
        assert_eq!(fs::read(root.join("portable/fixture.bin")).unwrap(),b"next runtime");
        assert_eq!(fs::read(root.join("portable.previous/fixture.bin")).unwrap(),b"original runtime");
        assert_eq!(fs::read(root.join("profile/sentinel")).unwrap(),b"existing profile");
        println!("Production watcher waited for real synthetic Windows sharing lock, then one exact swap; profile unchanged");

        let (root, flags)=setup("revoked");
        let (release,holder)=lock_owned(&root);
        watch_legacy_release(tauri::AppHandle(flags.clone()),root.clone());
        flags.allowed.store(false,Ordering::Release);
        until(|| !LEGACY_WATCH_ACTIVE.load(Ordering::Acquire));
        release.send(()).unwrap();
        holder.join().unwrap();
        assert_eq!(flags.attempts.load(Ordering::Acquire),0);
        assert_eq!(fs::read(root.join("portable/fixture.bin")).unwrap(),b"original runtime");
        assert_eq!(fs::read(root.join("profile/sentinel")).unwrap(),b"existing profile");
        println!("Revoking update permission stops the production watcher without a write");
    }
}
`;
const scratch = mkdtempSync(join(tmpdir(), "island-watch-lock-"));
try {
	const sourcePath = join(scratch, "watch.rs");
	const bin = join(scratch, "watch.exe");
	writeFileSync(sourcePath, [shim, nativeRename, swap, watcher, test].join("\n"));
	execFileSync("rustc", ["--edition=2024", "--test", sourcePath, "-o", bin], { stdio: "inherit" });
	execFileSync(bin, ["--nocapture"], {
		stdio: "inherit",
		env: { ...process.env, LOCK_FIXTURE_ROOT: scratch },
		timeout: 30_000,
	});
} finally {
	rmSync(scratch, { recursive: true, force: true });
}
