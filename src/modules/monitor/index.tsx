import { ActivityIcon } from "lucide-react";
/**
 * System monitor — CPU, memory, GPU and network with their last minute, an
 * optional side bubble, and alerts when the CPU or the memory stays maxed out.
 * Backend: `src-tauri/src/providers/monitor/`.
 */
import { useProvider } from "../../core/bridge";
import { useSetting } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import { MonitorBubble } from "./components/MonitorBubble";
import { MonitorPanel } from "./components/MonitorPanel";
import { systemMonitorSettings } from "./settings";
import { levelColor, MONITOR_GREEN, MONITOR_PROVIDER, type MonitorState } from "./types";

export const monitorModule: IslandModule = {
	id: "monitor",
	title: "monitor.title",
	settingsIcon: <ActivityIcon size={14} />,
	settings: Object.values(systemMonitorSettings),
	useView(): ModuleView {
		const state = useProvider<MonitorState>(MONITOR_PROVIDER);
		const showBubble = useSetting(systemMonitorSettings.showBubble);
		const cpu = state?.cpu;
		const memPct =
			state?.memoryUsed != null && state?.memoryTotal ? Math.round((state.memoryUsed / state.memoryTotal) * 100) : null;

		return {
			active: false,
			priority: 0,
			accent: MONITOR_GREEN,
			icon: <ActivityIcon size={14} color={MONITOR_GREEN} />,
			ambient: showBubble && state && cpu != null ? <MonitorBubble state={state} /> : undefined,
			split:
				state && cpu != null
					? {
							minimal: <MonitorBubble state={state} />,
							detail: {
								icon: <ActivityIcon size={13} />,
								value: `CPU ${Math.round(cpu)}%`,
								sub: memPct != null ? `RAM ${memPct}%` : undefined,
								progress: Math.round(cpu),
								accent: levelColor(cpu),
							},
						}
					: undefined,
			expanded: <MonitorPanel state={state} />,
			expandedSize: { width: 560, height: 132 },
		};
	},
};
