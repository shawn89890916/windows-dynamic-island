import { EXPANDED_WIDTH } from "../components/island/panelPresets";
/**
 * Settings store shared by every window.
 *
 * Values live in the backend (`src-tauri/src/settings.rs`) as a flat key/value
 * map; the schema lives here in the frontend: each setting is a `SettingDef`
 * declared next to the code that uses it (core or a module), carrying its own
 * default. Outside Tauri, values fall back to localStorage.
 */

import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import type { BlurEffect } from "./appearance";
import { command, isTauri } from "./bridge";
import type { MessageKey } from "./i18n";
import type { IslandModule } from "./types";

export interface SettingDef<T = boolean> {
	key: string;
	/** Translation keys (see `src/locales`). */
	label: MessageKey;
	description?: MessageKey;
	default: T;
}

export interface NumberSettingDef extends SettingDef<number> {
	min: number;
	max?: number;
	step?: number;
}

export type Values = Record<string, unknown>;

let values: Values = {};
const listeners = new Set<() => void>();
const notify = () => {
	for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
	listeners.add(l);
	return () => listeners.delete(l);
};

const LOCAL_KEY = "island-settings";

const retiredSettingsPreferences = {
	"appearance.settingsInterface": "modern",
	"appearance.settingsTheme": "dark",
} as const;

/** Normalize the preferences removed by the Modern-only, Dark-only Settings UI. */
export function migrateRetiredSettingsPreferences(all: Values): Values {
	let migrated = all;
	for (const [key, value] of Object.entries(retiredSettingsPreferences)) {
		if (key in all && all[key] !== value) {
			if (migrated === all) migrated = { ...all };
			migrated[key] = value;
		}
	}
	return migrated;
}

let started = false;
let settingsLoaded = false;
let persistenceQueue: Promise<unknown> = Promise.resolve();
export async function startSettings() {
	if (started) return;
	started = true;
	if (!isTauri) {
		let stored: Values = {};
		let fresh = true;
		try {
			const saved = localStorage.getItem(LOCAL_KEY);
			fresh = saved === null;
			stored = JSON.parse(saved ?? "{}") ?? {};
		} catch {
			stored = {};
		}
		values = migrateRetiredSettingsPreferences(stored);
		const adaptive = generalSettings.adaptiveWidth.key;
		if (!(adaptive in values)) values = { ...values, [adaptive]: fresh };
		if (!(panelWidthSetting.key in values) && readPanelWidth(values) !== EXPANDED_WIDTH)
			values = { ...values, [panelWidthSetting.key]: readPanelWidth(values) };
		// Match the native migration when opening an older browser fixture.
		if (!(notchTopMarginKey in values)) {
			const offset = values[positionSettings.topMargin.key];
			values = {
				...values,
				[notchTopMarginKey]:
					values[appearanceSettings.style.key] !== "windows" && typeof offset === "number" ? Math.max(0, offset) : 0,
			};
		}
		if (values !== stored) {
			try {
				localStorage.setItem(LOCAL_KEY, JSON.stringify(values));
			} catch {
				/* Keep the migrated values in memory if browser storage is unavailable. */
			}
		}
		settingsLoaded = true;
		notify();
		return;
	}
	await listen<Values>("settings://changed", (e) => {
		values = e.payload;
		notify();
	});
	const stored = (await command<Values>("get_settings")) ?? {};
	values = migrateRetiredSettingsPreferences(stored);
	if (!(panelWidthSetting.key in values) && readPanelWidth(values) !== EXPANDED_WIDTH) {
		const width = readPanelWidth(values);
		values = { ...values, [panelWidthSetting.key]: width };
		try {
			await command("set_setting", { key: panelWidthSetting.key, value: width });
		} catch {
			/* Retry on next startup. */
		}
	}
	if (values !== stored) {
		for (const key of Object.keys(retiredSettingsPreferences) as Array<keyof typeof retiredSettingsPreferences>) {
			if (key in values && values[key] !== stored[key]) {
				try {
					await command("set_setting", { key, value: values[key] });
				} catch {
					// Keep the safe Modern/Dark value active for this session if persistence fails.
				}
			}
		}
	}
	settingsLoaded = true;
	notify();
}

export function readSetting<T>(all: Values, def: SettingDef<T>): T {
	return (def.key in all ? all[def.key] : def.default) as T;
}

