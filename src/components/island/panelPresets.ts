/** Shell sizes before the user's per-style proportions and viewport fitting. */
export const PANEL_PRESETS = {
	compact: { width: 480, height: 208, radius: 28 },
	standard: { width: 560, height: 264 },
	spacious: { width: 640, height: 336 },
} as const;

export type PanelPreset = keyof typeof PANEL_PRESETS;

/** The host assigns presets to both built-in modules and independently installed plugins. */
export const PANEL_PRESET_BY_MODULE = {
	activities: "standard",
	"ai-agents": "spacious",
	ask: "spacious",
	clipboard: "spacious",
	clock: "standard",
	find: "spacious",
	github: "standard",
	hydration: "compact",
	launcher: "spacious",
	monitor: "standard",
	music: "standard",
	notifications: "standard",
	shelf: "spacious",
	"com.island.ai-hub": "spacious",
	"com.island.crypto-ticker": "compact",
	"com.island.desktop-glass": "standard",
	"com.island.everything": "spacious",
	"com.island.im-notifications": "standard",
	"com.island.island-drop": "spacious",
	"com.island.island-intelligence": "spacious",
	"com.island.island-prompter": "spacious",
	"com.island.live-sports": "standard",
	"com.island.mini-games": "spacious",
	"com.island.music-story": "spacious",
	"com.island.navopath": "spacious",
	"com.island.obsidian": "spacious",
	"com.island.pomodoro": "compact",
	"com.island.quick-memo": "spacious",
	"com.island.schedule-assistant": "spacious",
	"com.island.status-ring": "compact",
	"com.island.steam-friends": "standard",
	"com.island.timer": "compact",
	"com.island.uniscout": "spacious",
	"com.island.vpn": "standard",
	"com.island.weather": "compact",
	"com.island.work-countdown": "compact",
	"com.study.start": "standard",
} as const satisfies Record<string, PanelPreset>;

export function panelPresetFor(moduleId: string | null, popup = false): PanelPreset {
	const preset = Object.hasOwn(PANEL_PRESET_BY_MODULE, moduleId ?? "")
		? PANEL_PRESET_BY_MODULE[moduleId as keyof typeof PANEL_PRESET_BY_MODULE]
		: "standard";
	if (popup && (preset !== "spacious" || moduleId === "com.island.island-drop")) return "compact";
	return preset;
}
