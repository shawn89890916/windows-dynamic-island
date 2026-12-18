//! Installs only the release-pinned, fully verified Windows companion distribution.
use super::portable_tree;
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
const NATIVE_TREE: &str = "026095b784f2718204ee373014dd2a85f6143bc26c93fcc6c32be9209892ce39";
// 0.9.73 and 0.9.74 released identical verified runtime bytes.
pub(super) const NATIVE_TREE_0974: &str = "5c43a78b5c59f5ddf230ab702d489483789c8d1a6d22e3fd88b4aad8f5fa504e";
pub(super) const NATIVE_TREE_0972: &str = "99e6c494b159628b43f27009a1c7bdd6c77933489789b54f9e292f11121e5d03";
pub(super) const PET_TREE: &str = "b21bea5384ea9d1f5597ee8e920237403fa36f715999b8005e823080101db82d";
pub(super) const PET_TREE_0974: &str = "74f012d5868600cc19571505e9d9099dfa3aa9f8afce12cfcc3efc48ac0f1538";
pub(super) const PET_TREE_0972: &str = "2955b2a06b7de42d49f0acb9cdc299cdf62b479423a63433b3ee2f1e5c592e50";
pub(super) const NATIVE_TREE_0971: &str = "1e974ff54b36ef31d56e76f3dfc7f3e7cfb130a9c2d02e54648b4cd874464072";
pub(super) const PET_TREE_0971: &str = "aaa1fc1019a53d23014377a8b85908a25eab6a18b3743a839cac88ee59126072";
pub(super) const NATIVE_TREE_0970: &str = "58f20ac0faa893d3796421844aab9ae682b825ec408b981533383dd5eb97fbb4";
pub(super) const PET_TREE_0970: &str = "021ca1433d481c678fe22d5d5153b9f3a7d9a08af33caa07b79952dc493988fe";
pub(super) const NATIVE_TREE_PRE_YYQ: &str = "ebab380dfb8687dafdf9ec224f0bf5807a3ce1b5c6604cce5d868ff0e7d6fabd";
pub(super) const PET_TREE_PRE_YYQ: &str = "41d3bb97b138dd4c0967f7043ec67238d9d59cee8f7ee28924828835d1386345";
pub(super) const NATIVE_TREE_PRE_BADGE: &str = "099abb16ac89de9245b3bd1cecda962c15e5a2e94a17d20731bb3db1631f09c1";
pub(super) const PET_TREE_PRE_BADGE: &str = "078aaa7fefdf604435fddfe4f9f9c80767ea30718a9009923966c754fb1a6bd7";
pub(super) const NATIVE_TREE_PRE_LXK: &str = "22d31b46042ec75b3b1a8a92cab7f3339c0b8212407a37ac01ae242ff7964b61";
pub(super) const PET_TREE_PRE_LXK: &str = "f38f9915814b7f58c62ab021c9e4944d609470ffb7a99d210a4d1b496181b3cf";
const PREVIOUS_NATIVE_TREE: &str = "2ddcfb5eff4273bf1e52ee8d623a0328df68ea18a8d9fc83345d8d4fc7b74897";
const NATIVE_TREE_0962: &str = "9b901a2cd18d1760e0637bc14bed00d65a2a88a65867791c290acd56760d3c57";
const NATIVE_TREE_0961: &str = "3a96bfb1815522c9c96c649ac086bf23eaa560bb8889647c5e8c1ba9387da923";
pub(super) const PACKAGE_TREE: &str = "58ea6a515f20e0ab0e42cb0e8f3ad7474db4cd0c43d37da337dda4ff1cbed304";
const PACKAGE_BYTES: u64 = 214_814_012;
const MAX_EXPANDED: u64 = 900 * 1024 * 1024;
const MAX_ENTRIES: usize = 7000;
const PLUGIN_SHA: &str = "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669";
static INSTALL: Mutex<()> = Mutex::new(());
static LEGACY_WATCH_ACTIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub(super) const LEGACY_HELD: &str = "legacy-managed-in-use";
static RUNTIME_SWAP: Mutex<()> = Mutex::new(());
const PATCHES: &[(&str, &[u8])] = &[
    ("web/dress.css", include_bytes!("../../coopanion-runtime/web/dress.css")),
    ("web/dress.js", include_bytes!("../../coopanion-runtime/web/dress.js")),
    ("web/photo-cutout/LICENSE.txt", include_bytes!("../../coopanion-runtime/web/photo-cutout/LICENSE.txt")),
    ("web/photo-cutout/NOTICE.txt", include_bytes!("../../coopanion-runtime/web/photo-cutout/NOTICE.txt")),
    ("web/photo-cutout/selfie.tflite", include_bytes!("../../coopanion-runtime/web/photo-cutout/selfie.tflite")),
    ("web/photo-cutout/vision.js", include_bytes!("../../coopanion-runtime/web/photo-cutout/vision.js")),
    ("web/photo-cutout/vision_wasm_internal.js", include_bytes!("../../coopanion-runtime/web/photo-cutout/vision_wasm_internal.js")),
    ("web/photo-cutout/vision_wasm_internal.wasm", include_bytes!("../../coopanion-runtime/web/photo-cutout/vision_wasm_internal.wasm")),
    ("web/photo-pet-archive.js", include_bytes!("../../coopanion-runtime/web/photo-pet-archive.js")),
    ("web/photo-pet-bodies/README.txt", include_bytes!("../../coopanion-runtime/web/photo-pet-bodies/README.txt")),
    ("web/photo-pet-bodies/idle.webp", include_bytes!("../../coopanion-runtime/web/photo-pet-bodies/idle.webp")),
    ("web/photo-pet-bodies/jump.webp", include_bytes!("../../coopanion-runtime/web/photo-pet-bodies/jump.webp")),
    ("web/photo-pet-bodies/walk-a.webp", include_bytes!("../../coopanion-runtime/web/photo-pet-bodies/walk-a.webp")),
    ("web/photo-pet-bodies/walk-b.webp", include_bytes!("../../coopanion-runtime/web/photo-pet-bodies/walk-b.webp")),
    ("web/photo-pet-bodies/wave.webp", include_bytes!("../../coopanion-runtime/web/photo-pet-bodies/wave.webp")),
    ("web/photo-pet-cutout-worker.js", include_bytes!("../../coopanion-runtime/web/photo-pet-cutout-worker.js")),
    ("web/photo-pet-cutout.js", include_bytes!("../../coopanion-runtime/web/photo-pet-cutout.js")),
    ("web/photo-pet-install.js", include_bytes!("../../coopanion-runtime/web/photo-pet-install.js")),
    ("web/photo-pet-maker.css", include_bytes!("../../coopanion-runtime/web/photo-pet-maker.css")),
    ("web/photo-pet-maker.js", include_bytes!("../../coopanion-runtime/web/photo-pet-maker.js")),
    ("web/kit/body.js", include_bytes!("../../coopanion-runtime/web/kit/body.js")),
    ("web/raster-gait.js", include_bytes!("../../coopanion-runtime/web/raster-gait.js")),
    ("web/ruian-wolf/pet_sleepy.png", include_bytes!("../../coopanion-runtime/web/ruian-wolf/pet-sleepy-crest.png")),
    ("web/ruian-wolf/pet_idle.png", include_bytes!("../../coopanion-runtime/web/ruian-wolf/pet-idle-crest.png")),
    ("web/ruian-wolf/pet_drinking.png", include_bytes!("../../coopanion-runtime/web/ruian-wolf/pet-drinking-crest.png")),
    ("web/ruian-wolf/pet_alert.png", include_bytes!("../../coopanion-runtime/web/ruian-wolf/pet-alert-crest.png")),
    ("host/electron-main.cjs", include_bytes!("../../coopanion-runtime/host/electron-main.cjs")),
    ("host/island.cjs", include_bytes!("../../coopanion-runtime/host/island.cjs")),
    ("web/pet-app.js", include_bytes!("../../coopanion-runtime/web/pet-app.js")),
    ("web/native-dock.js", include_bytes!("../../coopanion-runtime/web/native-dock.js")),
    ("web/dock-ink.js", include_bytes!("../../coopanion-runtime/web/dock-ink.js")),
    ("web/island.js", include_bytes!("../../coopanion-runtime/web/island.js")),
    ("web/pet.css", include_bytes!("../../coopanion-runtime/web/pet.css")),
    ("src/packs.ts", include_bytes!("../../coopanion-runtime/src/packs.ts")),
    ("src/server.ts", include_bytes!("../../coopanion-runtime/src/server.ts")),
    ("web/ruian-wolf/island-actions.json", include_bytes!("../../coopanion-runtime/web/ruian-wolf/island-actions.json")),
    ("web/ruian-wolf/figure.js", include_bytes!("../../coopanion-runtime/web/ruian-wolf/figure.js")),
    ("web/ruian-wolf/figure.json", include_bytes!("../../coopanion-runtime/web/ruian-wolf/figure.json")),
    ("web/ruian-wolf/wolf-motion.js", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-motion.js")),
    ("web/ruian-wolf/ASSET-PROVENANCE.md", include_bytes!("../../coopanion-runtime/web/ruian-wolf/ASSET-PROVENANCE.md")),
    ("web/ruian-wolf/wolf-angry.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-angry.webp")),
    ("web/ruian-wolf/wolf-approval.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-approval.webp")),
    ("web/ruian-wolf/wolf-bell.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-bell.webp")),
    ("web/ruian-wolf/wolf-blink.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-blink.webp")),
    ("web/ruian-wolf/wolf-bluetooth.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-bluetooth.webp")),
    ("web/ruian-wolf/wolf-bow.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-bow.webp")),
    ("web/ruian-wolf/wolf-brace.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-brace.webp")),
    ("web/ruian-wolf/wolf-break.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-break.webp")),
    ("web/ruian-wolf/wolf-brightness.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-brightness.webp")),
    ("web/ruian-wolf/wolf-calendar.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-calendar.webp")),
    ("web/ruian-wolf/wolf-call.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-call.webp")),
    ("web/ruian-wolf/wolf-celebrate.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-celebrate.webp")),
    ("web/ruian-wolf/wolf-charge.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-charge.webp")),
    ("web/ruian-wolf/wolf-confused.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-confused.webp")),
    ("web/ruian-wolf/wolf-cry.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-cry.webp")),
    ("web/ruian-wolf/wolf-dance-a.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-dance-a.webp")),
    ("web/ruian-wolf/wolf-dance-b.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-dance-b.webp")),
    ("web/ruian-wolf/wolf-dangle.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-dangle.webp")),
    ("web/ruian-wolf/wolf-determined.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-determined.webp")),
    ("web/ruian-wolf/wolf-dizzy.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-dizzy.webp")),
    ("web/ruian-wolf/wolf-download.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-download.webp")),
    ("web/ruian-wolf/wolf-earbud.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-earbud.webp")),
    ("web/ruian-wolf/wolf-excited.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-excited.webp")),
    ("web/ruian-wolf/wolf-fall.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-fall.webp")),
    ("web/ruian-wolf/wolf-finish.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-finish.webp")),
    ("web/ruian-wolf/wolf-flight.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-flight.webp")),
    ("web/ruian-wolf/wolf-flustered.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-flustered.webp")),
    ("web/ruian-wolf/wolf-focus.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-focus.webp")),
    ("web/ruian-wolf/wolf-grab.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-grab.webp")),
    ("web/ruian-wolf/wolf-happy-alt.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-happy-alt.webp")),
    ("web/ruian-wolf/wolf-happy.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-happy.webp")),
    ("web/ruian-wolf/wolf-hungry.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-hungry.webp")),
    ("web/ruian-wolf/wolf-hydrated.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-hydrated.webp")),
    ("web/ruian-wolf/wolf-keyboard.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-keyboard.webp")),
    ("web/ruian-wolf/wolf-land.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-land.webp")),
    ("web/ruian-wolf/wolf-listen.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-listen.webp")),
    ("web/ruian-wolf/wolf-love.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-love.webp")),
    ("web/ruian-wolf/wolf-low-power.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-low-power.webp")),
    ("web/ruian-wolf/wolf-mail.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-mail.webp")),
    ("web/ruian-wolf/wolf-mic.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-mic.webp")),
    ("web/ruian-wolf/wolf-morning.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-morning.webp")),
    ("web/ruian-wolf/wolf-music-pause.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-music-pause.webp")),
    ("web/ruian-wolf/wolf-music.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-music.webp")),
    ("web/ruian-wolf/wolf-mute.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-mute.webp")),
    ("web/ruian-wolf/wolf-offline.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-offline.webp")),
    ("web/ruian-wolf/wolf-pat.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-pat.webp")),
    ("web/ruian-wolf/wolf-peek.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-peek.webp")),
    ("web/ruian-wolf/wolf-pout.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-pout.webp")),
    ("web/ruian-wolf/wolf-read.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-read.webp")),
    ("web/ruian-wolf/wolf-reject.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-reject.webp")),
    ("web/ruian-wolf/wolf-reminder.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-reminder.webp")),
    ("web/ruian-wolf/wolf-run-a.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-run-a.webp")),
    ("web/ruian-wolf/wolf-run-b.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-run-b.webp")),
    ("web/ruian-wolf/wolf-sad.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-sad.webp")),
    ("web/ruian-wolf/wolf-salute.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-salute.webp")),
    ("web/ruian-wolf/wolf-scared.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-scared.webp")),
    ("web/ruian-wolf/wolf-search.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-search.webp")),
    ("web/ruian-wolf/wolf-shiver.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-shiver.webp")),
    ("web/ruian-wolf/wolf-shy.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-shy.webp")),
    ("web/ruian-wolf/wolf-singing.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-singing.webp")),
    ("web/ruian-wolf/wolf-sit.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-sit.webp")),
    ("web/ruian-wolf/wolf-sleepy.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-sleepy.webp")),
    ("web/ruian-wolf/wolf-smug.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-smug.webp")),
    ("web/ruian-wolf/wolf-snack.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-snack.webp")),
    ("web/ruian-wolf/wolf-snooze.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-snooze.webp")),
    ("web/ruian-wolf/wolf-step-a.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-step-a.webp")),
    ("web/ruian-wolf/wolf-step-b.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-step-b.webp")),
    ("web/ruian-wolf/wolf-stretch.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-stretch.webp")),
    ("web/ruian-wolf/wolf-success.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-success.webp")),
    ("web/ruian-wolf/wolf-swing.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-swing.webp")),
    ("web/ruian-wolf/wolf-talk-open.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-talk-open.webp")),
    ("web/ruian-wolf/wolf-talk.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-talk.webp")),
    ("web/ruian-wolf/wolf-task.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-task.webp")),
    ("web/ruian-wolf/wolf-think.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-think.webp")),
    ("web/ruian-wolf/wolf-timer.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-timer.webp")),
    ("web/ruian-wolf/wolf-upload.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-upload.webp")),
    ("web/ruian-wolf/wolf-video.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-video.webp")),
    ("web/ruian-wolf/wolf-volume.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-volume.webp")),
    ("web/ruian-wolf/wolf-water.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-water.webp")),
    ("web/ruian-wolf/wolf-wifi.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-wifi.webp")),
    ("web/ruian-wolf/wolf-wink.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-wink.webp")),
    ("web/ruian-wolf/wolf-worried.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-worried.webp")),
    ("web/ruian-wolf/wolf-write.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-write.webp")),
    ("web/ruian-wolf/wolf-yawn.webp", include_bytes!("../../coopanion-runtime/web/ruian-wolf/wolf-yawn.webp")),
    ("web/yyq/figure.js", include_bytes!("../../coopanion-runtime/web/yyq/figure.js")),
    ("web/yyq/figure.json", include_bytes!("../../coopanion-runtime/web/yyq/figure.json")),
    ("web/yyq/poses/crossed.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/crossed.webp")),
    ("web/yyq/poses/crouch.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/crouch.webp")),
    ("web/yyq/poses/idle.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/idle.webp")),
    ("web/yyq/poses/jump.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/jump.webp")),
    ("web/yyq/poses/peace.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/peace.webp")),
    ("web/yyq/poses/read.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/read.webp")),
    ("web/yyq/poses/run.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/run.webp")),
    ("web/yyq/poses/salute.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/salute.webp")),
    ("web/yyq/poses/sleep.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/sleep.webp")),
    ("web/yyq/poses/toss.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/toss.webp")),
    ("web/yyq/poses/water.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/water.webp")),
    ("web/yyq/poses/wave.webp", include_bytes!("../../coopanion-runtime/web/yyq/poses/wave.webp")),
    ("web/lxk/README.txt", include_bytes!("../../coopanion-runtime/web/lxk/README.txt")),
    ("web/lxk/figure.js", include_bytes!("../../coopanion-runtime/web/lxk/figure.js")),
    ("web/lxk/figure.json", include_bytes!("../../coopanion-runtime/web/lxk/figure.json")),
    ("web/lxk/poses/alert.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/alert.webp")),
    ("web/lxk/poses/cheer.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/cheer.webp")),
    ("web/lxk/poses/crossed.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/crossed.webp")),
    ("web/lxk/poses/crouch.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/crouch.webp")),
    ("web/lxk/poses/dangle.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/dangle.webp")),
    ("web/lxk/poses/idle.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/idle.webp")),
    ("web/lxk/poses/jump.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/jump.webp")),
    ("web/lxk/poses/land.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/land.webp")),
    ("web/lxk/poses/laugh.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/laugh.webp")),
    ("web/lxk/poses/listen.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/listen.webp")),
    ("web/lxk/poses/peace.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/peace.webp")),
    ("web/lxk/poses/read.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/read.webp")),
    ("web/lxk/poses/rhythm.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/rhythm.webp")),
    ("web/lxk/poses/sad.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/sad.webp")),
    ("web/lxk/poses/sit.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/sit.webp")),
    ("web/lxk/poses/sleep.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/sleep.webp")),
    ("web/lxk/poses/speak.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/speak.webp")),
    ("web/lxk/poses/think.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/think.webp")),
    ("web/lxk/poses/thumbs.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/thumbs.webp")),
    ("web/lxk/poses/toss.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/toss.webp")),
    ("web/lxk/poses/walk-a.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/walk-a.webp")),
    ("web/lxk/poses/walk-b.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/walk-b.webp")),
    ("web/lxk/poses/water.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/water.webp")),
    ("web/lxk/poses/wave.webp", include_bytes!("../../coopanion-runtime/web/lxk/poses/wave.webp")),
];
pub(super) fn guard() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    INSTALL.try_lock().map_err(|_| "Desktop pet update in progress".into())
}
pub(super) fn pinned_legacy_0972(tree: &str) -> bool {
    matches!(tree, NATIVE_TREE_0972 | PET_TREE_0972)
}
pub(super) fn cooperative_tree(tree: &str) -> bool {
    matches!(tree, NATIVE_TREE | PET_TREE | NATIVE_TREE_0974 | PET_TREE_0974)
}

