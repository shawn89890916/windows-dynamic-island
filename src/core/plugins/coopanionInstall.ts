import { command, isTauri } from "../bridge";

const ID = "com.island.coopanion";
const HASH = "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669";

type MarketInstallAction = "plugin-only" | "with-runtime";
type CatalogManifest = { id: string; sha256?: string };

export async function chooseCompanionMarketInstall(
	manifest: CatalogManifest,
	check: (() => Promise<string>) | undefined,
): Promise<MarketInstallAction> {
	if (!check || manifest.id !== ID || manifest.sha256 !== HASH) return "plugin-only";
	const status = await check().catch(() => "unavailable");
	if (status !== "missing") return "plugin-only";
	return "with-runtime";
}

/** Only the pinned marketplace item has a native sidecar. Plugin import never starts a download. */
export async function prepareCompanionMarketInstall(manifest: CatalogManifest) {
	return chooseCompanionMarketInstall(
		manifest,
		isTauri ? () => command<string>("coopanion_provision", { action: "market-status" }) : undefined,
	);
}

export async function installCompanionRuntime() {
	await command<string>("coopanion_provision", { action: "install" });
}
