# Feature parity inventory

The stable v0.9.85 UI is the source of truth. This checklist is intentionally explicit so native work can be measured without quietly removing behavior.

## Built-in island modules in `src/modules/index.ts`

| Module | Folded state | Expanded panel | Actions / live data | Native status |
| --- | --- | --- | --- | --- |
| Music | required | required | SMTC, cover, playback and audio | event-driven metadata only |
| AI Agents | required | required | Codex, Claude Code, Antigravity and usage | not migrated |
| Ask | required | required | screen/query actions | not migrated |
| Find | required | required | search UI | not migrated |
| Notifications | required | required | notification queue and actions | not migrated |
| Activities | required | required | activity list | not migrated |
| Shelf | required | required | drag/drop and file actions | not migrated |
| Clipboard | required | required | clipboard items and privacy rules | not migrated |
| GitHub | required | required | repository status and actions | not migrated |
| Hydration | required | required | reminders and persistence | not migrated |
| Monitor | required | required | CPU/memory and bubbles | optional inline CPU and memory gauge only |
| Clock / Timer | required | required | clocks, stopwatch, countdown and alerts | not migrated |

Additional `src/modules` directories include Activities, AI Agents, Ask, Clipboard, Clock, Find, Games, GitHub, Hydration, Island Intelligence, Monitor, Music, Notifications and Shelf. Directory presence does not imply that every item is part of the built-in registration list; plugin inventory must be taken from Plugin Marketplace metadata and installed-plugin state.

## Cross-cutting behavior

- Dynamic Island and Notch geometry, custom dimensions, adaptive and per-module dimensions.
- Multi-task layouts, task cycling, side islands, separate capsules, bubbles and task prioritization.
- Smart Avoidance, Hold to Hide, Reveal, Swipe to Hide, fullscreen hiding and reminders.
- Global shortcuts, tray, startup, settings, Classic/Modern, Light/Dark, updater, diagnostics and localization.
- Image and cover caching, accessibility, keyboard behavior, multi-monitor/DPI, sleep/resume, plugin permissions and lifecycle.

No production feature is marked migrated. Both folded silhouettes run in the standalone host. The production app still uses the original frontend.
