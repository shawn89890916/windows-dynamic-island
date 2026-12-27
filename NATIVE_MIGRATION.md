# Native renderer migration

## Safety and baseline

- Development source: the official `v0.9.85` release content, merged into the isolated `feature/rust-native` worktree while preserving its native-only files and local changes. The official v0.9.85 release already exists and does not contain this migration.
- The stable branch, release assets, and user profile are not changed by this work.
- See [performance baseline](PERFORMANCE_BASELINE.md) for measured host facts and unavailable application measurements. A Codex rollout JSONL file is 1,095,864,443 bytes. Its contents were not read during this audit.
- The initial scanner change replaces unbounded `read_to_end` with bounded 64 KiB reads, an 8 MiB per-scan cap, a 2 MiB per-file cap, and an 8 MiB per-record limit. An oversized record is discarded through its newline while later records remain readable. Three Rust regression tests cover split writes, an oversized record, and the per-pass byte budget. These root-crate tests have not yet been linked on this host because Microsoft C++ Build Tools and the Windows SDK are absent. Repository GitHub Actions are disabled, so remote CI cannot currently run.
- The isolated `native-core` package owns the projected `NativeFrame` type and a revisioned, deduplicating `ProviderStateStore`. A bounded one-slot subscription coalesces bursts and lets consumers read the newest snapshot without polling or unbounded queued renders. It is not wired through the stable Hub or native preview yet. Core tests pass with Rust 1.98.1, and the standalone Win32 preview passes Clippy, tests and a GNU-target Windows build. This verifies the separate crate boundary and binary build, not stable-app integration.
- The same core package now contains a pure placement function for a monitor-specific native window rectangle, including DPI conversion, Dynamic Island anchors, attached-Notch centering and screen-bound clamping. The Win32 proof consumes it for its centered primary-monitor window. Production settings, Notch rendering and multi-monitor enumeration are not yet wired to it.
- A short native runtime smoke test with the activity fixture confirmed a live top-level window handle and title. The observed WebView2 process count was 0 before and after. This only validates the isolated preview process; it is not a full app process-tree or long-running measurement.
- The default backend passed a Windows GNU check with a temporary manifest excluding the optional Pet dependencies. The missing crates were subsequently fetched against the restored lockfile. Windows MSVC packaging and upgrade validation remain outstanding.

## Phase 1 proof of concept

The standalone `native-preview` Cargo package builds a Win32-only process that uses `native-core`, `serde_json` and the existing windows-rs power API. No dependency brings in Tauri or WebView. It does not call `dynamic_island_lib::run`, create a Tauri app, or instantiate a WebView. It accepts either a compact frame or a projection matching the existing `activities` and `music` Provider JSON shapes, opens a transparent, non-activating topmost window, and paints a compact capsule. The example uses the existing activities schema. With no argument the preview uses the same battery reader as the activity Provider. The window handles Windows power changes and automatic resume without a polling worker. A snapshot argument selects deterministic fixture mode. Example invocation from the repository root:

```powershell
cargo run --manifest-path native-preview/Cargo.toml -- examples/native-frame.json
```

This is an engineering spike, not the production renderer. It uses Win32/GDI for a minimal shape and text proof, has a live battery source only, does not implement Notch or current multi-task behavior, and does not yet meet the visual-parity acceptance bar. The process started and exposed a native window handle, but the desktop capture interface did not enumerate that window, so visual screenshot acceptance remains pending. It is a separate package and is absent from regular application builds. It must not be used to replace the stable application.

## Migration gates

1. Grow the shared `native-core` contract into a projection of Provider state and verify it against real Provider outputs. Refactor Provider services away from direct `AppHandle` access before attempting a native-only registry.
2. Replace the GDI spike with Direct2D/DirectWrite and native composition. Capture side-by-side reference images before changing the renderer.
3. Add a native window-host executable path that starts the current Rust Provider registry without Tauri or WebView creation. Prove absence of WebView2 processes through process tracing, not by hiding windows.
4. Implement the folded Dynamic Island, then Notch, side islands and system monitor bubble. Keep the existing UI path selectable until parity is accepted.
5. Port animations and interactions behind a shared state model. Do not migrate settings or plugins until their contract and resource behavior are tested.
6. Migrate each module and plugin class independently with feature, UI, animation, resource, and persistence comparisons.
7. Remove Tauri/WebView only after startup, settings, plugin, update, accessibility, and compatibility gates are satisfied.

The next release number is v0.9.86 because v0.9.85 is already occupied by the current official release. The experimental branch is not ready for a formal release or automatic upgrade. The stable v0.9.85 release remains unchanged until the full native migration passes its functional, visual, resource, long-running, plugin and migration acceptance gates.

## Windows development checks

Run scripts/test-native-gnu.ps1 under PowerShell 7 with the GNU Windows toolchain and windres on PATH. The standard MSVC checks still apply before release.

The standalone native-preview executable accepts --notch, --left or --right, --width=230, --height=22, --offset=14 and --monitor=-1250,100. A monitor is selected by a point in physical desktop coordinates. Width, height and top offset are logical pixels. A Notch adds two ear widths and ignores horizontal anchors and offset. Use --system-monitor for the live CPU ring and memory dot. A snapshot path disables live inputs. Right-click the test window to close it.

The isolated --avoidance option subscribes to mouse input only for the lifetime of that test window. It uses the default 500 ms recovery time and has no access to the installed profile.
