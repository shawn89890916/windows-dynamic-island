import "./fixture.css";
import { createRoot } from "react-dom/client";
import { QuickMemoWidget } from "../src/core/plugins/widgets/QuickMemoWidget";
import { WorkCountdownWidget } from "../src/core/plugins/widgets/WorkCountdownWidget";
import { startSettings } from "../src/core/settings";

const params = new URLSearchParams(location.search);
const lang = params.get("lang") === "en" ? "en" : "zh-CN";
document.documentElement.lang = lang;
const widget = params.get("widget") ?? "memo";
localStorage.setItem("island-settings", JSON.stringify({
	...JSON.parse(localStorage.getItem("island-settings") ?? "{}"),
	"app.language": lang,
	...(widget === "hydration-settings" ? { "hydration.limitHours": true } : {}),
}));
const memoMode = params.get("memo");
const memoItems =
	memoMode === "empty"
		? []
		: memoMode === "long"
			? [
					{
						id: "long-1",
						text:
							lang === "zh-CN"
								? "核对超长任务标题与连续英文标识符superlongidentifierwithoutspaces在320px最窄面板下的折行表现"
								: "Verify very long note text with continuousIdentifierWithoutSpacesInNarrowPanel at 320px width",
						done: false,
					},
					{ id: "long-2", text: lang === "zh-CN" ? "整理本周项目更新" : "Draft this week’s project update", done: false },
					{ id: "long-3", text: lang === "zh-CN" ? "导出设计稿" : "Export the design draft", done: true },
					{ id: "long-4", text: lang === "zh-CN" ? "确认键盘焦点可见" : "Verify visible keyboard focus", done: false },
				]
			: [
					{ id: "one", text: lang === "zh-CN" ? "核对首页的移动端间距" : "Check mobile spacing on the home page", done: false },
					{ id: "two", text: lang === "zh-CN" ? "整理本周的项目更新" : "Draft this week’s project update", done: false },
					{ id: "three", text: lang === "zh-CN" ? "导出设计稿" : "Export the design draft", done: true },
				];
localStorage.setItem("island_memo_items", JSON.stringify(memoItems));
await startSettings();
const root = createRoot(document.getElementById("preview")!);
const packageFile = params.get("package");
if (widget === "starter" || packageFile) {
	const { loadPlugin, unloadPlugin } = await import("../src/core/plugins/runtime");
	const response = await fetch(`./${packageFile ?? "com.example.island-counter.island-plugin.json"}`);
	if (!response.ok) throw Error("Could not load the generated plugin package");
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
	if (Background) throw Error("The generated plugin must not add a background surface");
	const height = Number(params.get("height")) || pkg.manifest.expandedSize?.height || 128;
	root.render(<section className="panel" style={{ height }}><Panel settings={{}} /></section>);
	window.addEventListener("pagehide", () => unloadPlugin(pkg.manifest.id), { once: true });
} else if (widget === "work-settings") {
	const { MARKETPLACE_CATALOG } = await import("../plugins/catalog.source");
	const manifest = MARKETPLACE_CATALOG.find((item) => item.id === "com.island.work-countdown");
	if (!manifest) throw Error("Missing work countdown manifest");
	const installed = JSON.parse(localStorage.getItem("island_installed_plugins") ?? "[]");
	if (!installed.some((item: { manifest?: { id?: string } }) => item.manifest?.id === manifest.id)) {
		localStorage.setItem("island_installed_plugins", JSON.stringify([{
			manifest, installedAt: Date.now(), enabled: true, customSettings: {}, source: "dev",
		}]));
	}
	const { useInstalledPlugins, useResolvedPluginSettings } = await import("../src/core/plugins/registry");
	const { PluginPage } = await import("../src/settings/pages/PluginPage");
	const { MemoryRouter } = await import("react-router");
	function WorkSettings() {
		const plugin = useInstalledPlugins().find((item) => item.manifest.id === manifest?.id);
		const settings = useResolvedPluginSettings(plugin);
		return <>
			<section className="panel" data-widget="countdown"><WorkCountdownWidget settings={settings ?? {}} /></section>
			<PluginPage pluginId={manifest?.id} />
		</>;
	}
	root.render(<MemoryRouter><WorkSettings /></MemoryRouter>);
} else if (widget === "hydration-settings") {
	const { useSetting } = await import("../src/core/settings");
	const { HydrationSettings } = await import("../src/modules/hydration/components/HydrationSettings");
	const { hydrationReminderStart, hydrationReminderEnd } = await import("../src/modules/hydration/settings");
	const { getReminderSchedule } = await import("../src/modules/hydration/reminderSchedule");
	function HydrationSettingsPreview() {
		const start = useSetting(hydrationReminderStart);
		const end = useSetting(hydrationReminderEnd);
		const now = Date.now();
		const due = getReminderSchedule(now + 30 * 60_000, now, start, end);
		const deadline = new Date(due.deadline);
		return <><HydrationSettings /><output data-testid="scheduled-hydration">{deadline.toISOString()}</output></>;
	}
	root.render(<HydrationSettingsPreview />);
} else {
	const memo = widget !== "countdown";
	root.render(
		<section className="panel" data-widget={memo ? "memo" : "countdown"} data-candidate={params.get("candidate")}>
			{memo ? <QuickMemoWidget settings={{}} /> : <WorkCountdownWidget settings={{}} />}
		</section>,
	);
}
