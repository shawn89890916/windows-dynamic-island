# Native migration progress

## Phase 0 — audit and baseline

- [x] Confirm the v0.9.84 source tree and create the isolated `feature/rust-native` branch.
- [x] Map the Tauri entry, WebView ownership, Provider registry, Hub coupling, React module registration, Codex scan, and native window hit-test loop.
- [x] Record host facts and disclose missing app-specific measurements in `PERFORMANCE_BASELINE.md`.
- [x] Replace Codex rollout `read_to_end` with bounded streaming and per-pass/per-file read budgets. Add regression tests for partial writes, oversized JSONL records, and scan byte limits.
- [ ] Compile and run Rust tests. `cargo` and `rustc` are absent from this host execution environment; use the branch CI result before considering the scanner change validated.
- [ ] Add durable offset/aggregate cache and validate daily reset, file rewrite and crash recovery.
- [ ] Capture comparable stable-app resource measurements.

## Phase 1 — native folded host

- [x] Add a separate Win32 preview package with no Tauri or WebView dependency in its build graph.
- [x] Add a projected compact snapshot input and example.
- [ ] Connect actual Provider state through a Rust-only Hub interface.
- [ ] Replace the GDI spike with Direct2D/DirectWrite and verify anti-aliasing, transparency and composition behavior.
- [ ] Support the existing Dynamic Island and Notch geometries, per-module sizes, side islands, bubbles, DPI and monitors.
- [ ] Prove no WebView2 process is created in a native-only compact launch and compare visuals against stable captures.

## Release policy

This branch is experimental. No formal release or automatic upgrade is permitted until the native rendering path passes functional, visual, resource, long-running, plugin and migration acceptance. The stable v0.9.84 path remains unchanged.
