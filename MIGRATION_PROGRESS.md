# Native migration progress

## Phase 0 — audit and baseline

- [x] Confirm the v0.9.84 source tree and create the isolated `feature/rust-native` branch.
- [x] Map the Tauri entry, WebView ownership, Provider registry, Hub coupling, React module registration, Codex scan, and native window hit-test loop.
- [x] Record host facts and disclose missing app-specific measurements in `PERFORMANCE_BASELINE.md`.
- [x] Replace Codex rollout `read_to_end` with bounded streaming and per-pass/per-file read budgets. Add regression tests for partial writes, oversized JSONL records, and scan byte limits.
- [x] Compile and run the isolated native crate and preview with Rust 1.98.1 and the portable GNU Windows toolchain. Native preview Clippy, unit tests, and build pass. The full Tauri app still lacks the MSVC linker and Windows SDK on this host. Remote CI status must be rechecked before release.
- [x] Extract `NativeFrame` and a deduplicating, revisioned `ProviderStateStore` into `native-core`, which has no Tauri or window dependency. The stable `Hub` now wraps that state store while preserving the existing `provider://update` event shape.
- [x] Add a bounded, coalescing subscription API to the renderer-independent Provider store. Consumers can wake on changes and read the newest revision without an unbounded queue or polling loop. It is not yet wired through the stable Hub or native preview.
- [x] Add a platform-independent island window placement contract for monitor origins, DPI-scaled logical dimensions, Dynamic Island left/center/right anchors, and centered top-attached Notch bounds. Unit tests cover common 100–200% DPI scales, a secondary monitor with negative coordinates, and size clamping. The preview resolves the selected display and reflows on WM_DISPLAYCHANGE and WM_DPICHANGED.
- [x] Add an explicit projection for the existing `activities` and playing `music` Provider JSON shapes, with tests and a representative snapshot fixture. This is schema-level preview data, not a live native Provider runtime.
- [ ] Prove the root Tauri backend compiles against the new core crate on a supported MSVC/Windows SDK environment.
- [ ] Add durable offset/aggregate cache and validate daily reset, file rewrite and crash recovery.
- [ ] Capture comparable stable-app resource measurements.

- [x] Verify 165 backend tests with the GNU library test harness. WinLibs supplies a default executable manifest without Common Controls v6. The test-only script selects the project manifest during linking. No toolchain or production resource is changed.
- [x] Snapshot end offsets before each Codex pass and drain in bounded round-robin chunks. The two-second scan interval now applies between snapshots, avoiding repeated sleeps per historical chunk. Large imports can still delay first publication.

## Phase 1 — native folded host

- [x] Add live Windows media metadata subscriptions and share the production player selection function. Coalesce updates on the Windows worker pool and unregister playback, metadata and session handlers during teardown. Actual player switching still needs live validation.
- [x] Add optional inline CPU and memory gauge via the existing PDH reader. Verify resource counts on both silhouettes. Side bubble layout and animated updates remain open.
- [x] Run both GDI silhouettes at 192 DPI and confirm custom bounds with DWM. Additional physical monitors, display reconfiguration and native visual parity remain open.

- [x] Share the battery Provider sample with the standalone Windows GUI preview. Launch without an input file to use live readings. Power changes and automatic resume invalidate the window only if the displayed data changes. Fixture mode remains isolated. Physical AC changes and resume still need device verification.

- [x] Add a separate Win32 preview package with no Tauri or WebView dependency in its build graph.
- [x] Share its frame contract with the stable backend through the new renderer-independent `native-core` crate.
- [x] Add a projected compact snapshot input and example.
- [x] Project existing prioritized activity and playing media state shapes to the compact proof frame.
- [ ] Wire the native subscription through the stable Hub and connect it in a native-only host. Providers still depend on `AppHandle` for settings, paths, actions and system services.
- [ ] Replace the GDI spike with Direct2D/DirectWrite and verify anti-aliasing, transparency and composition behavior.
- [ ] Support the existing Dynamic Island and Notch geometries, per-module sizes, side islands, bubbles, DPI and monitors.
- [ ] Prove no WebView2 process is created in a native-only compact launch and compare visuals against stable captures.

## Phase 2 — animation and input

- [x] Extract the existing avoidance controller and geometry functions into native-core. The Tauri adapter retains its event emission and protection inputs.
- [x] Port shell, expansion, collapse and avoidance spring constants. Analytical time sampling keeps position and velocity across retargets. Tests exercise reduced motion, simulated 60/120/144 Hz and pinned Notch recovery.
- [x] Connect standalone opt-in raw mouse events to the shared avoidance controller and draw on compositor callbacks during motion. Use transparent hit testing while hidden. Clamp upward motion at the current display boundary and translate the remaining content within the HWND.
- [ ] Verify physical pointer interactions, actual frame timing, stacked monitors, wake and display changes. Connect shortcut, reminder, multi-island and visibility policies. Expansion and avoidance now consume the native springs.

## Phase 3 — native controls

- [x] Connect primary click and repeated interruption to compositor-driven size changes. Both modes use monitor-fitted endpoints and stable right or center alignment.
- [x] Retain the paused SMTC session for the expanded panel. Route previous, toggle and next to the selected session on the Windows thread pool and disable unavailable actions.
- [ ] Exercise transport with an actual controllable player. Port artwork, progress, volume, source controls, navigation and remaining modules. The current GDI layout is provisional.
- [x] Regenerate the Cargo lockfile with Cargo metadata. The resulting blob matches the Windows Check job's requested ordering (2bddc6c). No dependency version changed.

## Native profile and music

- The native test executable supports --profile for an isolated LocalAppData/IslandNativePreview/settings.json. No stable profile writes. Legacy and current sizing fields, monitor, horizontal position, music and avoidance options are read at startup. Live settings and full module parity remain open.
- Expanded playback subscribes to the selected session timeline and projects position with the shared Rust timeline clock. Dragging the seek bar targets that session. Collapse removes the timeline subscription. SMTC metadata changes invalidate the selected track cache.
- The preview uses the existing Windows bindings for thumbnail decoding on the pooled media worker. Input is limited to 8 MiB and 16 megapixels (maximum axis 16384), output to 256 pixels on the longest axis. Unavailable or rejected covers leave the text path intact.
- Still pending DirectComposition, visual comparisons with real players, other providers, settings, plugin compatibility and whole-process performance acceptance. This is not the shipping host.

## Release policy

This branch is experimental and now carries the official v0.9.85 source changes alongside the native work. The official v0.9.85 release predates this migration. The next available release number is v0.9.86, gated on completion and acceptance of the full native migration. No formal release or automatic upgrade is permitted until the native rendering path passes functional, visual, resource, long-running, plugin and migration acceptance. The existing stable v0.9.85 release remains unchanged.
