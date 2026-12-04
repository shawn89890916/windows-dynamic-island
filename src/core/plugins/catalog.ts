import { useEffect, useSyncExternalStore } from "react";
import { command, isTauri } from "../bridge";
import { pluginSettings, useSetting } from "../settings";
import type { InstalledPlugin, PluginManifest } from "./types";

const CACHE = "island_plugin_catalog_v1";
const CATALOG_URL = "https://raw.githubusercontent.com/shawn89890916/windows-dynamic-island/main/plugins/catalog.json";
function cached(): PluginManifest[] {
	try {
		return JSON.parse(localStorage.getItem(CACHE) || "[]");
	} catch {
		return [];
	}
}
// Metadata only. Executable plugin code is fetched separately on installation.
export let MARKETPLACE_CATALOG: PluginManifest[] = cached();
let error: string | null = null;
let pending: Promise<boolean> | null = null;
const listeners = new Set<() => void>();
let revision = 0;
const notify = () => {
	revision += 1;
	for (const listener of listeners) listener();
};
if (typeof window !== "undefined") {
	window.addEventListener("storage", (event) => {
		if (event.key !== CACHE) return;
		MARKETPLACE_CATALOG = cached();
		notify();
	});
}

export function refreshCatalog(): Promise<boolean> {
	if (pending) return pending;
	error = null;
	pending = (async () => {
		const index = isTauri
			? await command<{ formatVersion: number; plugins: PluginManifest[] }>("plugin_catalog")
			: await fetch(CATALOG_URL, { signal: AbortSignal.timeout(30000) }).then((r) => {
					if (!r.ok) throw Error(`插件目录 HTTP ${r.status}`);
					return r.json();
				});
		if (index.formatVersion !== 1 || !Array.isArray(index.plugins)) throw Error("插件目录格式无效");
		MARKETPLACE_CATALOG = index.plugins.filter(
			(p: PluginManifest) => p.id && (p.sdkVersion === 1 || p.sdkVersion === 2) && p.packageUrl && p.sha256,
		);
		localStorage.setItem(CACHE, JSON.stringify(MARKETPLACE_CATALOG));
		return true;
	})()
		.catch((err: unknown) => {
			error = err instanceof Error ? err.message : String(err);
			return false;
		})
		.finally(() => {
			pending = null;
			notify();
		});
	notify();
	return pending;
}
export function useCatalog() {
	useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => revision,
	);
	return { catalog: MARKETPLACE_CATALOG, error, loading: pending !== null, refresh: refreshCatalog };
}

const CHECK_INTERVAL = 6 * 60 * 60 * 1000;

/** The Island window owns scheduled checks, including while Settings is closed. */
export function useAutomaticPluginChecks(plugins: InstalledPlugin[]) {
	const automatic = useSetting(pluginSettings.automaticChecks);
	const hasMarketplacePlugins = plugins.some((plugin) => plugin.source === "marketplace");
	useEffect(() => {
		if (!automatic || !hasMarketplacePlugins) return;
		const check = () => void refreshCatalog();
		check();
		const timer = window.setInterval(check, CHECK_INTERVAL);
		return () => window.clearInterval(timer);
	}, [automatic, hasMarketplacePlugins]);
}
