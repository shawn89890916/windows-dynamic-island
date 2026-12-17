import { expect, test } from "bun:test";
import { displayPluginManifest } from "./petBrand";
import type { PluginManifest } from "./types";

test("Starry Wolf rebrands the old manifest in the UI without altering the signed package identity", () => {
	const legacy = Object.freeze({
		id: "com.island.coopanion",
		name: "Coopanion",
		icon: "PawPrint",
		version: "0.1.1",
		sha256: "a".repeat(64),
		packageUrl: "https://fixture.invalid/unchanged.json",
		settings: [{ key: "allowSidecar", label: "Allow", type: "boolean", default: false }],
	} as PluginManifest);
	const next = displayPluginManifest(legacy);
	expect(next).not.toBe(legacy);
	expect(next.name).toBe("Starry Wolf");
	expect(next.icon).toBe("StarryWolf");
	expect(next.titleKey).toBe("pluginSettings.petWolf");
	expect(next.id).toBe(legacy.id);
	expect(next.sha256).toBe(legacy.sha256);
	expect(next.packageUrl).toBe(legacy.packageUrl);
	expect(next.settings).toBe(legacy.settings);
	expect(legacy.name).toBe("Coopanion");
	const other = { ...legacy, id: "com.island.other" };
	expect(displayPluginManifest(other)).toBe(other);
});
