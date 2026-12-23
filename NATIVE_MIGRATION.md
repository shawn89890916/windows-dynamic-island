# Native renderer migration

## Safety and baseline

- Development base: the `v0.9.84` release tree (`dc06f7d46a75a790c95d0d6aa8339a0a62020a0d`). Work is isolated on `feature/rust-native`.
- The stable branch, release assets, and user profile are not changed by this work.
- See [performance baseline](PERFORMANCE_BASELINE.md) for measured host facts and unavailable application measurements. A Codex rollout JSONL file is 1,095,864,443 bytes. Its contents were not read during this audit.
- The initial scanner change replaces unbounded `read_to_end` with bounded 64 KiB reads, an 8 MiB per-scan cap, a 2 MiB per-file cap, and an 8 MiB per-record limit. An oversized record is discarded through its newline while later records remain readable. Three Rust regression tests cover split writes, an oversized record, and the per-pass byte budget. Rust 1.98.1 was installed in a temporary folder for validation, but local linking is blocked because Microsoft C++ Build Tools and the Windows SDK are absent. Repository GitHub Actions are disabled, so remote CI cannot currently run.

## Phase 1 proof of concept

The standalone `native-preview` Cargo package builds a Win32-only process with only `serde` and `serde_json` dependencies. It does not link Tauri, call `dynamic_island_lib::run`, create a Tauri app, or instantiate a WebView. It accepts a small projected snapshot file, opens a transparent, non-activating topmost window, and paints a compact capsule. Example invocation from the repository root:

```powershell
cargo run --manifest-path native-preview/Cargo.toml -- examples/native-frame.json
```

This is an engineering spike, not the production renderer. It uses Win32/GDI for a minimal shape and text proof, has no live Provider adapter, does not implement Notch or current multi-task behavior, and does not yet meet the visual-parity acceptance bar. It is a separate package and is absent from regular application builds. It must not be used to replace the stable application.

## Migration gates

1. Make the snapshot contract a shared Rust projection of Provider state and verify it against real Provider outputs.
2. Replace the GDI spike with Direct2D/DirectWrite and native composition. Capture side-by-side reference images before changing the renderer.
3. Add a native window-host executable path that starts the current Rust Provider registry without Tauri or WebView creation. Prove absence of WebView2 processes through process tracing, not by hiding windows.
4. Implement the folded Dynamic Island, then Notch, side islands and system monitor bubble. Keep the existing UI path selectable until parity is accepted.
5. Port animations and interactions behind a shared state model. Do not migrate settings or plugins until their contract and resource behavior are tested.
6. Migrate each module and plugin class independently with feature, UI, animation, resource, and persistence comparisons.
7. Remove Tauri/WebView only after startup, settings, plugin, update, accessibility, and compatibility gates are satisfied.

No formal release is authorized by this branch.
