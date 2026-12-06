import { expect, test } from "bun:test";
import { getPluginSetupStatus, pluginSupportsGuidedSetup } from "./setupStatus";
import type { InstalledPlugin } from "./types";

function makePlugin(id: string, customSettings: Record<string, unknown> = {}): InstalledPlugin {
	return {
		manifest: {
			id,
			name: id,
			version: "1.0.0",
			description: "",
			author: { name: "Test" },
			category: "tools",
			icon: "Puzzle",
		},
		installedAt: 1,
		enabled: true,
		customSettings,
		source: "marketplace",
	};
}

test("getPluginSetupStatus reports missing credentials, paths, or IM permissions", () => {
	expect(getPluginSetupStatus(makePlugin("com.island.im-notifications"), "noIdentity")).toEqual({
		ready: false,
		needsSetup: true,
		reasonKey: "setupUx.reason.imPermission",
	});
	expect(getPluginSetupStatus(makePlugin("com.island.im-notifications"), "allowed")).toEqual({
		ready: true,
		needsSetup: false,
	});

	expect(getPluginSetupStatus(makePlugin("com.island.weather", { city: "  " })).needsSetup).toBe(true);
	expect(getPluginSetupStatus(makePlugin("com.island.weather", { city: "Beijing" })).ready).toBe(true);

	expect(getPluginSetupStatus(makePlugin("com.island.steam-friends", { steamApiKey: "k" })).needsSetup).toBe(true);
	expect(
		getPluginSetupStatus(makePlugin("com.island.steam-friends", { steamApiKey: "k", steamId64: "7656119" })).ready,
	).toBe(true);

	expect(getPluginSetupStatus(makePlugin("com.island.obsidian", {})).needsSetup).toBe(true);
	expect(getPluginSetupStatus(makePlugin("com.island.obsidian", { vaultPath: "D:\\Vault" })).ready).toBe(true);

	expect(getPluginSetupStatus(makePlugin("com.island.crypto-ticker", { symbols: "BTC" })).needsSetup).toBe(true);
	expect(getPluginSetupStatus(makePlugin("com.island.crypto-ticker", { configured: true, symbols: "BTC" })).ready).toBe(
		true,
	);

	expect(getPluginSetupStatus(makePlugin("com.island.vpn", { controllerUrl: "" })).needsSetup).toBe(true);
	expect(getPluginSetupStatus(makePlugin("com.island.vpn", { controllerUrl: "http://127.0.0.1:9090" })).ready).toBe(
		true,
	);

	expect(getPluginSetupStatus(makePlugin("com.island.pomodoro", {})).ready).toBe(true);
});

test("pluginSupportsGuidedSetup covers key configurable plugins", () => {
	expect(pluginSupportsGuidedSetup("com.island.vpn")).toBe(true);
	expect(pluginSupportsGuidedSetup("com.island.im-notifications")).toBe(true);
	expect(pluginSupportsGuidedSetup("com.island.pomodoro")).toBe(false);
});
