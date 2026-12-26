import "../src/styles.css";
import { useCallback, useState } from "react";
import { IslandContext, useIsland } from "../src/core/island";
import { createRoot } from "react-dom/client";
import { ExpandedPanelLayout, PanelMeasurement, usePanelHeight } from "../src/components/island/ExpandedPanelLayout";
import { PANEL_PRESETS, panelPresetFor } from "../src/components/island/panelPresets";
import { expandedDimensions, sizeKey } from "../src/core/moduleSizes";
import { loadPlugin, unloadPlugin } from "../src/core/plugins/runtime";
import { generalSettings, panelWidthSetting, startSettings } from "../src/core/settings";

const params = new URLSearchParams(location.search);
const lang = params.get("lang") === "en" ? "en" : "zh-CN";
document.documentElement.lang = lang;
const widget = params.get("widget")!;
const packages = new Map([
	["memo", "com.island.quick-memo-1.1.2"],
	["countdown", "com.island.work-countdown-1.1.6"],
	["starter", "com.example.island-counter"],
	["lap", "com.example.island-lap-timer"],
]);
const file = packages.get(widget);
if (!file) throw Error("Unknown preview");
const response = await fetch(`../plugins/dist/${file}.island-plugin.json`);
if (!response.ok) throw Error(file);
const bytes = await response.arrayBuffer();
const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
	(byte) => byte.toString(16).padStart(2, "0")).join("");
const pkg = JSON.parse(new TextDecoder().decode(bytes));
const id = pkg.manifest.id;
const mode = params.get("mode");
const settings = {
	"app.language": lang,
	[generalSettings.adaptiveWidth.key]: mode !== "default",
	[panelWidthSetting.key]: mode === "narrow" ? 320 : mode === "default" ? 600 : 640,
	[sizeKey]: mode === "custom" ? { [id]: { width: 448, height: 196 } } : {},
};
localStorage.setItem("island-settings", JSON.stringify(settings));
localStorage.setItem("island_memo_items", "[]");
localStorage.setItem(`island_plugin_package_${id}`, JSON.stringify({ ...pkg, sha256 }));
await startSettings();
const { Panel, Background } = await loadPlugin({
	manifest: pkg.manifest,
	packageSha256: sha256,
	installedAt: Date.now(),
	enabled: true,
	customSettings: {},
	source: "local",
});
if (id.startsWith("com.example.") && Background) throw Error("Unexpected background");
window.addEventListener("pagehide", () => unloadPlugin(id), { once: true });

function Preview() {
	const island = useIsland();
	const [summary, setSummary] = useState<boolean>();
	const setPanelSummary = useCallback((moduleId: string, value?: boolean) => {
		if (moduleId === id) setSummary(value);
	}, []);
	const preset = PANEL_PRESETS[panelPresetFor(id, false, summary)];
	const panel = usePanelHeight(id, preset.height, 100);
	const { width, height, fixedHeight } = expandedDimensions(settings, id, { width: preset.width, height: panel.height });
	return (
		<div className="island-panel-shell flex min-h-0 flex-col overflow-hidden"
			style={{ width, height, background: "var(--island)", color: "var(--text)" }}
			data-custom-height={fixedHeight || undefined}>
			<PanelMeasurement.Provider value={panel.report}>
				<ExpandedPanelLayout panelKey={id} duration={0}>
					<IslandContext.Provider value={{ ...island, tab: id, mode: "expanded", setPanelSummary }}>
						<Panel settings={{}} />
					</IslandContext.Provider>
				</ExpandedPanelLayout>
			</PanelMeasurement.Provider>
		</div>
	);
}
createRoot(document.getElementById("root")!).render(<Preview />);
