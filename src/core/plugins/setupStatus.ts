import type { NotificationAccess } from "../../modules/notifications/types";
import type { MessageKey } from "../i18n";
import type { InstalledPlugin } from "./types";

export interface PluginSetupStatus {
	ready: boolean;
	needsSetup: boolean;
	reasonKey?: MessageKey;
}

const GUIDED_SETUP_PLUGINS = new Set([
	"com.island.im-notifications",
	"com.island.vpn",
	"com.island.obsidian",
	"com.island.everything",
	"com.island.weather",
	"com.island.steam-friends",
	"com.island.navopath",
	"com.island.crypto-ticker",
	"com.island.music-story",
]);

function hasText(value: unknown): boolean {
	return typeof value === "string" && value.trim().length > 0;
}

export function pluginSupportsGuidedSetup(id: string): boolean {
	return GUIDED_SETUP_PLUGINS.has(id);
}

export function getPluginSetupStatus(
	plugin: Pick<InstalledPlugin, "manifest" | "customSettings">,
	notifAccess?: NotificationAccess,
): PluginSetupStatus {
	const s = plugin.customSettings ?? {};
	switch (plugin.manifest.id) {
		case "com.island.im-notifications":
			if (notifAccess && notifAccess !== "allowed") {
				return { ready: false, needsSetup: true, reasonKey: "setupUx.reason.imPermission" };
			}
			return { ready: true, needsSetup: false };
		case "com.island.weather":
			if (!hasText(s.city)) {
				return { ready: false, needsSetup: true, reasonKey: "setupUx.reason.weatherCity" };
			}
			return { ready: true, needsSetup: false };
		case "com.island.steam-friends":
			if (!hasText(s.steamApiKey) || !hasText(s.steamId64)) {
				return { ready: false, needsSetup: true, reasonKey: "setupUx.reason.steamKeys" };
			}
			return { ready: true, needsSetup: false };
		case "com.island.obsidian":
			if (!hasText(s.vaultPath) && !hasText(s.vaultName)) {
				return { ready: false, needsSetup: true, reasonKey: "setupUx.reason.obsidianVault" };
			}
			return { ready: true, needsSetup: false };
		case "com.island.navopath":
			if (!hasText(s.token)) {
				return { ready: false, needsSetup: true, reasonKey: "setupUx.reason.navopathToken" };
			}
			return { ready: true, needsSetup: false };
		case "com.island.crypto-ticker":
			if (!s.configured || !hasText(s.symbols)) {
				return { ready: false, needsSetup: true, reasonKey: "setupUx.reason.cryptoSymbols" };
			}
			return { ready: true, needsSetup: false };
		case "com.island.music-story":
			if (!hasText(s.apiKey)) {
				return { ready: false, needsSetup: true, reasonKey: "setupUx.reason.apiKey" };
			}
			return { ready: true, needsSetup: false };
		case "com.island.vpn":
			if (!hasText(s.controllerUrl)) {
				return { ready: false, needsSetup: true, reasonKey: "setupUx.reason.vpnController" };
			}
			return { ready: true, needsSetup: false };
		default:
			return { ready: true, needsSetup: false };
	}
}
