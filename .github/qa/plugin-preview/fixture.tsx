import "./fixture.css";
import { createRoot } from "react-dom/client";
import { QuickMemoWidget } from "../src/core/plugins/widgets/QuickMemoWidget";
import { WorkCountdownWidget } from "../src/core/plugins/widgets/WorkCountdownWidget";
import { startSettings } from "../src/core/settings";

const params = new URLSearchParams(location.search);
const lang = params.get("lang") === "en" ? "en" : "zh-CN";
document.documentElement.lang = lang;
localStorage.setItem("island-settings", JSON.stringify({ "app.language": lang }));
localStorage.setItem("island_memo_items", JSON.stringify([
	{ id: "one", text: lang === "zh-CN" ? "核对首页的移动端间距" : "Check mobile spacing on the home page", done: false },
	{ id: "two", text: lang === "zh-CN" ? "整理本周的项目更新" : "Draft this week’s project update", done: false },
	{ id: "three", text: lang === "zh-CN" ? "导出设计稿" : "Export the design draft", done: true },
]));
await startSettings();
const widget = params.get("widget") ?? "memo";
const root = createRoot(document.getElementById("preview")!);
if (widget === "starter") {
	const { loadPlugin, unloadPlugin } = await import("../src/core/plugins/runtime");
	const response = await fetch("./com.example.island-counter.island-plugin.json");
	if (!response.ok) throw Error("Could not load the generated starter package");
	const bytes = await response.arrayBuffer();
	const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
		(byte) => byte.toString(16).padStart(2, "0")).join("");
	const pkg = JSON.parse(new TextDecoder().decode(bytes));
	localStorage.setItem(`island_plugin_package_${pkg.manifest.id}`, JSON.stringify({ ...pkg, sha256 }));
	const { Panel, Background } = await loadPlugin({
		manifest: pkg.manifest,
		packageSha256: sha256,
		installedAt: Date.now(),
		enabled: true,
		customSettings: {},
		source: "local",
	});
	if (Background) throw Error("The starter must not add a background surface");
	root.render(<section className="panel" style={{ height: 128 }}><Panel settings={{}} /></section>);
	window.addEventListener("pagehide", () => unloadPlugin(pkg.manifest.id), { once: true });
} else {
	const memo = widget !== "countdown";
	root.render(
		<section className="panel" data-widget={memo ? "memo" : "countdown"} data-candidate={params.get("candidate")}>
			{memo ? <QuickMemoWidget settings={{}} /> : <WorkCountdownWidget settings={{}} />}
		</section>,
	);
}