fn apply_native(root: &Path) -> Result<(), &'static str> {
    if !directory(root) { return Err("checksum"); }
    let source = portable_tree(root).map_err(|_| "checksum")?;
    if !is_patch_source(&source) {
        return Err("checksum");
    }
    let supervisor = root.join("resources/app/app");
    fs::write(supervisor.join("main.cjs"), include_bytes!("../../coopanion-runtime/host/managed-main.cjs")).map_err(disk_error)?;
    fs::write(supervisor.join("core-host.cjs"), include_bytes!("../../coopanion-runtime/host/managed-core-host.cjs")).map_err(disk_error)?;
    let module = root.join("resources/app/node_modules/cortico-world-desktop-pet");
    fs::create_dir_all(module.join("web/lxk/poses")).map_err(disk_error)?;
    fs::create_dir_all(module.join("web/yyq/poses")).map_err(disk_error)?;
    for dir in ["web/photo-cutout","web/photo-pet-bodies"] { fs::create_dir_all(module.join(dir)).map_err(disk_error)?; }
    for &(relative, bytes) in PATCHES {
        fs::write(module.join(relative), bytes).map_err(disk_error)?;
    }
    let expected = if matches!(source.as_str(), PET_TREE_PRE_LXK | PET_TREE_PRE_BADGE | PET_TREE_PRE_YYQ | PET_TREE_0970 | PET_TREE_0971 | PET_TREE_0972 | PET_TREE_0974) { PET_TREE } else { NATIVE_TREE };
    if !portable_tree(root).is_ok_and(|tree| tree == expected) {
        return Err("checksum");
    }
    Ok(())
}
fn current_tree(path: &Path) -> Result<Option<String>, &'static str> {
    if !is_existing(path) { return Ok(None); }
    if !directory(path) { return Err("existing-invalid"); }
    portable_tree(path).map(Some).map_err(|_| "existing-invalid")
}
fn status_of(path: &Path) -> &'static str {
    match current_tree(path) {
        Ok(Some(tree)) if tree == NATIVE_TREE || tree == PET_TREE => "present",
        Ok(Some(tree)) if needs_update(&tree) => "update",
        Ok(None) => "missing",
        _ => "invalid",
    }
}
fn settled_status_of(path: &Path) -> Result<String, &'static str> {
    // Windows may reject renaming a directory while another task inventories
    // its descendants. Read status only after any provision/swap has ended.
    let _guard = RUNTIME_SWAP.lock().map_err(|_| "busy")?;
    Ok(status_of(path).to_owned())
}
pub(super) fn needs_update(tree: &str) -> bool {
    is_patch_source(tree) || tree == super::LEGACY_COO_TREE_SHA256
}
fn is_patch_source(tree: &str) -> bool {
    matches!(tree, PACKAGE_TREE | NATIVE_TREE_0974 | PET_TREE_0974 | NATIVE_TREE_0972 | PET_TREE_0972 | NATIVE_TREE_0971 | PET_TREE_0971 | NATIVE_TREE_0970 | PET_TREE_0970 | NATIVE_TREE_PRE_YYQ | PET_TREE_PRE_YYQ | NATIVE_TREE_PRE_BADGE | PET_TREE_PRE_BADGE | NATIVE_TREE_PRE_LXK | PET_TREE_PRE_LXK | PREVIOUS_NATIVE_TREE | NATIVE_TREE_0962 | NATIVE_TREE_0961)
}
fn disk_error(e: io::Error) -> &'static str {
    match e.raw_os_error() {
        Some(39 | 112) => "disk-space",
        #[cfg(windows)]
        Some(32 | 33) => "pet-files-in-use",
        _ => "disk",
    }
}
fn rename_runtime(from: &Path, to: &Path) -> Result<(), &'static str> {
    // Windows can release a process handle before the executable's directory
    // is unlocked. Wait briefly; do not kill an independently installed pet.
    #[cfg(windows)]
    for delay in [75, 150, 300, 600, 1200] {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(e) if matches!(e.raw_os_error(), Some(5 | 32 | 33)) => {
                std::thread::sleep(Duration::from_millis(delay));
            }
            Err(e) => return Err(disk_error(e)),
        }
    }
    fs::rename(from, to).map_err(|e| {
        #[cfg(windows)]
        if matches!(e.raw_os_error(), Some(5 | 32 | 33)) { return "pet-files-in-use"; }
        disk_error(e)
    })
}
#[cfg(windows)]
fn ensure_space(path: &Path, copy: Option<&Path>) -> Result<(), &'static str> {
    use windows::{core::HSTRING, Win32::Storage::FileSystem::GetDiskFreeSpaceExW};
    let mut free = 0_u64;
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(path.as_os_str()), Some(&mut free), None, None) }
        .map_err(|_| "disk")?;
    // A verified predecessor is already uncompressed. Reserve its actual
    // tree size plus headroom, not the archive parser's worst-case limit.
    let estimate = if let Some(source) = copy {
        let mut files = Vec::new();
        let mut budget = super::TreeBudget::default();
        super::inventory(source, source, &mut files, &mut budget).map_err(|_| "disk")?;
        budget.bytes
    } else {
        MAX_EXPANDED + PACKAGE_BYTES
    };
    let need = estimate + 64 * 1024 * 1024;
    if free < need { Err("disk-space") } else { Ok(()) }
}
#[cfg(not(windows))]
fn ensure_space(_path: &Path, _copy: Option<&Path>) -> Result<(), &'static str> { Err("unavailable") }
fn install_native(staged: &Path, target: &Path, backup: &Path, old: bool) -> Result<(), &'static str> {
    let _swap = RUNTIME_SWAP.lock().map_err(|_| "busy")?;
    if !old {
        if is_existing(target) { return Err("existing-invalid"); }
        return fs::rename(staged, target).map_err(disk_error);
    }
    if is_existing(backup) { return Err("existing-invalid"); }
    rename_runtime(target, backup)?;
    if let Err(error) = rename_runtime(staged, target) {
        rename_runtime(backup, target).map_err(|_| "existing-invalid")?;
        return Err(error);
    }
    // Only the previous authenticated runtime; no user profile data is deleted.
    if current_tree(backup).is_ok_and(|tree| tree.is_some_and(|t| needs_update(&t))) {
        let _ = fs::remove_dir_all(backup);
    }
    Ok(())
}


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
    !matches!(fs::symlink_metadata(path), Err(e) if e.kind() == io::ErrorKind::NotFound)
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

