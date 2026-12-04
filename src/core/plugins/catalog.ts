import { useEffect, useSyncExternalStore } from "react";
import { command, isTauri } from "../bridge";
import { pluginSettings, useSetting } from "../settings";
import type { InstalledPlugin, PluginManifest } from "./types";

const CACHE = "island_plugin_catalog_v1";
const CATALOG_URL = "https://raw.githubusercontent.com/shawn89890916/windows-dynamic-island/main/plugins/catalog.json";
function cached(): PluginManifest[] {
	try {
		const value = JSON.parse(localStorage.getItem(CACHE) || "[]");
		return Array.isArray(value) ? value : [];
	} catch {
		return [];
	}
}
// Metadata only. Executable plugin code is fetched separately on installation.
export let MARKETPLACE_CATALOG: PluginManifest[] = cached();
type CatalogResult = "success" | "fallback" | "error";
let pending: Promise<CatalogResult> | null = null;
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

export function refreshCatalog(): Promise<CatalogResult> {
	if (pending) return pending;
	pending = (async () => {
		const index = isTauri
			? await command<{ formatVersion: number; plugins: PluginManifest[]; fallback?: boolean }>("plugin_catalog")
			: await fetch(CATALOG_URL, { signal: AbortSignal.timeout(30000) }).then((r) => {
					if (!r.ok) throw Error(`插件目录 HTTP ${r.status}`);
					return r.json();
				});
		if (index.formatVersion !== 1 || !Array.isArray(index.plugins)) throw Error("插件目录格式无效");
		const catalog = index.plugins.filter(
			(p: PluginManifest) => p.id && (p.sdkVersion === 1 || p.sdkVersion === 2) && p.packageUrl && p.sha256,
		);
		if (index.fallback) {
			if (MARKETPLACE_CATALOG.length === 0) MARKETPLACE_CATALOG = catalog;
			return "fallback" as const;
		}
		MARKETPLACE_CATALOG = catalog;
		try {
			localStorage.setItem(CACHE, JSON.stringify(catalog));
		} catch {
			// A full or disabled cache should not turn a successful request into an error.
		}
		return "success" as const;
	})()
		.catch(() => "error" as const)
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
	return { catalog: MARKETPLACE_CATALOG, loading: pending !== null, refresh: refreshCatalog };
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
