import { command, isTauri } from "../bridge";
import type { Translate } from "../i18n";

const ID = "com.island.coopanion";
const HASH = "b28e8b6fe5514e78fda68363724f345758172abc6f29e3c6a3ff764d77499cb8";

type MarketInstallAction = "plugin-only" | "with-runtime" | "cancelled";
type CatalogManifest = { id: string; sha256?: string };

export async function chooseCompanionMarketInstall(
	manifest: CatalogManifest,
	check: (() => Promise<string>) | undefined,
	confirm: () => boolean,
): Promise<MarketInstallAction> {
	if (!check || manifest.id !== ID || manifest.sha256 !== HASH) return "plugin-only";
	const status = await check().catch(() => "unavailable");
	if (status !== "missing") return "plugin-only";
	return confirm() ? "with-runtime" : "cancelled";
}

/** Only the pinned marketplace item has a native sidecar. Plugin import never starts a download. */
export async function prepareCompanionMarketInstall(manifest: CatalogManifest, t: Translate) {
	return chooseCompanionMarketInstall(
		manifest,
		isTauri ? () => command<string>("coopanion_provision", { action: "market-status" }) : undefined,
		() => window.confirm(t("pluginSettings.companionMarketConfirm")),
	);
}

export async function installCompanionRuntime() {
	await command<string>("coopanion_provision", { action: "install" });
}