fn fetch(app: &tauri::AppHandle, out: &Path) -> Result<(), &'static str> {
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
            let _ = app.emit("coopanion://install-progress", percent);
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
    for entry in fs::read_dir(src).map_err(disk_error)? {
        budget.entries += 1;
        if budget.entries > MAX_ENTRIES {
            return Err("unsupported-local");
        }
        let entry = entry.map_err(disk_error)?;
        let file = entry.path();
        let meta = fs::symlink_metadata(&file).map_err(disk_error)?;
        if linked(&meta) {
            return Err("unsupported-local");
        }
        let next = dest.join(entry.file_name());
        if meta.is_dir() {
            fs::create_dir(&next).map_err(disk_error)?;
            copy_verified_tree(&file, &next, depth + 1, budget)?;
        } else if meta.is_file() {
            let size = meta.len();
            budget.bytes = budget
                .bytes
                .checked_add(size)
                .filter(|v| *v <= MAX_EXPANDED)
                .ok_or("unsupported-local")?;
            let mut from = File::open(file)
                .map_err(disk_error)?
                .take(size.saturating_add(1));
            let mut to = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(next)
                .map_err(disk_error)?;
            if io::copy(&mut from, &mut to).map_err(disk_error)? != size {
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
        || (!matches!(action.as_str(), "market-status" | "pet-preflight") && !verified_plugin(&app))
    {
        return Err("unavailable".into());
    }
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "disk")?
        .join("coopanion");
    if action == "pet-preflight" {
        if app.state::<crate::settings::Settings>().community_plugins_restricted() {
            return Err("restricted".into());
        }
        return tauri::async_runtime::spawn_blocking(move || {
            if super::local::standalone_is_open(&root) {
                Err("standalone-running".to_owned())
            } else {
                Ok("ready".to_owned())
            }
        }).await.map_err(|_| "busy".to_owned())?;
    }
    if matches!(action.as_str(), "local-status" | "local-link" | "local-choose" | "local-unlink") {
        let chosen = if action == "local-choose" {
            let list = crate::file_picker::pick_paths(window.clone(), true)
                .await
                .map_err(|_| "disk")?;
            if list.is_empty() {
                return Ok("cancelled".into());
            }
            if list.len() != 1 {
                return Err("unsupported-local".into());
            }
            list.into_iter().next()
        } else {
            None
        };
        return tauri::async_runtime::spawn_blocking(move || super::local::action(&root, &action, chosen.as_deref()))
            .await
            .map_err(|_| "disk".to_string())?
            .map_err(str::to_owned);
    }
    option_env!("ISLAND_COOPANION_TREE_SHA256")
        .filter(|hash| *hash == NATIVE_TREE)
        .ok_or("unavailable")?;
    let target = root.join("portable");
    let src = match action.as_str() {
        "market-status" | "status" => {
            return tauri::async_runtime::spawn_blocking(move || settled_status_of(&target))
                .await.map_err(|_| "disk".to_owned())?.map_err(str::to_owned);
        }
        "install" | "pet-install" | "update" => None,
        "reuse" => {
            let chosen = crate::file_picker::pick_paths(window.clone(), true)
                .await.map_err(|_| "disk")?;
            if chosen.is_empty() { return Ok("cancelled".into()); }
            if chosen.len() != 1 { return Err("unsupported-local".into()); }
            chosen.into_iter().next()
        }
        _ => return Err("unavailable".into()),
    };
    provision_runtime(app, root, action, src, false).await
}

pub(super) fn automatic_allowed(app: &tauri::AppHandle) -> bool {
    let changes = app.state::<crate::settings::Settings>();
    cfg!(all(target_os = "windows", target_arch = "x86_64"))
        && changes.get("plugins.automaticChecks").as_ref().and_then(serde_json::Value::as_bool) != Some(false)
        && verified_plugin(app)
        && super::enabled(app)
        && option_env!("ISLAND_COOPANION_TREE_SHA256") == Some(NATIVE_TREE)
}

/// Version pin driven; skip rather than install missing, legacy or unknown
/// trees during a host upgrade. No network and no renderer privileges needed.
pub(super) async fn auto_update(app: tauri::AppHandle) -> Result<(), String> {
    if !automatic_allowed(&app)
    {
        return Ok(());
    }
    let root = app.path().app_local_data_dir().map_err(|_| "disk")?.join("coopanion");
    let result = provision_runtime(app.clone(), root.clone(), "update".into(), None, true).await;
    if result.as_ref().err().map(String::as_str) == Some(LEGACY_HELD) {
        watch_legacy_release(app, root);
    }
    result.map(|_| ())
}

/// Legacy packages do not understand the cooperative request. Watch only
/// the exact managed runtime already found locked; never signal any process.
fn watch_legacy_release(app: tauri::AppHandle, root: PathBuf) {
    use std::sync::atomic::Ordering;
    if LEGACY_WATCH_ACTIVE.swap(true, Ordering::AcqRel) {
        return;
    }
    struct WatchSlot;
    impl Drop for WatchSlot {
        fn drop(&mut self) {
            LEGACY_WATCH_ACTIVE.store(false, Ordering::Release);
        }
    }
    tauri::async_runtime::spawn(async move {
        let _slot = WatchSlot;
        let target = root.join("portable");
        for _ in 0..120 {
            tokio::time::sleep(Duration::from_secs(1)).await;
            if !automatic_allowed(&app) {
                return;
            }
            let path = target.clone();
            let check = tauri::async_runtime::spawn_blocking(move || super::managed_executable_open(&path)).await;
            if !matches!(check, Ok(false)) {
                continue;
            }
            // The normal swap re-verifies package bytes and rechecks process
            // locks under INSTALL; no snapshot state or profile is rewritten.
            let result = provision_runtime(app.clone(), root.clone(), "update".into(), None, true).await;
            match result.as_ref().err().map(String::as_str) {
                Some("busy" | LEGACY_HELD) => {}
                _ => return,
            }
        }
    });
}

async fn provision_runtime(
    app: tauri::AppHandle,
    root: PathBuf,
    action: String,
    src: Option<PathBuf>,
    automatic: bool,
) -> Result<String, String> {
    let target = root.join("portable");
    let resume = app.clone();
    let change = app.clone();
    let updating = action == "update";
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<String, &'static str> {
        let _guard = INSTALL.try_lock().map_err(|_| "busy")?;
        let existing = current_tree(&target)?;
        if automatic && !automatic_allowed(&app) {
            return Ok("skipped".into());
        }
        // If the bridge's first start lost INSTALL.try_lock(), release the lock
        // and resume the current verified runtime. The .74 cooperative trees
        // are not current: they must actually stage and install the photo work.
        if matches!(existing.as_deref(), Some(NATIVE_TREE | PET_TREE)) { return Ok("present".into()); }
        if automatic && !existing.as_deref().is_some_and(is_patch_source) {
            return Ok("skipped".into());
        }
        if existing.as_deref().is_some_and(|t| !needs_update(t)) { return Err("existing-invalid"); }
        if existing.is_some() != (action == "update") { return Err("existing-invalid"); }
        if existing.as_deref().is_some_and(pinned_legacy_0972) && super::managed_executable_open(&target) {
            return Err(LEGACY_HELD);
        }
        fs::create_dir_all(&root).map_err(disk_error)?;
        if !directory(&root) { return Err("disk"); }
        let backup = root.join("portable.previous");
        if is_existing(&backup) { return Err("existing-invalid"); }
        // A caller-supplied folder needs an independent fingerprint. The in-place
        // predecessor was already checked above; the staged copy will be checked
        // again before any trusted bytes replace it.
        let selected_tree = if let Some(path) = src.as_deref() {
            let tree = current_tree(path).map_err(|_| "unsupported-local")?;
            if !tree.as_deref().is_some_and(|h| is_patch_source(h) || matches!(h, NATIVE_TREE | PET_TREE)) {
                return Err("unsupported-local");
            }
            tree
        } else {
            None
        };
        let copy = src.as_deref().or_else(|| existing.as_deref().is_some_and(is_patch_source).then_some(target.as_path()));
        ensure_space(&root, copy)?;
        let stage = tempfile::Builder::new().prefix(".companion-").tempdir_in(&root).map_err(disk_error)?;
        let staged = stage.path().join("portable");
        fs::create_dir(&staged).map_err(disk_error)?;
        let updating = existing.is_some();
        // Existing manual updates retain their established stop-before-copy
        // behavior. Automatic updates stage first, reducing the interruption
        // and never stopping a healthy pet for an incomplete/invalid stage.
        if updating && !automatic { super::stop_for_provision(&app)?; }
        if let Some(copy) = copy {
            if staged.starts_with(copy) { return Err("unsupported-local"); }
            copy_verified_tree(copy, &staged, 0, &mut super::TreeBudget::default())?;
        } else {
            let zip = stage.path().join("sidecar.zip");
            fetch(&app, &zip)?;
            unpack(&zip, &staged)?;
        }
        if let Some(expected @ (NATIVE_TREE | PET_TREE)) = selected_tree.as_deref() {
            if !portable_tree(&staged).is_ok_and(|tree| tree == expected) {
                return Err("checksum");
            }
        } else {
            // The patch validates both the official source and the exact result.
            apply_native(&staged)?;
            if action == "pet-install" {
                // Seed only newly created profiles. Never read or modify an existing profile.
                let seed = staged.join("resources/app/core/seed.ts");
                let source = fs::read_to_string(&seed).map_err(disk_error)?;
                let wolf = source.replacen(
                    "'desktop-pet': { cua: { permission: CUA_ASK } }",
                    "'desktop-pet': { skin: { figure: 'ruian-wolf', scheme: 'default' }, cua: { permission: CUA_ASK } }",
                    1,
                );
                fs::write(seed, wolf).map_err(disk_error)?;
                if !portable_tree(&staged).is_ok_and(|tree| tree == PET_TREE) {
                    return Err("checksum");
                }
            }
        }
        if !staged.join("Coopanion.exe").is_file() { return Err("checksum"); }
        if updating && automatic {
            if !automatic_allowed(&app) {
                return Ok("skipped".into());
            }
            super::stop_for_provision(&app)?;
        }
        // A process outside Island's worker must never be forcibly stopped or
        // have its verified runtime replaced underneath it.
        if updating && super::managed_executable_open(&target) {
            return Err("standalone-running");
        }
        install_native(&staged, &target, &backup, updating)?;
        Ok(if updating { "updated" } else { "installed" }.into())
    }).await.map_err(|_| "disk".to_string())?.map_err(str::to_owned);
    // Start only after the atomic swap's lock is released. This must complete
    // even when Settings closed or the verified old tree was rolled back.
    if updating && !matches!(result.as_deref(), Ok("skipped")) {
        let _ = tauri::async_runtime::spawn_blocking(move || super::resume_after_provision(&resume)).await;
    }
    if matches!(result.as_deref(), Ok("updated")) {
        let _ = change.emit("coopanion://component-updated", ());
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn legacy_recovery_only_classifies_the_exact_two_0972_trees() {
        assert!(pinned_legacy_0972(NATIVE_TREE_0972));
        assert!(pinned_legacy_0972(PET_TREE_0972));
        for other in [PACKAGE_TREE, NATIVE_TREE, PET_TREE, NATIVE_TREE_0971, PET_TREE_0971, "unverified"] {
            assert!(!pinned_legacy_0972(other));
        }
    }

    #[test]
    fn status_inventory_waits_for_the_swap() {
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("portable");
        let guard = RUNTIME_SWAP.lock().unwrap();
        let (began, ready) = std::sync::mpsc::channel();
        let (checked, result) = std::sync::mpsc::channel();
        let thread = std::thread::spawn(move || {
            began.send(()).unwrap();
            checked.send(settled_status_of(&target)).unwrap();
        });
        ready.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(result.recv_timeout(Duration::from_millis(35)), Err(std::sync::mpsc::RecvTimeoutError::Timeout));
        drop(guard);
        assert_eq!(result.recv_timeout(Duration::from_secs(2)).unwrap(), Ok("missing".to_owned()));
        thread.join().unwrap();
    }
    #[test]
    fn failed_swap_restores_old_runtime_without_touching_profile() {
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("portable");
        let backup = root.path().join("portable.previous");
        let staged = root.path().join("missing");
        let profile = root.path().join("personal-profile-marker");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("keep.txt"), "old runtime").unwrap();
        fs::write(&profile, "old profile").unwrap();
        assert!(install_native(&staged, &target, &backup, true).is_err());
        assert!(!backup.exists());
        assert_eq!(fs::read_to_string(target.join("keep.txt")).unwrap(), "old runtime");
        assert_eq!(fs::read_to_string(profile).unwrap(), "old profile");
    }

    #[test]
    fn unverified_base_cannot_be_patched() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(apply_native(root.path()), Err("checksum"));
    }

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
    fn real_previous_native_runtime_when_supplied() {
        assert!(is_patch_source(PREVIOUS_NATIVE_TREE));
        assert!(needs_update(PREVIOUS_NATIVE_TREE));
        assert!(needs_update(NATIVE_TREE_0962));
        assert!(needs_update(NATIVE_TREE_0961));
        assert!(!is_patch_source(NATIVE_TREE));
        let Ok(src) = std::env::var("ISLAND_COOPANION_TEST_PREVIOUS_NATIVE") else {
            return;
        };
        let root = tempfile::tempdir().unwrap();
        let staged = root.path().join("staged");
        fs::create_dir(&staged).unwrap();
        let previous = Path::new(&src);
        assert!(matches!(portable_tree(previous).unwrap().as_str(), PREVIOUS_NATIVE_TREE | NATIVE_TREE_0962 | NATIVE_TREE_0961));
        assert_eq!(status_of(previous), "update");
        copy_verified_tree(previous, &staged, 0, &mut super::super::TreeBudget::default())
            .expect("copy the trusted previously installed native runtime without a download");
        apply_native(&staged).expect("apply the small renderer and bridge changes offline");
        assert_eq!(status_of(&staged), "present");
        assert_eq!(status_of(previous), "update");
    }

    #[test]
    fn real_starry_wolf_archive_when_supplied() {
        let Ok(src) = std::env::var("ISLAND_COOPANION_TEST_ZIP") else {
            return;
        };
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("portable");
        let staged = root.path().join("staged");
        let backup = root.path().join("portable.previous");
        let profile = root.path().join("user profile");
        fs::create_dir(&target).unwrap();
        fs::create_dir(&staged).unwrap();
        fs::write(&profile, "preserved test profile").unwrap();
        unpack(Path::new(&src), &target).expect("match the genuine public archive layout");
        assert_eq!(portable_tree(&target).unwrap(), PACKAGE_TREE);
        assert_eq!(status_of(&target), "update");
        copy_verified_tree(&target, &staged, 0, &mut super::super::TreeBudget::default()).expect("copy the verified predecessor offline");
        apply_native(&staged).expect("reproduce the exact new runtime from the official archive");
        assert_eq!(portable_tree(&staged).unwrap(), NATIVE_TREE);
        install_native(&staged, &target, &backup, true).expect("install via the real atomic swap");
        assert_eq!(status_of(&target), "present");
        assert_eq!(fs::read_to_string(profile).unwrap(), "preserved test profile");
    }
}
