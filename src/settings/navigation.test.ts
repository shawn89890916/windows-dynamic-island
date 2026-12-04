import { expect, test } from "bun:test";
import {
	consumeSettingsNavigation,
	discardSettingsNavigation,
	resolveSettingsRoute,
	SETTINGS_NAVIGATION_KEY,
} from "./navigation";

test("relaunching resets a previously opened Pomodoro settings page to home", () => {
	expect(resolveSettingsRoute("/plugins/com.island.pomodoro", null, true)).toBe("/");
});

test("explicit plugin navigation still opens the requested page", () => {
	expect(resolveSettingsRoute("/", "/plugins/com.island.pomodoro")).toBe("/plugins/com.island.pomodoro");
});

test("a leftover plugin navigation does not restore after cold startup", () => {
	const values = new Map([
		[SETTINGS_NAVIGATION_KEY, "/plugins/com.island.pomodoro"],
		["island_pomodoro_state", "timer and history"],
	]);
	const storage = {
		getItem: (key: string) => values.get(key) ?? null,
		removeItem: (key: string) => values.delete(key),
	};
	discardSettingsNavigation(storage);
	expect(resolveSettingsRoute("/", consumeSettingsNavigation(storage))).toBe("/");
	expect(values.get("island_pomodoro_state")).toBe("timer and history");

	values.set(SETTINGS_NAVIGATION_KEY, "/plugins/com.island.pomodoro");
	expect(consumeSettingsNavigation(storage)).toBe("/plugins/com.island.pomodoro");
	expect(consumeSettingsNavigation(storage)).toBeNull();
});
