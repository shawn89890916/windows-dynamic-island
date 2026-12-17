import { useEffect, useSyncExternalStore } from "react";
import { command, isTauri } from "../bridge";
import { pluginSettings, useSetting } from "../settings";
import { MIRROR_CATALOG } from "./official-mirror";
import { displayPluginManifest } from "./petBrand";
import type { InstalledPlugin, PluginManifest } from "./types";

const CACHE = "island_plugin_catalog_v1";
const CATALOG_URL = "https://raw.githubusercontent.com/shawn89890916/windows-dynamic-island/main/plugins/catalog.json";
function cached(): PluginManifest[] {
	try {
		const value = JSON.parse(localStorage.getItem(CACHE) || "[]");
		return Array.isArray(value) ? value.filter((p) => p && typeof p.id === "string").map(displayPluginManifest) : [];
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

type CatalogIndex = { formatVersion: number; plugins: PluginManifest[]; fallback?: boolean; mirrorSyncedAt?: number };

async function readBrowserCatalog(): Promise<CatalogIndex> {
	const read = async (url: string, timeout: number): Promise<CatalogIndex> => {
		const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
		if (!response.ok) throw Error(`插件目录 HTTP ${response.status}`);
		const value = await response.json();
		if (value.formatVersion !== 1 || !Array.isArray(value.plugins) || value.plugins.length === 0)
			throw Error("插件目录格式无效");
		return value;
	};
	const mirror = await read(MIRROR_CATALOG, 5000).catch(() => null);
	const age = Date.now() - (mirror?.mirrorSyncedAt ?? 0);
	if (mirror && age >= 0 && age < 24 * 60 * 60 * 1000) return mirror;
	try {
		return await read(CATALOG_URL, 8000);
	} catch (error) {
		if (mirror) return { ...mirror, fallback: true };
		throw error;
	}
}

export function refreshCatalog(): Promise<CatalogResult> {
	if (pending) return pending;
	pending = (async () => {
		const index = isTauri ? await command<CatalogIndex>("plugin_catalog") : await readBrowserCatalog();
		if (index.formatVersion !== 1 || !Array.isArray(index.plugins)) throw Error("插件目录格式无效");
		const catalog = index.plugins
			.filter((p: PluginManifest) => p.id && (p.sdkVersion === 1 || p.sdkVersion === 2) && p.packageUrl && p.sha256)
			.map(displayPluginManifest);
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
