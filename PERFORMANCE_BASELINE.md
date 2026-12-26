# Performance baseline — v0.9.84 audit

## Capture conditions

This is an actual host snapshot collected during the initial audit. The Island application was not running, so process-level performance measurements are marked unavailable rather than treated as zero-cost application measurements.

- Windows registry reported `Windows 10 Pro`, build `26300`.
- Processor registry reported Intel Core Ultra 9 185H. Runtime reported 22 logical processors.
- Display adapter registry reported Intel Arc Graphics, driver `32.0.101.6127`, and NVIDIA GeForce RTX 4060 Laptop GPU, driver `32.0.16.2147`.
- The accessible screen query returned `\\.\DISPLAY1`, `1440 × 810`. System DPI scaling could not be read in this sandbox.
- The process snapshot contained no `dynamic-island`, `island`, or `msedgewebview2` processes. Therefore application process tree, CPU, private bytes, working set, GDI/USER objects, handles, threads, GPU engine use, and dedicated GPU memory were not captured.
- WMI/CIM and performance-counter access were unavailable to this execution context. Physical RAM, per-process CPU sampling, and system GPU utilization were not measured.

## Requested resource categories

| Scope | CPU | Memory | GPU / VRAM | Threads / wakeups | Result |
| --- | --- | --- | --- | --- | --- |
| Island host | N/A | N/A | N/A | N/A | No app process was running |
| WebView2 descendants | N/A | N/A | N/A | N/A | No app WebView2 process was running |
| Individual Providers | N/A | N/A | N/A | N/A | Existing Hub has no per-Provider process/resource boundary |
| Individual plugins | N/A | N/A | N/A | N/A | React plugins share the UI process |
| Cold-start peak | N/A | N/A | N/A | N/A | A controlled clean-profile launch was not performed |
| Long-running trend | N/A | N/A | N/A | N/A | No app process was available to sample |

These entries are missing measurements, not zeroes. A comparable before/after benchmark is still required with the stable UI and native host running side by side, under identical states.

## Native proof validation

- `native-core` unit tests, `native-preview` Clippy, unit tests and a Windows GNU-target debug build completed successfully with Rust 1.98.1 and the temporary portable toolchain.
- A short preview launch reported a live top-level native window. The observed `msedgewebview2` count remained zero during that isolated launch.
- The preview process remained alive and reported a native window handle. The desktop automation inventory did not enumerate that window, so no screenshot or visual-parity result is claimed.
- These checks do not validate the Tauri application link, real Provider integration, Direct2D/DirectWrite, dynamic DPI behavior, GPU usage, or native-only process-tree behavior. No performance comparison was measured.

## Measured risks

- The local Codex sessions directory contains a rollout JSONL file of **1,095,864,443 bytes**. The file was inspected by metadata only. The old `read_to_end` path could allocate approximately that pending range on first scan. The working-tree change limits a scan to 8 MiB total, 2 MiB per file, uses a 64 KiB buffer, and caps a partial JSONL record at 8 MiB. Backlog is processed over later scans rather than in one long synchronous pass.
- `rollout.rs` scans every two seconds. Its offset and aggregate usage state are in-memory only, so a process restart and daily reset can reparse old log history. This branch bounds each pass and catches up incrementally within the process, but does not yet persist offsets/aggregates or use file-change notifications.
- `window.rs` contains a fixed 10 ms hit-test sleep, nominally 100 loop wake opportunities per second. Actual wakeups and CPU cost were not sampled. Replacing it with Win32 events is deferred until pointer response, click-through, drag, foreground, fullscreen and multi-monitor behavior can be tested against the existing loop.

## Next reproducible capture

Before optimizing, add process-tree sampling for the stable executable and its WebView2 children, then capture idle, compact, music, AI-agent and expanded states. Record a cold launch peak and a continuous run of at least 30 minutes. GPU and VRAM need a supported counter or ETW trace. Do not claim per-plugin attribution unless the architecture adds a real process or instrumentation boundary.