export function readNumberSetting(all: Values, def: NumberSettingDef): number {
	const value = readSetting(all, def);
	return typeof value === "number" && Number.isFinite(value)
		? Math.min(def.max ?? Number.POSITIVE_INFINITY, Math.max(def.min, value))
		: def.default;
}

/** Whole settings map (re-renders on any change). */
export function useSettings(): Values {
	return useSyncExternalStore(subscribe, () => values);
}

export function getSetting<T>(def: SettingDef<T>): T {
	return readSetting(values, def);
}

export function useSetting<T>(def: SettingDef<T>): T {
	return readSetting(useSettings(), def);
}

export function setSetting<T>(def: SettingDef<T> | string, value: T) {
	void saveSetting(def, value);
}

export function saveSetting<T>(def: SettingDef<T> | string, value: T) {
	const key = typeof def === "string" ? def : def.key;
	values = { ...values, [key]: value }; // optimistic
	notify();
	if (isTauri) {
		// Preserve call order for rapid edits such as drag reordering, so an older
		// snapshot cannot finish after and overwrite the user's latest choice.
		const write = () => command("set_setting", { key, value });
		persistenceQueue = persistenceQueue.then(write, write).catch(() => undefined);
		return persistenceQueue;
	} else {
		try {
			localStorage.setItem(LOCAL_KEY, JSON.stringify(values));
		} catch {
			/* preview only */
		}
	}
}

export const pluginSettings = {
	restricted: { key: "plugins.restricted", label: "pluginSettings.restricted", default: false },
	automaticChecks: { key: "plugins.automaticChecks", label: "pluginSettings.automaticChecks", default: true },
} satisfies Record<string, SettingDef>;

export function communityPluginsCanRun() {
	return settingsLoaded && !getSetting(pluginSettings.restricted);
}

export function useCommunityPluginsCanRun() {
	useSettings();
	return communityPluginsCanRun();
}

/** Every module gets an on/off switch. */
export const moduleEnabled = ({
	id,
	title,
	enabledByDefault = true,
}: Pick<IslandModule, "id" | "title" | "enabledByDefault">): SettingDef => ({
	key: `module.${id}.enabled`,
	label: title,
	default: enabledByDefault,
});

export const generalSettings = {
	adaptiveWidth: {
		key: "island.adaptiveWidth",
		label: "settings.adaptiveWidth.label",
		description: "settings.adaptiveWidth.desc",
		default: true,
	} satisfies SettingDef,
	backgroundScanSpeed: {
		key: "app.backgroundScanSpeed",
		label: "settings.scanSpeed.label",
		description: "settings.scanSpeed.desc",
		default: "balanced" as "highEfficiency" | "balanced" | "powerSaving",
	} satisfies SettingDef<"highEfficiency" | "balanced" | "powerSaving">,
	swipeToHide: {
		key: "island.swipeToHide",
		label: "settings.swipeToHide.label",
		description: "settings.swipeToHide.desc",
		default: false,
	},
	hideInFullscreen: {
		key: "island.hideInFullscreen",
		label: "settings.hideInFullscreen.label",
		description: "settings.hideInFullscreen.desc",
		default: true,
	},
	expandOnHover: {
		key: "island.expandOnHover",
		label: "settings.expandOnHover.label",
		description: "settings.expandOnHover.desc",
		default: true,
	},
	switchPanelsOnHover: {
		key: "island.switchPanelsOnHover",
		label: "settings.switchPanelsOnHover.label",
		description: "settings.switchPanelsOnHover.desc",
		default: true,
	},
	soundEffects: {
		key: "island.soundEffects",
		label: "settings.soundEffects.label",
		description: "settings.soundEffects.desc",
		default: false,
	},
} satisfies Record<string, SettingDef<unknown>>;

export const taskCountSetting = {
	key: "island.taskCount",
	label: "settings.taskCount.label",
	description: "settings.taskCount.desc",
	default: 1,
	min: 1,
	max: 3,
} satisfies NumberSettingDef;

/** Whether installed builds automatically check for and install updates. */
export const updateSettings = {
	automatic: {
		key: "app.automaticUpdates",
		label: "settings.about.updates.automatic.label",
		description: "settings.about.updates.automatic.desc",
		default: true,
	} satisfies SettingDef,
};

