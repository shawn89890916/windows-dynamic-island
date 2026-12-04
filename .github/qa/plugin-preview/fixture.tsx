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
const memo = params.get("widget") !== "countdown";
createRoot(document.getElementById("preview")!).render(
	<section className="panel" data-widget={memo ? "memo" : "countdown"} data-candidate={params.get("candidate")}>
		{memo ? <QuickMemoWidget settings={{}} /> : <WorkCountdownWidget settings={{}} />}
	</section>,
);
