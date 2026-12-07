import { SCHEDULE_KEY, weekday } from "../../../src/core/plugins/widgets/schedule/model";
import type { TimerState } from "../../../src/core/plugins/widgets/timerState";

function localTime(offset: number) {
	const now = new Date(Date.now() + offset * 60_000);
	return String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
}

export async function previewSettings(id: string, state: string) {
	const plugin: Record<string, unknown> = {};
	const host: Record<string, unknown> = {};
	if (id === "com.island.quick-memo") {
		localStorage.setItem("island_memo_items", JSON.stringify([
			{ id: "preview-1", text: "Sketch the next release", createdAt: Date.now() },
			{ id: "preview-2", text: "Check keyboard navigation", createdAt: Date.now() - 30_000 },
		]));
	}
	if (id === "com.island.schedule-assistant") {
		plugin[SCHEDULE_KEY] = { week: { [weekday(new Date())]: [
			{ id:"class-a", name:"Computer Science", teacher:"Alex Chen", room:"Lab 2", start:localTime(-10), end:localTime(35), kind:"lesson", color:"#a5b4fc", icon:"science" },
			{ id:"class-b", name:"World History", teacher:"Morgan Lee", room:"Room 4", start:localTime(45), end:localTime(85), kind:"lesson", color:"#a5b4fc", icon:"book" },
		] }, overrides: {} };
	}
	if (id === "com.island.timer" && state !== "default") {
		const now = Date.now();
		const completed = state === "completion";
		const timer: TimerState = { selectedId:"sample", reminderQueue:completed ? ["sample"] : [],
			timers:[{ id:"sample", name:"Focus session", mode:"countdown", durationSeconds:1500, remainingSeconds:completed ? 0 : 100,
				running:state === "running", completed, hasStarted:true, startedAt:now-100_000, endAt:completed ? null : now+100_000,
				lastCompletedAt:completed ? now : null, reminderSequence:1 }] };
		localStorage.setItem("island_timer_state", JSON.stringify(timer));
	}
	return { plugin, host };
}