export const avoidanceSettings = {
	enabled: {
		key: "island.avoidance.enabled",
		label: "settings.avoidance.enabled",
		default: false,
	} satisfies SettingDef,
	restoreDelay: {
		key: "island.avoidance.restoreDelay",
		label: "settings.avoidance.restoreDelay",
		default: 500,
		min: 200,
		max: 1500,
	} satisfies NumberSettingDef,
};

/**
 * Tabs of the open island: their order, and which ones sit in the tab bar.
 * Every enabled module is also in the launcher (the grid button), so the bar
 * can stay short however many modules there are.
 */
export const layoutSettings = {
	/** Module ids in tab order; modules missing from it follow in registry order. */
	order: {
		key: "island.order",
		label: "modules.title",
		default: [],
	} satisfies SettingDef<string[]>,
	/** Module ids shown in the tab bar (a busy module shows up there anyway). */
	pinned: {
		key: "island.pinned",
		label: "layout.pinned",
		default: ["music", "ai-agents", "ask", "notifications", "clipboard", "monitor", "clock"],
	} satisfies SettingDef<string[]>,
	/** Module ids kept in the tab bar even when they have nothing to show (e.g. an empty shelf). */
	pinnedAlways: {
		key: "island.pinnedAlways",
		label: "layout.pinned",
		default: [] as string[],
	} satisfies SettingDef<string[]>,
};

/** Where a module's tab goes: the launcher only, the tab bar, or the tab bar even when empty. */
export type Placement = "launcher" | "bar" | "always";

export function placementOf(values: Record<string, unknown>, id: string): Placement {
	if (readSetting(values, layoutSettings.pinnedAlways).includes(id)) return "always";
	return readSetting(values, layoutSettings.pinned).includes(id) ? "bar" : "launcher";
}

export function setPlacement(values: Record<string, unknown>, id: string, placement: Placement) {
	const without = (list: string[]) => list.filter((p) => p !== id);
	const pinned = without(readSetting(values, layoutSettings.pinned));
	const always = without(readSetting(values, layoutSettings.pinnedAlways));
	setSetting(layoutSettings.pinned, placement === "bar" ? [...pinned, id] : pinned);
	setSetting(layoutSettings.pinnedAlways, placement === "always" ? [...always, id] : always);
}

/** `items` sorted by the saved order; unknown ones keep their place at the end. */
export function inOrder<T>(items: T[], idOf: (item: T) => string, order: string[]): T[] {
	const rank = (item: T) => {
		const i = order.indexOf(idOf(item));
		return i === -1 ? order.length + items.indexOf(item) : i;
	};
	return [...items].sort((a, b) => rank(a) - rank(b));
}

/** Where the island goes after being dragged along the top edge. */
export type PositionPreset = "left" | "center" | "right";
export const positionSettings = {
	// Manual placement and presets are mutually exclusive. Keep the legacy Notch offset untouched.
	floating: {
		key: "island.windows.position",
		label: "appearance.position.label",
		default: "center",
	} as SettingDef<PositionPreset | number>,
	returnToCenter: {
		key: "island.returnToCenter",
		label: "settings.returnToCenter.label",
		description: "settings.returnToCenter.desc",
		default: true,
	} satisfies SettingDef,
	returnDelay: {
		key: "island.returnDelay",
		label: "settings.returnDelay.label",
		description: "settings.returnDelay.desc",
		default: 5,
		min: 1,
		max: 3600,
	} satisfies NumberSettingDef,
	horizontalOffset: {
		key: "island.horizontalOffset",
		label: "settings.horizontalOffset.label",
		description: "settings.horizontalOffset.desc",
		default: 0,
		min: -4000,
		max: 4000,
	} satisfies NumberSettingDef,
	topMargin: {
		key: "island.topMargin",
		label: "settings.topMargin.label",
		description: "settings.topMargin.desc",
		default: 0,
		min: 0,
		max: 240,
		step: 2,
	} satisfies NumberSettingDef,
};

const notchTopMarginKey = "island.notchTopMargin";

/** Leave the floating island reachable even at the smallest supported size. */
export function topMarginSetting(style: IslandStyle): typeof positionSettings.topMargin {
	return style === "windows"
		? { ...positionSettings.topMargin, default: -4, min: -16 }
		: { ...positionSettings.topMargin, key: notchTopMarginKey };
}

