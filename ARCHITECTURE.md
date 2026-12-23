# Architecture audit and target boundaries

## Current application

- `src-tauri/src/main.rs` handles launch modes, then invokes `dynamic_island_lib::run`.
- `src-tauri/src/lib.rs` builds the Tauri application, manages the overlay WebView, settings WebView, tray, shortcuts, Hub and Provider registry.
- Providers are Rust components under `src-tauri/src/providers`. `Provider::start` receives an `Arc<Hub>` and normally runs provider work independently.
- `Hub` stores `HashMap<String, serde_json::Value>`, converts each publication with `serde_json::to_value`, deduplicates, and emits a Tauri `provider://update` event. Its current constructor requires `AppHandle`, which is a central coupling that prevents starting the registry in a WebView-free process.
- `src/components/Island.tsx` and `src/modules/*` render the island in React. Built-in module registration currently includes Music, AI Agents, Ask, Find, Notifications, Activities, Shelf, Clipboard, GitHub, Hydration, Monitor, and Clock. Plugin modules are added through the JS/DOM plugin runtime.
- `src-tauri/src/window.rs` owns native overlay placement and interaction. Its hit-test loop sleeps for 10 ms between samples, nominally waking at 100 Hz. The same loop also checks foreground, visibility and z-order state. This is a code-path rate, not an independently measured wake count.
- `src-tauri/src/providers/codex/rollout.rs` has a two-second scan interval. `read_new_lines` previously allocated all bytes from the saved in-memory offset through EOF before identifying complete JSONL records. File offsets and accumulated totals live only in process memory and are rebuilt after restart or daily reset.
- Plugins that provide React components share the existing WebView process and cannot currently be assigned reliable per-plugin CPU/GPU attribution.

## Target boundaries

1. **Native Core** owns lifecycle, scheduling, serialized settings migration, and a typed state model.
2. **Provider adapters** publish typed snapshots and actions through an in-process interface. Tauri events become an optional compatibility adapter.
3. **Native Window** owns HWND creation, DPI, monitor placement, hit testing, click-through and full-screen policy.
4. **Native Renderer** consumes immutable scene snapshots and retained resources. Direct2D/DirectWrite and DWM/DirectComposition are the preferred evaluated path.
5. **Native Animation** owns interruptible transition state and only schedules frames while animation is active.
6. **Compatibility Runtime** remains demand-started for unmigrated HTML/CSS/React plugins. It is not required by a folded native-only host.
7. **Diagnostics** samples process and renderer resources on demand and attributes data only where a real boundary exists.

Before porting providers, split Hub publication from `AppHandle` and introduce a Rust-only testable state bus. Provider action handlers must remain available to both the native host and compatibility UI. This separation is more important than choosing a drawing framework first.
