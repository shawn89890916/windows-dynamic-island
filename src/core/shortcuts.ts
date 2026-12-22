/**
 * Global shortcuts (backend: `src-tauri/src/providers/shortcuts.rs`). Each is
 * a setting holding a combination like "Ctrl+Alt+Space": `null` keeps the
 * default, an empty string turns it off.
 */
import { useProvider } from "./bridge";
import { createStore } from "./island";
import type { SettingDef } from "./settings";

export const SHORTCUTS_PROVIDER = "shortcuts";
export const moduleShortcutFocus = createStore<string | null>(null);

export type ShortcutId = string;

/** Mirrors `Status` in `shortcuts.rs`. */
export interface ShortcutStatus {
	/** The combination that works right now. */
	keys: string | null;
	/** The one asked for is held by another app. */
	taken: string | null;
	invalid?: boolean;
}

export type ShortcutsState = Partial<Record<string, ShortcutStatus>>;

const BUILTIN_SHORTCUTS: Record<string, SettingDef<string | null> & { fallback: string }> = {
	ask: { key: "shortcut.ask", label: "shortcuts.ask", default: null, fallback: "Ctrl+Alt+Space" },
	find: { key: "shortcut.find", label: "shortcuts.find", default: null, fallback: "Ctrl+Alt+F" },
	panelToggle: { key: "shortcut.panelToggle", label: "shortcuts.panelToggle", default: null, fallback: "" },
	visibilityToggle: {
		key: "shortcut.visibilityToggle",
		label: "shortcuts.visibilityToggle",
		default: null,
		fallback: "Ctrl+Alt+H",
	},
	macCompactToggle: {
		key: "shortcut.macCompactToggle",
		label: "shortcuts.macCompactToggle",
		default: null,
		fallback: "Ctrl+Alt+M",
	},
	avoidanceHold: {
		key: "shortcut.avoidanceHold",
		label: "shortcuts.avoidanceHold",
		default: null,
		fallback: "Ctrl+Alt+Shift+J",
	},
	revealIsland: {
		key: "shortcut.revealIsland",
		label: "shortcuts.revealIsland",
		default: null,
		fallback: "Ctrl+Alt+Shift+K",
	},
	nextTask: {
		key: "shortcut.nextTask",
		label: "shortcuts.nextTask",
		default: null,
		fallback: "Ctrl+Alt+Right",
	},
	previousTask: {
		key: "shortcut.previousTask",
		label: "shortcuts.previousTask",
		default: null,
		fallback: "Ctrl+Alt+Left",
	},
};

export const INTELLIGENCE_MODULE_ID = "com.island.island-intelligence";
const INTELLIGENCE_ID = `module:${INTELLIGENCE_MODULE_ID}`;
const INTELLIGENCE_KEY = `shortcut.module.${INTELLIGENCE_MODULE_ID}`;

export function intelligenceShortcutAvailable(values: Record<string, unknown>) {
	const installed = values["plugins.installed"];
	return (
		values["plugins.restricted"] !== true &&
		Array.isArray(installed) &&
		installed.some(
			(plugin) =>
				plugin?.manifest?.id === INTELLIGENCE_MODULE_ID &&
				plugin.enabled === true &&
				plugin.customSettings?.enabled !== false,
		)
	);
}

export const AVOIDANCE_SHORTCUTS = ["avoidanceHold", "revealIsland"] as const;
export const TASK_CYCLE_SHORTCUTS = ["previousTask", "nextTask"] as const;

export function shortcutSetting(
	id: ShortcutId,
	pluginDefault?: string,
): SettingDef<string | null> & { fallback: string } {
	if (id.startsWith("plugin:")) {
		const parts = id.slice("plugin:".length).split(":");
		const action = parts.pop() ?? "";
		const pluginId = parts.join(":");
		return {
			key: `shortcut.plugin.${pluginId}.${action}`,
			label: "shortcuts.label",
			default: null,
			fallback: pluginDefault ?? "",
		};
	}
	return (
		BUILTIN_SHORTCUTS[id] ?? {
			key: `shortcut.module.${id.replace(/^module:/, "")}`,
			label: "shortcuts.label",
			default: null,
			fallback: id === INTELLIGENCE_ID ? "Alt+I" : "",
		}
	);
}

export function shortcutStateIds(values: Record<string, unknown>, extraIds: string[] = []): string[] {
	return [
		"ask",
		"find",
		"visibilityToggle",
		"panelToggle",
		"macCompactToggle",
		...AVOIDANCE_SHORTCUTS,
		...TASK_CYCLE_SHORTCUTS,
		...(intelligenceShortcutAvailable(values) ? [INTELLIGENCE_ID] : []),
		...Object.keys(values)
			.filter((key) => key.startsWith("shortcut.module.") && key !== INTELLIGENCE_KEY)
			.map((key) => `module:${key.slice(16)}`),
		...Object.keys(values)
			.filter((key) => key.startsWith("shortcut.plugin."))
			.map((key) => {
				const value = key.slice("shortcut.plugin.".length);
				const separator = value.lastIndexOf(".");
				return separator > 0 ? `plugin:${value.slice(0, separator)}:${value.slice(separator + 1)}` : "";
			}),
		...extraIds,
	].filter(Boolean);
}

/** How a combination reads: Windows calls Super "Win". */
export const showKeys = (keys: string) =>
	keys
		.replace(/Super/g, "Win")
		.replace(/\bRight\b/g, "→")
		.replace(/\bLeft\b/g, "←");

/** The combination that opens `id` right now, as it reads, if any. */
export function useShortcutKeys(id: ShortcutId): string | null {
	const keys = useProvider<ShortcutsState>(SHORTCUTS_PROVIDER)?.[id]?.keys;
	return keys ? showKeys(keys) : null;
}

const MODIFIER_CODES = ["Control", "Alt", "Shift", "Meta", "OS"];

/** Modifiers held in `e`, in the order the combination is written. */
export function modifiersOf(e: KeyboardEvent): string[] {
	return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(
		(m): m is string => !!m,
	);
}

/**
 * The combination `e` makes, in the backend's syntax: a key plus at least one
 * modifier (function keys may go alone). `null` while only modifiers are held
 * or for keys the backend doesn't know.
 */
export function comboOf(e: KeyboardEvent): string | null {
	if (MODIFIER_CODES.some((m) => e.code.startsWith(m))) return null;
	const key = e.code
		.replace(/^Key([A-Z])$/, "$1")
		.replace(/^Digit(\d)$/, "$1")
		.replace(/^Numpad(\d)$/, "Num$1")
		.replace(/^Arrow(Right|Left)$/, "$1");
	if (!key || key === "Unidentified" || key.startsWith("Intl")) return null;
	const mods = modifiersOf(e);
	if (!mods.length && !/^F\d{1,2}$/.test(key)) return null;
	return [...mods, key].join("+");
}
