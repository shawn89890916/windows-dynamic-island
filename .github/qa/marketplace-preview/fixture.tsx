import "../../../src/styles.css";
import { createElement, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import catalog from "../../../plugins/catalog.json";
import { widgetEntries } from "../../../plugins/widget-entries";
import { startSettings } from "../../../src/core/settings";
import { SettingsApp } from "../../../src/settings/SettingsApp";
import { previewSettings } from "./samples";

const query = new URLSearchParams(location.search);
const id = query.get("plugin");
const root = createRoot(document.getElementById("root")!);
const defaults = { "app.language": query.get("lang") ?? "en", "app.automaticUpdates": false };
const modules = import.meta.glob<Record<string, ComponentType<{ settings: Record<string, unknown> }>>>(
	"../../../src/core/plugins/widgets/*Widget.tsx",
);

if (id) {
	const plugin = catalog.plugins.find((entry) => entry.id === id);
	const name = widgetEntries[id];
	if (!plugin || !name || !modules["../../../src/core/plugins/widgets/" + name + ".tsx"]) throw new Error("Preview unavailable for " + id);
	const settings = await previewSettings(id, query.get("state") ?? "default");
	const pluginSettings = { ...Object.fromEntries((plugin.settings ?? []).map(({ key, default: value }) => [key, value])), ...settings.plugin };
	localStorage.setItem("island-settings", JSON.stringify({ ...defaults, ...settings.host }));
	await startSettings();
	const entry = await modules["../../../src/core/plugins/widgets/" + name + ".tsx"]();
	const Widget = entry[name];
	root.render(<div style={{ width:"100vw",height:"100vh",background:"#161620",display:"grid",placeItems:"center" }}>
		<section data-plugin-frame style={{ background:"#050507",color:"#fafaff",borderRadius:26,padding:24,width:"min(93%, 780px)",height:"min(85%, 490px)",overflow:"auto" }}>
			{createElement(Widget, { settings: pluginSettings })}
		</section>
	</div>);
} else {
	const selection = query.get("route") ?? "/marketplace";
	const previews = await fetch("./preview-index.json").then((r) => r.ok ? r.json() : {}).catch(() => ({}));
	const plugins = catalog.plugins.map((entry) => {
		const assets = previews[entry.id] ?? [];
		const screenshots = assets.map((shot: { image: string; thumbnail: string; caption?: string }) => ({
			...shot,
			image: location.origin + "/.github/qa/marketplace-preview/assets/" + shot.image,
			thumbnail: location.origin + "/.github/qa/marketplace-preview/assets/" + shot.thumbnail,
		}));
		return { ...entry, cover: screenshots[0], screenshots };
	});
	localStorage.setItem("island-settings", JSON.stringify(defaults));
	localStorage.setItem("island_plugin_catalog_v1", JSON.stringify(plugins));
	window.addEventListener("unhandledrejection", (event) => console.error(event.reason));
	const fetchReal = window.fetch.bind(window);
	window.fetch = async (input, init) => String(input).includes("windows-dynamic-island/main/plugins/catalog.json")
		? new Response(JSON.stringify({ formatVersion: 1, plugins }))
		: fetchReal(input, init);
	await startSettings();
	root.render(<div style={{ height:"100vh",width:"100vw" }}><SettingsApp initialRoute={selection} /></div>);
}
