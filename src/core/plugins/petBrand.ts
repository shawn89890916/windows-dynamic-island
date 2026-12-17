import type { PluginManifest } from "./types";

const petId = "com.island.coopanion";

/** UI projection only; shared IDs, package metadata, permissions and persisted manifests are untouched. */
export function displayPluginManifest(manifest: PluginManifest): PluginManifest {
	if (manifest.id !== petId) return manifest;
	return {
		...manifest,
		name: "Starry Wolf",
		titleKey: "pluginSettings.petWolf",
		descKey: "pluginSettings.starryWolfDescription",
		description: "A desktop pet that docks beside Island. Powered by the Coopanion runtime.",
		icon: "StarryWolf",
	};
}
