import type { NotificationPreset } from "../../core/types";

/** Shell sizes before the user's per-style proportions and viewport fitting. */
export const EXPANDED_WIDTH = 600;
export const PANEL_PRESETS = {
	// Preserve the v0.9.77 content tiers; adaptive width applies the configured ceiling.
	compact: { width: 480, height: 220 },
	standard: { width: 560, height: 300 },
	spacious: { width: 640, height: 380 },
} as const;

export type PanelPreset = keyof typeof PANEL_PRESETS;

export const SPECIAL_PANEL_PRESETS = {
	music: { width: EXPANDED_WIDTH, height: 256 },
	"music-preview": { width: 440, height: 166, radius: 28 },
	brief: { width: 400, height: 112, radius: 24 },
	message: { width: 480, height: 152, radius: 28 },
} as const satisfies Record<
	NotificationPreset | "music" | "music-preview",
	{ width: number; height: number; radius?: number }
>;

export type SpecialPanelPreset = keyof typeof SPECIAL_PANEL_PRESETS;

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
	monitor: "compact",
	music: "standard",
	notifications: "standard",
	shelf: "spacious",
	"com.island.ai-hub": "spacious",
	"com.island.crypto-ticker": "compact",
	"com.island.desktop-glass": "compact",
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
	"com.island.coopanion": "compact",
	"com.island.timer": "standard",
	"com.island.uniscout": "spacious",
	"com.island.vpn": "standard",
	"com.island.weather": "compact",
	"com.island.work-countdown": "compact",
	"com.study.start": "standard",
} as const satisfies Record<string, PanelPreset>;

const PANEL_PRESET_BY_CONTENT = {
	"com.island.ai-hub": { summary: "standard", detail: "spacious" },
	"com.island.crypto-ticker": { summary: "compact", detail: "standard" },
	"com.island.im-notifications": { summary: "compact", detail: "standard" },
	"com.island.island-drop": { summary: "standard", detail: "spacious" },
	"com.island.island-prompter": { summary: "compact", detail: "spacious" },
	"com.island.music-story": { summary: "standard", detail: "spacious" },
	"com.island.navopath": { summary: "standard", detail: "spacious" },
	"com.island.quick-memo": { summary: "compact", detail: "spacious" },
	"com.island.schedule-assistant": { summary: "compact", detail: "spacious" },
	"com.island.uniscout": { summary: "compact", detail: "spacious" },
	"com.island.weather": { summary: "compact", detail: "standard" },
} as const satisfies Partial<Record<keyof typeof PANEL_PRESET_BY_MODULE, Record<"summary" | "detail", PanelPreset>>>;

export function panelPresetFor(moduleId: string | null, popup = false, summary?: boolean): PanelPreset {
	const content =
		summary !== undefined && Object.hasOwn(PANEL_PRESET_BY_CONTENT, moduleId ?? "")
			? PANEL_PRESET_BY_CONTENT[moduleId as keyof typeof PANEL_PRESET_BY_CONTENT]
			: undefined;
	if (popup && summary === false && moduleId === "com.island.island-drop") return "standard";
	if (content && !popup) return summary ? content.summary : content.detail;
	const preset = Object.hasOwn(PANEL_PRESET_BY_MODULE, moduleId ?? "")
		? PANEL_PRESET_BY_MODULE[moduleId as keyof typeof PANEL_PRESET_BY_MODULE]
		: "standard";
	if (popup && (preset !== "spacious" || moduleId === "com.island.island-drop")) return "compact";
	return preset;
}