/** Width and height of the island while it is collapsed. */
const legacyCollapsedSize = {
	width: {
		key: "island.widthPercent",
		label: "settings.islandWidth.label",
		description: "settings.islandWidth.desc",
		default: 100,
		min: 1,
	} satisfies NumberSettingDef,
	height: {
		key: "island.heightPercent",
		label: "settings.islandHeight.label",
		description: "settings.islandHeight.desc",
		default: 100,
		min: 1,
	} satisfies NumberSettingDef,
};

export type IslandSizeMode = "idle" | "collapsed" | "expanded";

const windowsSizeBaseline = {
	idle: { width: 40, height: 100 },
	collapsed: { width: 60, height: 100 },
	expanded: { width: 80, height: 100 },
};

/** The compact expanded layout is the default reference, not a saved user override. */
export const windowsExpandedScaleSetting = {
	key: "island.size.windows.expanded.uniformPercent",
	label: "settings.expandedUniformScale",
	default: 100,
	min: 75,
	max: 140,
} satisfies NumberSettingDef;

export const panelWidthSetting = {
	key: "island.size.expanded.widthPx",
	label: "settings.expandedWidth",
	default: EXPANDED_WIDTH,
	min: 320,
} satisfies NumberSettingDef;

// The old standard preset was 560 logical pixels before per-style scaling.
// Prefer the last selected style if both legacy widths exist.
export function readPanelWidth(values: Values) {
	if (panelWidthSetting.key in values) return readNumberSetting(values, panelWidthSetting);
	const win = islandSizeSettings("windows", "expanded").width;
	const dyn = islandSizeSettings("dynamic", "expanded").width;
	const custom = (def: NumberSettingDef) => def.key in values && readNumberSetting(values, def) !== def.default;
	const scale = readNumberSetting(values, windowsExpandedScaleSetting) / 100;
	if (custom(dyn) && (readSetting(values, appearanceSettings.style) !== "windows" || (!custom(win) && scale === 1)))
		return Math.max(320, Math.round((560 * readNumberSetting(values, dyn)) / 100));
	if (custom(win) || scale !== 1)
		return Math.max(320, Math.round((560 * readNumberSetting(values, win) * scale) / 100));
	return EXPANDED_WIDTH;
}

/** Fit the expanded panel to its requested width without exceeding the user's configured maximum. */
export function readExpandedPanelWidth(values: Values, requestedWidth: number) {
	const configured = readPanelWidth(values);
	if (!readSetting(values, generalSettings.adaptiveWidth) || !Number.isFinite(requestedWidth)) return configured;
	return Math.max(panelWidthSetting.min, Math.min(configured, Math.round(requestedWidth)));
}

export function islandSizeSettings(style: IslandStyle, mode: IslandSizeMode) {
	const prefix = `island.size.${style}.${mode}`;
	return {
		width: {
			...legacyCollapsedSize.width,
			default: style === "windows" ? windowsSizeBaseline[mode].width : 100,
			key: `${prefix}.widthPercent`,
			...(mode === "expanded" ? ({ label: "settings.expandedWidth", description: undefined } as const) : {}),
			...(mode === "idle" ? ({ label: "settings.idleWidth", description: undefined } as const) : {}),
		},
		height: {
			...legacyCollapsedSize.height,
			default: style === "windows" ? windowsSizeBaseline[mode].height : 100,
			key: `${prefix}.heightPercent`,
			...(mode === "expanded" ? ({ label: "settings.expandedHeight", description: undefined } as const) : {}),
			...(mode === "idle" ? ({ label: "settings.idleHeight", description: undefined } as const) : {}),
		},
	};
}

/** Read the stored scale used by the renderer, including old shared collapsed settings. */
export function usesFixedRestingHeight(style: IslandStyle, mode: IslandSizeMode) {
	return style === "windows" && mode !== "expanded";
}

export function readIslandSize(values: Values, style: IslandStyle, mode: IslandSizeMode) {
	const defs = islandSizeSettings(style, mode);
	const read = (axis: keyof typeof defs) =>
		readNumberSetting(
			values,
			mode === "collapsed" && !(defs[axis].key in values)
				? { ...defs[axis], key: legacyCollapsedSize[axis].key }
				: defs[axis],
		);
	return { width: read("width"), height: usesFixedRestingHeight(style, mode) ? 100 : read("height") };
}

