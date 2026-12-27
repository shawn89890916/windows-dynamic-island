import { expect, test } from "bun:test";
import {
	displayIslandSizePercent,
	generalSettings,
	islandSizeSettings,
	migrateRetiredSettingsPreferences,
	panelWidthSetting,
	readExpandedPanelWidth,
	readIslandSize,
	readNumberSetting,
	readPanelWidth,
	readSetting,
	storeIslandSizePercent,
	taskCountSetting,
	topMarginSetting,
} from "./settings";

test("background scan speed preserves saved profiles and defaults to balanced", () => {
	const setting = generalSettings.backgroundScanSpeed;
	expect(setting.key).toBe("app.backgroundScanSpeed");
	expect(readSetting({}, setting)).toBe("balanced");
	for (const profile of ["highEfficiency", "balanced", "powerSaving"] as const) {
		expect(readSetting({ [setting.key]: profile }, setting)).toBe(profile);
	}
});

test("island scale settings accept values above the old percentage cap", () => {
	expect(
		readNumberSetting(
			{ "island.size.dynamic.collapsed.widthPercent": 240 },
			{
				key: "island.size.dynamic.collapsed.widthPercent",
				label: "settings.islandWidth.label",
				default: 100,
				min: 1,
			},
		),
	).toBe(240);
});

test("idle, active and expanded sizes are independent for both island styles", () => {
	const values = {
		"island.widthPercent": 120,
		"island.heightPercent": 95,
		"island.size.dynamic.idle.heightPercent": 75,
		"island.size.windows.idle.heightPercent": 25,
		"island.size.windows.collapsed.widthPercent": 160,
		"island.size.windows.expanded.widthPercent": 180,
	};
	expect(readIslandSize(values, "dynamic", "idle")).toEqual({ width: 100, height: 75 });
	expect(readIslandSize(values, "dynamic", "collapsed")).toEqual({ width: 120, height: 95 });
	expect(readIslandSize(values, "windows", "idle")).toEqual({ width: 40, height: 100 });
	expect(readIslandSize(values, "windows", "collapsed")).toEqual({ width: 160, height: 100 });
	expect(readIslandSize(values, "windows", "expanded")).toEqual({ width: 180, height: 100 });
});

test("the screenshot profile and fresh Windows settings show 100% at the same rendered size", () => {
	const profile = {
		"island.size.windows.idle.widthPercent": 40,
		"island.size.windows.idle.heightPercent": 90,
		"island.size.windows.collapsed.widthPercent": 60,
		"island.size.windows.collapsed.heightPercent": 90,
		"island.size.windows.expanded.widthPercent": 80,
		"island.size.windows.expanded.heightPercent": 100,
		"island.widthPercent": 100,
		"island.topMargin": -4,
	};
	for (const [mode, expectedScale] of [
		["idle", { width: 40, height: 100 }],
		["collapsed", { width: 60, height: 100 }],
		["expanded", { width: 80, height: 100 }],
	] as const) {
		const defs = islandSizeSettings("windows", mode);
		for (const values of [profile, {}]) {
			const scale = readIslandSize(values, "windows", mode);
			expect(scale).toEqual(expectedScale);
			expect(displayIslandSizePercent(defs.width, scale.width)).toBe(100);
			expect(displayIslandSizePercent(defs.height, scale.height)).toBe(100);
		}
	}
	const top = topMarginSetting("windows");
	expect(readNumberSetting(profile, top)).toBe(-4);
	expect(readNumberSetting({}, top) - top.default).toBe(0);
	const notch = topMarginSetting("dynamic");
	expect(readNumberSetting({ ...profile, "island.topMargin": 48 }, notch)).toBe(0);
	expect(readNumberSetting({ "island.notchTopMargin": 18 }, notch)).toBe(18);
});

test("editing and resetting normalized sizes still uses the same storage units", () => {
	const { width } = islandSizeSettings("windows", "idle");
	expect(displayIslandSizePercent(width, 52)).toBe(130);
	expect(storeIslandSizePercent(width, 125)).toBe(50);
	expect(storeIslandSizePercent(width, 100)).toBe(40);
	expect(storeIslandSizePercent(islandSizeSettings("dynamic", "collapsed").height, 0.5)).toBe(1);
	expect(readIslandSize({}, "dynamic", "idle")).toEqual({ width: 100, height: 100 });
});

test("removed settings preferences migrate to Modern and Dark without changing user settings", () => {
	const original = {
		"appearance.settingsInterface": "classic",
		"appearance.settingsTheme": "light",
		"appearance.style": "windows",
		"island.widthPercent": 135,
	};
	const migrated = migrateRetiredSettingsPreferences(original);
	expect(migrated).toEqual({
		...original,
		"appearance.settingsInterface": "modern",
		"appearance.settingsTheme": "dark",
	});
	expect(original["appearance.settingsInterface"]).toBe("classic");
	expect(original["appearance.settingsTheme"]).toBe("light");
});

test("removed settings migration is a no-op for new installs and current preferences", () => {
	const empty = {};
	expect(migrateRetiredSettingsPreferences(empty)).toBe(empty);
	const current = { "appearance.settingsInterface": "modern", "appearance.settingsTheme": "dark" };
	expect(migrateRetiredSettingsPreferences(current)).toBe(current);
});

test("one panel width wins over legacy style, density and collapsed dimensions", () => {
	expect(readPanelWidth({})).toBe(600);
	expect(readPanelWidth({ "island.size.windows.expanded.widthPercent": 120 })).toBe(672);
	for (const style of ["windows", "dynamic"]) {
		expect(
			readPanelWidth({
				"appearance.style": style,
				[panelWidthSetting.key]: 510,
				"island.size.windows.expanded.uniformPercent": 115,
				"island.size.dynamic.collapsed.widthPercent": 180,
			}),
		).toBe(510);
	}
});

test("adaptive expanded width is optional and never exceeds the configured panel width", () => {
	const adaptive = generalSettings.adaptiveWidth;
	expect(adaptive.key).toBe("island.adaptiveWidth");
	expect(readSetting({}, adaptive)).toBe(true);
	expect(readExpandedPanelWidth({}, 480)).toBe(480);
	expect(readExpandedPanelWidth({ [adaptive.key]: false }, 480)).toBe(600);
	expect(readExpandedPanelWidth({ [adaptive.key]: true }, 480)).toBe(480);
	expect(readExpandedPanelWidth({ [adaptive.key]: true }, 560)).toBe(560);
	expect(readExpandedPanelWidth({ [adaptive.key]: true }, 640)).toBe(600);
	expect(readExpandedPanelWidth({ [adaptive.key]: true, [panelWidthSetting.key]: 420 }, 560)).toBe(420);
	expect(readExpandedPanelWidth({ [adaptive.key]: true }, 260)).toBe(panelWidthSetting.min);
});
test("visible task count is capped at three while preserving one and two task choices", () => {
	expect([taskCountSetting.min, taskCountSetting.max]).toEqual([1, 3]);
	expect(readNumberSetting({}, taskCountSetting)).toBe(1);
	expect(readNumberSetting({ [taskCountSetting.key]: 2 }, taskCountSetting)).toBe(2);
	expect(readNumberSetting({ [taskCountSetting.key]: 8 }, taskCountSetting)).toBe(3);
});
