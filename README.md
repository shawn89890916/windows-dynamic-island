<div align="center">

<br />

<img src="docs/assets/icon.svg" width="92" alt="Dynamic Island for Windows" />

# Dynamic Island for Windows

**English** &nbsp;·&nbsp; [简体中文](README.zh-CN.md)

Windows now has Dynamic Island — open source, lightweight by default, and expandable with a built-in plugin marketplace.

<br />

[Website & Live Demo](https://island.navopath.com) &nbsp;·&nbsp; [Download](https://github.com/shawn89890916/windows-dynamic-island/releases/latest) &nbsp;·&nbsp; [Changelog](https://island.navopath.com/changelog) &nbsp;·&nbsp; [Issues](https://github.com/shawn89890916/windows-dynamic-island/issues)

<sub>Windows 10 / 11 (x64) · GPL-3.0 · Free & Open Source · Setup EXE / MSI / Portable ZIP</sub>

<br /><br />

<img src="docs/assets/hero.svg" width="860" alt="Dynamic Island for Windows live preview" />

<br />

<sub>Try the interactive island live in your browser at <a href="https://island.navopath.com">island.navopath.com</a>.</sub>

</div>

<br />

---

<br />

## Core Experience

### Music Controls & Live Visualizer

Control Spotify, Apple Music, VLC, and browser media directly from the top of your screen.

- **Real-time 5-band WASAPI spectrum** — adapts its accent color directly from the active album artwork
- **Inline controls & volume** — click-to-seek progress bar, playback buttons, and independent app and system volume sliders
- **Browser YouTube preview** — plays muted in sync inside the island, with **Pin** to pop out an always-on-top mini window (drag, edge-snap, scroll to resize)

<br />

### Parallel Background Tasks

Music, AI coding agents, focus timers, and Pomodoro can share the island at once. Active tasks organize automatically between the main pill and symmetric side bubbles so ongoing work stays visible without clutter.

<br />

### AI Agents & Live Quotas

Monitor **Claude Code**, **OpenAI Codex**, and **Antigravity / Gemini** sessions without switching windows.

- **Live session telemetry** — current action, turn timer, and last-prompt preview for each active session
- **Plan limits & usage alerts** — 5-hour and weekly quota bars with reset countdowns, threshold alerts, daily/weekly token totals, and a 7-day chart
- **In-island permission approvals** — respond with `Allow`, `Always allow`, or `Deny` right from the island, or click a session to open its project
- **Ask Claude (`Ctrl+Alt+Space`)** — quick prompt overlay using your Claude Code login (no API key required), with optional window screenshot and file attachments

<br />

<p align="center">
  <img src="docs/assets/agents.svg" width="860" alt="AI Agents and Codex quota monitor inside Dynamic Island" />
</p>

<br />

### File Shelf & In-Memory Clipboard

- **File Shelf** — drag files or folders onto the island to keep them by reference while you work, drag them back out to any app, double-click to open, or send directly to Claude
- **Clipboard** — keeps the last 20 copied entries (text, screenshots, files) purely in memory; automatically opens on screenshots (`Win+Shift+S`, `Print Screen`, ShareX, Greenshot) and skips password managers

<br />

<p align="center">
  <img src="docs/assets/workspace.svg" width="860" alt="File Shelf and In-Memory Clipboard inside Dynamic Island" />
</p>

<br />

---

<br />

## Plugin Marketplace

Dynamic Island stays minimal by default and expands when you need more. Browse **Settings → Plugin Marketplace** to install plugins, update everything in one click, or sideload local `.island-plugin.json` packages — each with SHA-256 verification, setup guides, live diagnostics, and independent settings.

<br />

| Category | Featured Plugins |
| :--- | :--- |
| **Productivity** | **NavoPath Planner** (MCP task timeline & calendar sync), **Pomodoro**, **Timer**, **Obsidian Knowledge Base**, **Quick Memo**, **Work Countdown**, **Island Intelligence**, **Schedule Assistant**, **UniScout** |
| **Tools** | **Everything Search**, **AI Hub** (Antigravity / Claude Code / Codex / ChatGPT), **Live Weather**, **VPN Proxy Monitor** (Clash / Mihomo latency & failover), **Crypto Ticker**, **Desktop Glass** (Gaussian blur), **Mini Games**, **Live Sports** |
| **System** | **Status Ring** (iPhone Duo-style battery, Wi-Fi & signal ring), **Smooth Tabs** (hover switch & drag-to-reorder), **Mac-style Island** (compact cover/waveform + camera/mic indicators), **Festive Island** |
| **Media & Social** | **Behind the Song** (cited track, album & artist stories), **Steam Friends**, **WeChat · QQ Notifications** |

<br />

---

<br />

## Appearance

Switch silhouettes anytime in **Settings → Appearance** — choose **Windows Island** (floating pill with classic hairline, thin mono, Aurora Glow, preset gradients, or custom rims) or **Dynamic Island** (top-anchored black notch), paired with **Smart Avoidance**, optional **Desktop Glass** blur, fullscreen auto-hide, and a tray toggle to tuck the island away until needed.

<br />

<p align="center">
  <img src="docs/assets/styles.svg" width="860" alt="Dynamic Island appearance presets: Classic, Mono, Aurora Glow, and Notch" />
</p>

<br />

---

<br />

## Built-in Modules

| Module | Highlights |
| :--- | :--- |
| **Find on Screen** | Press `Ctrl+Alt+F` to run offline Windows OCR across every monitor, including text inside images and videos; `Enter` / `Shift+Enter` jumps the cursor across matches |
| **Notifications** | Mirrors Windows notifications (WhatsApp, Teams, Outlook, Discord, and more) via sparse-package registration (requires Windows Developer Mode) |
| **Clock & Calendar** | Month view with week numbers, date-distance calculation, and optional NavoPath MCP task markers |
| **Hydration Reminder** | Configurable water-intake countdown with snooze controls and an optional ambient countdown bubble |
| **GitHub** | Side bubble with open issue counts and new-issue alerts for watched repos (public, `gh` CLI login, or Windows Credential Manager) |
| **System Monitor** | Task-Manager-style CPU, memory, GPU, and network curves with 30-second sustained high-load alerts |
| **Live Activities** | Volume bar, charger and low-battery alerts, Bluetooth and TWS BLE headphone battery popups, and custom events via the Local HTTP API |
| **Languages** | English, Simplified Chinese (`zh-CN`), and Portuguese (`pt-BR`), following your system language automatically |

<br />

---

<br />

## Privacy

Your data stays on your computer.

- **No accounts or telemetry** — zero analytics, tracking, or background reporting
- **In-memory clipboard** — clipboard history never touches disk and skips password managers
- **Offline screen search** — `Ctrl+Alt+F` runs locally via Windows OCR
- **Loopback-only API** — the Local HTTP API binds exclusively to `127.0.0.1:5199`

<br />

---

<br />

## Install & Shortcuts

Requires **Windows 10 or Windows 11 (x64)** (WebView2 installs automatically if missing). Download from [GitHub Releases](https://github.com/shawn89890916/windows-dynamic-island/releases/latest):

- **`Dynamic.Island_<version>_x64-setup.exe`** — per-user installer (no admin prompt)
- **`Dynamic.Island_<version>_x64_en-US.msi`** — Windows MSI package
- **`Dynamic.Island_<version>_x64-portable.zip`** — portable archive

<br />

| Action | Default Shortcut | Behavior |
| :--- | :--- | :--- |
| **Ask Claude** | `Ctrl+Alt+Space` | Falls back to `Ctrl+Shift+Space`; press `Esc` to return focus |
| **Find on Screen** | `Ctrl+Alt+F` | `Enter` / `Shift+Enter` cycles matches; `Esc` clears highlights |

All built-in and plugin shortcuts can be customized in **Settings → Shortcuts**.

<br />

---

<br />

## Integrations & Local API

### Claude Code Integration

Enable **Settings → Modules → AI Agents → Claude Code integration → Enable** to add HTTP hooks (live status) and a statusline bridge to `~/.claude/settings.json` (a backup is saved before every edit, and existing statuslines keep working). Restart open Claude Code sessions to apply; permission hooks wait up to 10 minutes in the island (other hooks time out after 3 seconds). Plan limits use the statusline in CLI sessions and query Anthropic's `/usage` endpoint using the OAuth token in `~/.claude/.credentials.json` (sent only to `api.anthropic.com`).

### NavoPath MCP Integration

See [docs/navopath-integration.md](docs/navopath-integration.md) for the three-step NavoPath MCP setup for tasks, timelines, and calendar markers.

### Local HTTP API

Listens on `http://127.0.0.1:5199` (override via `DYNAMIC_ISLAND_PORT`).

| Route | Behavior |
| :--- | :--- |
| `POST /notify` | Temporary alert that expands and dismisses after `duration` (default `5` s) |
| `POST /activity` | Persistent live activity until removed or expired; reuse `id` to update |
| `DELETE /activity/{id}` | Dismiss a live activity |
| `GET /status` | Current active items and media state (never exposes mirrored notification content) |
| `POST /claude/hook` | Raw Claude Code hook payload (returns `204`) |

Optional JSON fields (`title` or `progress` required): `id`, `title`, `subtitle`, `icon` (`bell`, `chat`, `mail`, `call`, `download`, `upload`, `timer`, `clock`, `calendar`, `check`, `error`, `warning`, `info`, `code`, `sync`, `heart`, `star`, `mic`, `camera`, `location`, `wifi`, `bluetooth`, `music`, `volume`, `battery`, `charging`, `headphones`, `folder`, or a single character), `color` (`#RRGGBB`), `progress` (`0`–`1`), `duration` (seconds), `priority` (`0`–`99`, default `50`), `action` (`http(s)` URL), `style` (`"level"`), and `expand` (default `true` on `/notify`).

```sh
curl -X POST http://127.0.0.1:5199/notify \
  -H "Content-Type: application/json" \
  -d '{"title":"Deploy done","subtitle":"api v2.3 in production","icon":"check","color":"#30D158"}'
```

Client examples in `examples/`: [PowerShell module](examples/powershell/DynamicIsland.psm1) ([demo](examples/powershell/demo.ps1)), [Python](examples/python/island.py), and [Node.js](examples/node/island.mjs).

<br />

---

<br />

## Development

Prerequisites: [Bun](https://bun.sh) and [Rust](https://rustup.rs) (pinned in `src-tauri/rust-toolchain.toml`).

```sh
git clone https://github.com/shawn89890916/windows-dynamic-island.git
cd windows-dynamic-island
bun install
bun run app:dev      # Full Tauri desktop app with hot reload
bun run app:build    # Build installers in src-tauri/target/release/bundle/
```

For fast browser UI work using mock data (`src/core/mock.ts`), run `bun run dev` and open `http://localhost:1420` (append `#settings` or `#pip` to preview the Settings or pinned video windows).

```text
src/
  core/        island state, bridge, settings, appearance, i18n, plugin SDK
  modules/     built-in modules (music, ai-agents, ask, find, notifications, activities,
               shelf, clipboard, github, hydration, monitor, clock, games, island-intelligence)
  locales/     translations (en.json5, zh-CN.json5, pt-BR.json5)
  settings/    settings window & marketplace UI
  pip/         pinned YouTube mini window
plugins/       plugin catalog, guides, diagnostics & release metadata
src-tauri/src/
  providers/   Windows OS data sources & background monitors
  window.rs    transparent click-through overlay & hover hit-testing
  tray.rs      system tray menu & black-hole toggle
  pip.rs       pinned video window management
```

- **Plugin authoring** — see [plugins/DEVELOPING.md](plugins/DEVELOPING.md) (`bun run plugins:build`)
- **Adding a language** — copy `src/locales/en.json5` to `src/locales/<code>.json5`, translate values, and set `language.name`
- **Releasing** — `bun run v patch && git push --follow-tags` triggers [the release workflow](.github/workflows/release.yml)

<br />

---

<br />

## Acknowledgements & License

Forked from [HeyyCzer/windows-dynamic-island](https://github.com/HeyyCzer/windows-dynamic-island), originally based on [Vorssaint](https://vorssaint.com).

Licensed under the [GNU General Public License v3.0](LICENSE) or later.
