import { DropletIcon } from "lucide-react";
/** Hydration timer and its on-demand reminder panel. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../core/i18n";
import { moduleEnabled, useSetting, useSettingsReady } from "../../core/settings";
import {
	loadNativeTimerRuntime,
	readLocalTimerValue,
	saveNativeTimerRuntime,
	writeLocalTimerValue,
} from "../../core/timerRuntime";
import type { IslandModule, ModuleView } from "../../core/types";
import { useNow } from "../ai-agents/common/format";
import { HydrationPanel } from "./components/HydrationPanel";
import { HydrationSettings } from "./components/HydrationSettings";
import {
	HYDRATION_STORAGE_KEY,
	parseReminderRuntime,
	type ReminderRuntime,
	restoreReminderRuntime,
} from "./reminderRuntime";
import { getPausedReminderRemaining, getReminderSchedule } from "./reminderSchedule";
import {
	hydrationInterval,
	hydrationReminderEnd,
	hydrationReminderStart,
	hydrationSettings,
	hydrationSnooze,
} from "./settings";

const MINUTE = 60_000;
const noReminder = { deadline: null, due: false };

function HydrationCountdownText({ deadline, due }: { deadline: number | null; due: boolean }) {
	const t = useT();
	const now = useNow(1000, !!deadline && !due);
	if (!deadline || due) return <>{t("hydration.reminder")}</>;
	const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const rest = String(seconds % 60).padStart(2, "0");
	return <>{hours ? `${hours}h${String(minutes).padStart(2, "0")}` : `${minutes}:${rest}`}</>;
}

/**
 * Wakes at the next reminder or at the end of its window. Countdown text
 * ticks locally, avoiding an island-wide re-render every second.
 */
function useHydrationTimer(
	intervalMinutes: number,
	snoozeMinutes: number,
	autoStart: boolean,
	enabled: boolean,
	start: string | null,
	end: string | null,
) {
	const intervalMs = intervalMinutes * MINUTE;
	const snoozeMs = snoozeMinutes * MINUTE;
	const config = `${intervalMinutes}:${autoStart}:${enabled}`;
	const settingsReady = useSettingsReady();
	const [runtime, setRuntime] = useState<ReminderRuntime | null>(null);
	const [reminder, setReminder] = useState<{ deadline: number | null; due: boolean }>(noReminder);
	const generation = useRef(0);
	const loaded = useRef<Promise<unknown> | null>(null);

	const commit = useCallback((next: ReminderRuntime) => {
		generation.current += 1;
		setReminder(noReminder);
		setRuntime(next);
		writeLocalTimerValue(HYDRATION_STORAGE_KEY, next);
		void saveNativeTimerRuntime("hydration", next).catch(() => {});
	}, []);

	// Defaults render before native settings load. Do not persist them over a
	// saved session, and discard an async load superseded by a new preference.
	useEffect(() => {
		if (!settingsReady || runtime?.config === config) return;
		if (runtime) {
			commit(restoreReminderRuntime(null, config, autoStart, enabled, intervalMs, Date.now()));
			return;
		}
		let cancelled = false;
		loaded.current ??= loadNativeTimerRuntime("hydration");
		void loaded.current.then((native) => {
			if (cancelled) return;
			const local = parseReminderRuntime(readLocalTimerValue(HYDRATION_STORAGE_KEY));
			const saved = local ?? parseReminderRuntime(native);
			commit(restoreReminderRuntime(saved, config, autoStart, enabled, intervalMs, Date.now()));
		});
		return () => {
			cancelled = true;
		};
	}, [settingsReady, runtime, config, autoStart, enabled, intervalMs, commit]);

	const earliest = runtime?.config === config ? runtime.earliest : null;
	const pausedRemaining = runtime?.config === config ? runtime.pausedRemaining : null;

	useEffect(() => {
		if (!enabled || earliest === null) return;
		let timeout: number;
		const currentGeneration = generation.current;
		const refresh = () => {
			if (currentGeneration !== generation.current) return;
			window.clearTimeout(timeout);
			const now = Date.now();
			const { deadline, due, wakeAt } = getReminderSchedule(earliest, now, start, end);
			setReminder({ deadline, due });
			if (wakeAt !== null) timeout = window.setTimeout(refresh, Math.min(wakeAt - now, 2147483647));
		};
		refresh();
		document.addEventListener("visibilitychange", refresh);
		return () => {
			document.removeEventListener("visibilitychange", refresh);
			window.clearTimeout(timeout);
		};
	}, [earliest, enabled, start, end]);

	const begin = (duration = intervalMs) => {
		if (!enabled || !runtime || runtime.config !== config) return;
		commit({ config, earliest: Date.now() + duration, pausedRemaining: null });
	};

	return {
		...reminder,
		pausedRemaining,
		// `onClick` passes a MouseEvent as its first argument, so expose a
		// zero-argument action rather than handing `begin` to the button.
		start: () => begin(),
		confirm: () => begin(),
		snooze: () => begin(snoozeMs),
		resume: () => begin(pausedRemaining ?? intervalMs),
		pause: () => {
			if (!runtime || runtime.config !== config || !enabled) return;
			commit({ config, earliest: null, pausedRemaining: getPausedReminderRemaining(earliest, Date.now(), start, end) });
		},
	};
}

export const hydrationModule: IslandModule = {
	id: "hydration",
	title: "hydration.title",
	settingsIcon: <DropletIcon size={15} />,
	enabledByDefault: false,
	settings: Object.values(hydrationSettings),
	SettingsSection: HydrationSettings,
	useView(): ModuleView {
		const enabled = useSetting(moduleEnabled(hydrationModule));
		const autoStart = useSetting(hydrationSettings.autoStart);
		const interval = useSetting(hydrationInterval);
		const snooze = useSetting(hydrationSnooze);
		const limitHours = useSetting(hydrationSettings.limitHours);
		const start = useSetting(hydrationReminderStart);
		const end = useSetting(hydrationReminderEnd);
		const timer = useHydrationTimer(
			interval,
			snooze,
			autoStart,
			enabled,
			limitHours ? start : null,
			limitHours ? end : null,
		);

		return {
			active: false,
			standalonePanel: timer.due,
			notificationPreset: timer.due ? "brief" : undefined,
			sideEligible: false,
			priority: 65,
			accent: "#45c4e6",
			icon: <DropletIcon size={15} color="#45c4e6" />,
			split:
				timer.deadline || timer.due
					? {
							icon: <DropletIcon size={14} />,
							value: <HydrationCountdownText deadline={timer.deadline} due={timer.due} />,
							accent: "#45c4e6",
							pulse: timer.due,
						}
					: undefined,
			expanded: (
				<HydrationPanel
					deadline={timer.deadline}
					pausedRemaining={timer.pausedRemaining}
					due={timer.due}
					onConfirm={timer.confirm}
					onSnooze={timer.snooze}
					onStart={timer.start}
					onResume={timer.resume}
					onPause={timer.pause}
				/>
			),
			attention: timer.due,
			forceExpanded: timer.due,
		};
	},
};
