# Native migration progress

## Phase 0 — audit and baseline

- [x] Confirm the v0.9.84 source tree and create the isolated `feature/rust-native` branch.
- [x] Map the Tauri entry, WebView ownership, Provider registry, Hub coupling, React module registration, Codex scan, and native window hit-test loop.
- [x] Record host facts and disclose missing app-specific measurements in `PERFORMANCE_BASELINE.md`.
- [x] Replace Codex rollout `read_to_end` with bounded streaming and per-pass/per-file read budgets. Add regression tests for partial writes, oversized JSONL records, and scan byte limits.
- [x] Compile and run the isolated native crate and preview with Rust 1.98.1 and the portable GNU Windows toolchain. Native preview Clippy, unit tests, and build pass. The full Tauri app still lacks the MSVC linker and Windows SDK on this host. GitHub Actions are disabled at repository level, so remote CI cannot currently run.
- [x] Extract `NativeFrame` and a deduplicating, revisioned `ProviderStateStore` into `native-core`, which has no Tauri or window dependency. The stable `Hub` now wraps that state store while preserving the existing `provider://update` event shape.
- [x] Add an explicit projection for the existing `activities` and playing `music` Provider JSON shapes, with tests and a representative snapshot fixture. This is schema-level preview data, not a live native Provider runtime.
- [ ] Prove the root Tauri backend compiles against the new core crate on a supported MSVC/Windows SDK environment.
- [ ] Add durable offset/aggregate cache and validate daily reset, file rewrite and crash recovery.
- [ ] Capture comparable stable-app resource measurements.

## Phase 1 — native folded host

- [x] Add a separate Win32 preview package with no Tauri or WebView dependency in its build graph.
- [x] Share its frame contract with the stable backend through the new renderer-independent `native-core` crate.
- [x] Add a projected compact snapshot input and example.
- [x] Project existing prioritized activity and playing media state shapes to the compact proof frame.
- [ ] Connect actual Provider state through a Rust-only Hub interface. The current Hub uses the shared state store, but providers still depend on `AppHandle` for settings, paths, actions and system services.
- [ ] Replace the GDI spike with Direct2D/DirectWrite and verify anti-aliasing, transparency and composition behavior.
- [ ] Support the existing Dynamic Island and Notch geometries, per-module sizes, side islands, bubbles, DPI and monitors.
- [ ] Prove no WebView2 process is created in a native-only compact launch and compare visuals against stable captures.

## Release policy

This branch is experimental. The requested v0.9.85 release is gated on completion and acceptance of the full native migration. No formal release or automatic upgrade is permitted until the native rendering path passes functional, visual, resource, long-running, plugin and migration acceptance. The stable v0.9.84 path remains unchanged.
