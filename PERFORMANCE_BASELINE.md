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
- The initial preview process remained alive and reported a native window handle. The desktop automation inventory did not enumerate that window, so no screenshot or visual-parity result is claimed.
- These checks do not validate the Tauri application link, real Provider integration, Direct2D/DirectWrite, dynamic DPI behavior, GPU usage, or native-only process-tree behavior. No performance comparison was measured.

## Measured risks

- The local Codex sessions directory contains a rollout JSONL file of **1,095,864,443 bytes**. The file was inspected by metadata only. The old `read_to_end` path could allocate approximately that pending range on first scan. The working-tree change limits a scan to 8 MiB total, 2 MiB per file, uses a 64 KiB buffer, and caps a partial JSONL record at 8 MiB. Backlog is processed over later scans rather than in one long synchronous pass.
- `rollout.rs` scans every two seconds. Its offset and aggregate usage state are in-memory only, so a process restart and daily reset can reparse old log history. This branch bounds each pass and catches up incrementally within the process, but does not yet persist offsets/aggregates or use file-change notifications.
- `window.rs` contains a fixed 10 ms hit-test sleep, nominally 100 loop wake opportunities per second. Actual wakeups and CPU cost were not sampled. Replacing it with Win32 events is deferred until pointer response, click-through, drag, foreground, fullscreen and multi-monitor behavior can be tested against the existing loop.

## Next reproducible capture

Before optimizing, add process-tree sampling for the stable executable and its WebView2 children, then capture idle, compact, music, AI-agent and expanded states. Record a cold launch peak and a continuous run of at least 30 minutes. GPU and VRAM need a supported counter or ETW trace. Do not claim per-plugin attribution unless the architecture adds a real process or instrumentation boundary.

## Windows GUI preview with live power data

The optimized GNU binary measured 1,605,096 bytes. After a one-second warm-up the process CPU counter advanced by 0 ms over 10.008 seconds (below sampling resolution). The final sample showed 9,228,288 working-set bytes, 1,658,880 private bytes, 92 handles and 4 threads. The direct child list was empty and no WebView module was observed at the sample point. This short isolated test cannot establish long-run usage, transient child creation or full-app savings.

## Follow-up sample of installed v0.9.84

The initial restricted process inventory missed an installed instance. A subsequent Windows process-tree query found the running v0.9.84 host and six WebView2 descendants. The session was uncontrolled, with development builds in progress. Over 10.0109 seconds, sampled CPU time and final memory counters were as follows.

| Group | CPU time (ms) | Working set (bytes) | Private bytes | Threads | Handles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Host | 1125 | 40419328 | 49868800 | 77 | 818 |
| WebView2 descendants | 7578.125 | 317116416 | 309067776 | 173 | 3080 |
| Sum | 8703.125 | 357535744 | 358936576 | 250 | 3898 |

Summed working sets can count shared pages more than once. Two WebView2 descendants accounted for all observed child CPU time. The sample does not identify their roles or establish an idle baseline. The standalone battery window lacks most features of the running product. Comparing these figures as a percentage improvement would be misleading.

## Native compact media and battery build

Release executable size 1,876,657 bytes. Windows reported 192 DPI. Each process settled for two seconds before a four-second CPU sample. DWM supplied physical window bounds. Both snapshots had nine threads, no WebView modules and no direct children.

| Mode and logical size | Physical bounds | Private bytes | Working set bytes | CPU time delta ms |
| --- | --- | ---: | ---: | ---: |
| Floating right 230 × 22, offset 14 | 2396,28 to 2856,72 | 2641920 | 17207296 | 0 |
| Notch body 300 × 42 plus ears | 1118,0 to 1762,84 | 2646016 | 17371136 | 0 |

Zero means no change at process counter resolution. These short observations do not establish long-term idle usage, GPU cost or equivalence with the stable app. No music playback workload was controlled.

## Opt-in inline monitor sample

With --system-monitor the test executable was 1,888,297 bytes. Both physical bounds matched the table above. Over a separate ten-second interval after two seconds of startup, both processes showed 6 GDI objects at each endpoint, 9 threads, no child processes or WebView modules at capture, and a CPU counter delta of 0 ms. Floating private bytes were 8,679,424 and working set 23,388,160. Notch private bytes were 8,314,880 and working set 23,433,216. These samples include PDH startup and do not isolate its cost from other activity.

## Interrupted expansion test

At 192 DPI, posted button messages to the test process alone. With avoidance and the inline monitor enabled, one expansion followed by 21 rapid reversals per mode restored the exact initial rectangle. The foreground HWND was unchanged between endpoints. The right-aligned window held x-right 2856 and top 28 at the measured endpoints. The attached window's sampled top stayed at 0. Expanded bounds were 1816,28 to 2856,540 and 892,0 to 1988,512 respectively. Each process started and ended the interaction sample with eight GDI objects. CPU time during the burst was 562.5 ms and 406.25 ms respectively. This test covers geometry and message handling only, without using a real player or physical pointer.

### Native profile window check

At 192 DPI the isolated 405 × 193 DIP profile produced physical left/top/right/bottom bounds of (24,8,448,62) collapsed and (24,8,834,394) expanded for a left anchor. The attached notch changed from (1155,0,1725,76) to (1007,0,1873,386). Targeted window messages exercised 21 reversals with avoidance enabled and media disabled. Foreground stayed unchanged and GDI counts at the two endpoints were 8. These are geometry and handle checks only. They do not measure actual pointer latency, compositor quality, or long-run memory usage.
