import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { MARKETPLACE_CATALOG } from "../../../plugins/catalog.source";
import community from "../../../plugins/community.json";
import { hasPluginPlacement } from "../../core/plugins/appearancePlugin";
import { generalSettings, panelWidthSetting, readExpandedPanelWidth } from "../../core/settings";
import { PANEL_PRESET_BY_MODULE, PANEL_PRESETS, panelPresetFor, SPECIAL_PANEL_PRESETS } from "./panelPresets";

test("assigns a preset to every built-in module and placeable marketplace plugin", () => {
	const plugins = MARKETPLACE_CATALOG.filter(hasPluginPlacement);
	const directory = new URL("../../modules/", import.meta.url);
	const registry = readFileSync(new URL("index.ts", directory), "utf8");
	const modules = Array.from(registry.matchAll(/^import \{ \w+Module \} from "(\.\/[^"]+)";$/gm), ([, location]) => {
		const definition = readFileSync(new URL(`${location}/index.tsx`, directory), "utf8");
		const id = definition.match(/^\s*id: "([^"]+)",/m)?.[1];
		if (!id) throw new Error("Built-in module declaration is missing an ID");
		return id;
	});
	const expected = [...modules, ...[...plugins, ...community].map(({ id }) => id), "launcher"];
	expect(Object.keys(PANEL_PRESET_BY_MODULE).sort()).toEqual(expected.sort());
});

test("uses shared tokens for short views and preserves room for detailed views", () => {
	for (const id of [
		"com.island.quick-memo",
		"com.island.schedule-assistant",
		"com.island.island-prompter",
		"com.island.uniscout",
	]) {
		expect(panelPresetFor(id, false, true)).toBe("compact");
		expect(panelPresetFor(id, false, false)).toBe("spacious");
	}
	for (const id of ["com.island.ai-hub", "com.island.island-drop", "com.island.navopath", "com.island.music-story"]) {
		expect(panelPresetFor(id, false, true)).toBe("standard");
		expect(panelPresetFor(id, false, false)).toBe("spacious");
	}
	expect(panelPresetFor("com.island.weather", false, false)).toBe("standard");
	expect(panelPresetFor("com.island.crypto-ticker", false, false)).toBe("standard");
	expect(panelPresetFor("com.island.island-drop", true, false)).toBe("standard");
	expect(panelPresetFor("com.island.im-notifications", true, false)).toBe("compact");
	expect(panelPresetFor("com.island.desktop-glass")).toBe("compact");
	expect(panelPresetFor("com.island.quick-memo")).toBe("spacious");
});

test("keeps dense alerts spacious and short previews compact", () => {
	expect(panelPresetFor("music")).toBe("standard");
	expect(panelPresetFor("music", true)).toBe("compact");
	expect(panelPresetFor("activities", true)).toBe("compact");
	expect(panelPresetFor("ai-agents", true)).toBe("spacious");
	expect(panelPresetFor("clipboard", true)).toBe("spacious");
	expect(panelPresetFor("com.island.island-prompter", true)).toBe("spacious");
	expect(panelPresetFor("com.island.island-drop")).toBe("spacious");
	expect(panelPresetFor("com.island.island-drop", true)).toBe("compact");
	expect(panelPresetFor("com.island.timer")).toBe("standard");
	expect(panelPresetFor("com.island.pomodoro")).toBe("compact");
	expect(panelPresetFor("com.unknown.plugin")).toBe("standard");
	expect(panelPresetFor("com.unknown.plugin", true)).toBe("compact");
});

test("preserves the 0.9.77 expanded width tiers for adaptive panels", () => {
	expect(PANEL_PRESETS.compact.width).toBe(480);
	expect(PANEL_PRESETS.standard.width).toBe(560);
	expect(PANEL_PRESETS.spacious.width).toBe(640);
	expect(new Set(Object.values(PANEL_PRESETS).map(({ width }) => width)).size).toBe(3);
});

test("respects adaptive limits for 0.9.77 music and monitor panels", () => {
	const on = { [generalSettings.adaptiveWidth.key]: true };
	const width = SPECIAL_PANEL_PRESETS.music.width;
	expect(readExpandedPanelWidth(on, width)).toBe(520);
	expect(readExpandedPanelWidth({ ...on, [panelWidthSetting.key]: 480 }, width)).toBe(480);
	expect(readExpandedPanelWidth({ [generalSettings.adaptiveWidth.key]: false }, width)).toBe(600);
	expect(SPECIAL_PANEL_PRESETS["music-preview"].width).toBe(440);
	expect(PANEL_PRESETS[panelPresetFor("monitor")].width).toBe(560);
	expect(panelPresetFor("monitor", true)).toBe("compact");
});
