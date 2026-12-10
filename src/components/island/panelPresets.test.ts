import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { MARKETPLACE_CATALOG } from "../../../plugins/catalog.source";
import community from "../../../plugins/community.json";
import { hasPluginPlacement } from "../../core/plugins/appearancePlugin";
import { PANEL_PRESET_BY_MODULE, panelPresetFor } from "./panelPresets";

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

test("keeps dense alerts spacious and short previews compact", () => {
	expect(panelPresetFor("music")).toBe("standard");
	expect(panelPresetFor("music", true)).toBe("compact");
	expect(panelPresetFor("activities", true)).toBe("compact");
	expect(panelPresetFor("ai-agents", true)).toBe("spacious");
	expect(panelPresetFor("clipboard", true)).toBe("spacious");
	expect(panelPresetFor("com.island.island-prompter", true)).toBe("spacious");
	expect(panelPresetFor("com.island.island-drop")).toBe("spacious");
	expect(panelPresetFor("com.island.island-drop", true)).toBe("compact");
	expect(panelPresetFor("com.island.timer")).toBe("compact");
	expect(panelPresetFor("com.island.pomodoro")).toBe("compact");
	expect(panelPresetFor("com.unknown.plugin")).toBe("standard");
	expect(panelPresetFor("com.unknown.plugin", true)).toBe("compact");
});
