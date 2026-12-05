import "../src/styles.css";
import { createRoot } from "react-dom/client";
import { startSettings } from "../src/core/settings";
import { HydrationPanel } from "../src/modules/hydration/components/HydrationPanel";

const params = new URLSearchParams(location.search);
const lang = params.get("lang") ?? "en";
document.documentElement.lang = lang;
localStorage.setItem("island-settings", JSON.stringify({ "app.language": lang }));
await startSettings();
const events: string[] = [];
Object.assign(window, { events });
createRoot(document.getElementById("root")!).render(
	<div style={{ width: Number(params.get("width")), height: Number(params.get("height")), color: "white", background: "#090909", overflow: "hidden" }}>
		<HydrationPanel
			deadline={Date.now()}
			pausedRemaining={null}
			due
			onConfirm={() => events.push("confirm")}
			onSnooze={() => events.push("snooze")}
			onStart={() => {}}
			onResume={() => {}}
			onPause={() => {}}
		/>
	</div>,
);