/** Present the baseline as 100% while keeping saved values in renderer units. */
export function displayIslandSizePercent(def: NumberSettingDef, stored: number) {
	return Number(((stored * 100) / def.default).toFixed(2));
}

export function storeIslandSizePercent(def: NumberSettingDef, percent: number) {
	return Math.max(def.min, (percent * def.default) / 100);
}

/**
 * Which monitor the island lives on (applied by the backend, `display.rs`).
 * `monitor` is "primary" (follows Windows' primary monitor) or a monitor id
 * from the `list_monitors` command.
 */
export const monitorSettings = {
	monitor: {
		key: "island.monitor",
		label: "settings.monitor.label",
		description: "settings.monitor.desc",
		default: "primary",
	} satisfies SettingDef<string>,
	avoidMaximized: {
		key: "island.avoidMaximized",
		label: "settings.avoidMaximized.label",
		description: "settings.avoidMaximized.desc",
		default: false,
	} satisfies SettingDef,
};

/** Use the saved drag offset from older versions until the new position is saved. */
export function readHorizontalOffset(all: Values) {
	const setting = positionSettings.horizontalOffset;
	if (!(setting.key in all) && !readSetting(all, positionSettings.returnToCenter)) {
		return readNumberSetting(all, { ...setting, key: "island.offset" });
	}
	return readNumberSetting(all, setting);
}

export function floatingPosition(all: Values): PositionPreset | number {
	if (!(positionSettings.floating.key in all)) return readHorizontalOffset(all) || "center";
	const value = readSetting(all, positionSettings.floating);
	if (typeof value === "number" && Number.isFinite(value)) return value || "center";
	return value === "left" || value === "right" ? value : "center";
}

/** Swallowed by the tray's black hole; written by the backend (`tray.rs`). */
export const ISLAND_HIDDEN_KEY = "island.hidden";

/**
 * Look of the island:
 * - `dynamic`: hangs from the top edge with concave "ears", like the notch.
 * - `windows`: a floating pill with rounded corners, a tab bar at the bottom,
 *   a clock at rest and an optional gradient rim (Windows Island's look).
 */
export type IslandStyle = "dynamic" | "windows";

export const appearanceSettings = {
	style: {
		key: "appearance.style",
		label: "appearance.style.label",
		description: "appearance.style.desc",
		default: "dynamic",
	} as SettingDef<IslandStyle>,
	/** A preset id from `core/appearance.ts`, "none" (classic hairline) or "custom". */
	border: {
		key: "appearance.border",
		label: "appearance.border.label",
		description: "appearance.border.desc",
		default: "none",
	} satisfies SettingDef<string>,
	customColors: {
		key: "appearance.customColors",
		label: "appearance.custom.label",
		default: ["#BF5AF2", "#64D2FF"],
	} satisfies SettingDef<string[]>,
	thickness: {
		key: "appearance.borderThickness",
		label: "appearance.thickness.label",
		default: 2,
	} satisfies SettingDef<number>,
	animate: {
		key: "appearance.animateBorder",
		label: "appearance.animate.label",
		description: "appearance.animate.desc",
		default: false,
	} satisfies SettingDef,
	compactRim: {
		key: "appearance.compactRim",
		label: "appearance.compactRim.label",
		description: "appearance.compactRim.desc",
		default: false,
	} satisfies SettingDef,
	rimExpandedOnly: {
		key: "appearance.rimExpandedOnly",
		label: "appearance.rimExpandedOnly.label",
		default: false,
	} satisfies SettingDef,
	idleClock: {
		key: "appearance.idleClock",
		label: "appearance.idleClock.label",
		description: "appearance.idleClock.desc",
		default: false,
	} satisfies SettingDef,
	tabsPosition: {
		key: "appearance.tabsPosition",
		label: "appearance.tabsPosition.label",
		description: "appearance.tabsPosition.desc",
		default: "bottom" as "top" | "bottom",
	} satisfies SettingDef<"top" | "bottom">,
	blurEffect: {
		key: "appearance.blurEffect",
		label: "appearance.blur.label",
		description: "appearance.blur.desc",
		default: "none" as BlurEffect,
	} satisfies SettingDef<BlurEffect>,
};
