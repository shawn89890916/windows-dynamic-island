# Native renderer migration

## Safety and baseline

- Development base: the `v0.9.84` release tree (`6379ab1e064a52ed107a3018969cd64bfb80ff7e`). Work is isolated on `feature/rust-native`.
- The stable branch, release assets, and user profile are not changed by this work.
- See [performance baseline](PERFORMANCE_BASELINE.md) for measured host facts and unavailable application measurements. A Codex rollout JSONL file is 1,095,864,443 bytes. Its contents were not read during this audit.
- The initial scanner change replaces unbounded `read_to_end` with bounded 64 KiB reads, an 8 MiB per-scan cap, a 2 MiB per-file cap, and an 8 MiB per-record limit. An oversized record is discarded through its newline while later records remain readable. Three Rust regression tests cover split writes, an oversized record, and the per-pass byte budget. These root-crate tests have not yet been linked on this host because Microsoft C++ Build Tools and the Windows SDK are absent. Repository GitHub Actions are disabled, so remote CI cannot currently run.
- The isolated `native-core` package now owns the projected `NativeFrame` type and a revisioned, deduplicating `ProviderStateStore`. Its tests pass with Rust 1.98.1, and the standalone Win32 preview passes Clippy, tests and a GNU-target Windows build. This verifies the separate crate boundary and binary build, not stable-app integration.
- A short native runtime smoke test with the activity fixture confirmed a live top-level window handle and title. The observed WebView2 process count was 0 before and after. This only validates the isolated preview process; it is not a full app process-tree or long-running measurement.
- A full Tauri `cargo check` remains unverified. With the optional Coopanion-only dependencies excluded in a temporary manifest and the original manifest/lock restored immediately afterward, the GNU-target check stopped because the isolated offline cache lacks `winapi-x86_64-pc-windows-gnu`; network resolution is unavailable. The normal MSVC path also lacks the linker and Windows SDK.

## Phase 1 proof of concept

The standalone `native-preview` Cargo package builds a Win32-only process that depends on `native-core` and `serde_json`. Neither dependency brings in Tauri or WebView. It does not call `dynamic_island_lib::run`, create a Tauri app, or instantiate a WebView. It accepts either a compact frame or a projection matching the existing `activities` and `music` Provider JSON shapes, opens a transparent, non-activating topmost window, and paints a compact capsule. The example uses the existing activities schema. Example invocation from the repository root:

```powershell
cargo run --manifest-path native-preview/Cargo.toml -- examples/native-frame.json
```

This is an engineering spike, not the production renderer. It uses Win32/GDI for a minimal shape and text proof, has no live Provider adapter, does not implement Notch or current multi-task behavior, and does not yet meet the visual-parity acceptance bar. The process started and exposed a native window handle, but the desktop capture interface did not enumerate that window, so visual screenshot acceptance remains pending. It is a separate package and is absent from regular application builds. It must not be used to replace the stable application.

## Migration gates

1. Grow the shared `native-core` contract into a projection of Provider state and verify it against real Provider outputs. Refactor Provider services away from direct `AppHandle` access before attempting a native-only registry.
2. Replace the GDI spike with Direct2D/DirectWrite and native composition. Capture side-by-side reference images before changing the renderer.
3. Add a native window-host executable path that starts the current Rust Provider registry without Tauri or WebView creation. Prove absence of WebView2 processes through process tracing, not by hiding windows.
4. Implement the folded Dynamic Island, then Notch, side islands and system monitor bubble. Keep the existing UI path selectable until parity is accepted.
5. Port animations and interactions behind a shared state model. Do not migrate settings or plugins until their contract and resource behavior are tested.
6. Migrate each module and plugin class independently with feature, UI, animation, resource, and persistence comparisons.
7. Remove Tauri/WebView only after startup, settings, plugin, update, accessibility, and compatibility gates are satisfied.

The requested v0.9.85 release is gated on completion and acceptance of the full native migration. The current branch is experimental and is not ready for a formal release or automatic upgrade.
