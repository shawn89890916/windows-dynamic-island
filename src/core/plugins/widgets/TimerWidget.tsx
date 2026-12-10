import {
	AlarmClockIcon,
	BellIcon,
	CheckIcon,
	ClockIcon,
	EllipsisIcon,
	HourglassIcon,
	MinusIcon,
	PauseIcon,
	PlayIcon,
	PlusIcon,
	RotateCcwIcon,
	TimerIcon,
	XIcon,
} from "lucide-react";
import { type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { HydrationReadout } from "../../../modules/hydration/components/HydrationReadout";
import { command } from "../../bridge";
import { languageSetting, resolveLocale, translator, useT } from "../../i18n";
import { useIsland } from "../../island";
import { getSetting } from "../../settings";
import { timerClockTarget } from "./timerClock";
import { useTimerCompletionMotion } from "./timerCompletionMotion";
import {
	advanceTimerState,
	formatLiveCountdown,
	formatTimerTime,
	normalizeReminderQueue,
	removeReminder,
	snoozeDeadline,
	type TimerEntry,
	type TimerMode,
	type TimerState,
} from "./timerState";

const STORAGE_KEY = "island_timer_state";
const DEFAULT_DURATION = 10 * 60;
const TIMER_ID = "com.island.timer";
const COMPLETION_PANEL = { width: 440, height: 148 };

const createTimer = (name = "", durationSeconds = DEFAULT_DURATION, mode: TimerMode = "countdown"): TimerEntry => ({
	id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
	name,
	mode,
	durationSeconds,
	remainingSeconds: durationSeconds,
	startedAt: null,
	endAt: null,
	running: false,
	completed: false,
	hasStarted: false,
	lastCompletedAt: null,
	snoozeEndAt: null,
	reminderSequence: 0,
});

function loadState(): TimerState {
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") as
			| (Partial<TimerState> & { timers?: TimerEntry[]; mode?: TimerMode; durationSeconds?: number })
			| null;
		if (saved && "timers" in saved && Array.isArray(saved.timers)) {
			const timers = saved.timers;
			return {
				timers: timers.length ? timers : [createTimer()],
				selectedId: timers.some((timer) => timer.id === saved.selectedId)
					? (saved.selectedId as string)
					: (timers[0]?.id ?? ""),
				reminderQueue: normalizeReminderQueue(saved.reminderQueue, timers),
			};
		}
		// Migrate the original single-timer format without losing a running countdown.
		if (saved && "durationSeconds" in saved) {
			const old = saved as Partial<TimerEntry> & { mode?: TimerMode; endAt?: number | null };
			const remainingSeconds =
				old.running && old.endAt
					? Math.max(0, Math.ceil((old.endAt - Date.now()) / 1000))
					: (old.remainingSeconds ?? old.durationSeconds ?? DEFAULT_DURATION);
			const timer = {
				...createTimer("Timer", old.durationSeconds ?? DEFAULT_DURATION, old.mode === "clock" ? "clock" : "countdown"),
				...old,
				id: "migrated-timer",
				remainingSeconds,
				running: Boolean(old.running && (old.mode === "stopwatch" || old.endAt)),
				completed: Boolean(old.completed),
				hasStarted: Boolean(
					old.running || old.completed || remainingSeconds !== (old.durationSeconds ?? DEFAULT_DURATION),
				),
				snoozeEndAt: null,
				reminderSequence: 0,
			} as TimerEntry;
			return { timers: [timer], selectedId: timer.id, reminderQueue: [] };
		}
	} catch {
		/* use a fresh timer */
	}
	const timer = createTimer();
	return { timers: [timer], selectedId: timer.id, reminderQueue: [] };
}

let state = loadState();
const listeners = new Set<() => void>();
let soundContext: AudioContext | null = null;
const alarmOscillators = new Map<string, Set<OscillatorNode>>();
let timerPreferences = {
	defaultDurationSeconds: DEFAULT_DURATION,
	soundEnabled: true,
	notificationEnabled: true,
	completionAlertEnabled: true,
	snoozeEnabled: true,
	defaultSnoozeMinutes: 5,
	customSnoozeMinutes: 15,
	volume: 0.65,
	soundTone: "classic",
};

const pluginSdk = (
	globalThis as typeof globalThis & {
		__ISLAND_PLUGIN_SDK__?: { setPluginActivity: (id: string, value: Record<string, unknown> | null) => void };
	}
).__ISLAND_PLUGIN_SDK__;

function publish(persist = true) {
	if (persist)
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
		} catch {
			/* in-memory timer remains available */
		}
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function useTimerState() {
	const [, refresh] = useState(0);
	useEffect(() => subscribe(() => refresh((value) => value + 1)), []);
	return state;
}

function stopAlarm(timerId?: string) {
	const targets = timerId ? ([[timerId, alarmOscillators.get(timerId)]] as const) : [...alarmOscillators.entries()];
	for (const [id, oscillators] of targets) {
		if (!oscillators) continue;
		for (const oscillator of oscillators) {
			try {
				oscillator.stop();
			} catch {
				/* the oscillator may already have stopped */
			}
		}
		alarmOscillators.delete(id);
	}
}

function alarm(timer: TimerEntry) {
	const key = `island_timer_last_alarm_${timer.id}`;
	const alertKey = `${timer.lastCompletedAt ?? timer.endAt ?? Date.now()}:${timer.reminderSequence ?? 1}`;
	try {
		if (localStorage.getItem(key) === alertKey) return;
		localStorage.setItem(key, alertKey);
	} catch {
		/* the reminder still runs without storage */
	}
	const volume = timerPreferences.volume * 0.28;
	if (timerPreferences.soundEnabled && typeof AudioContext !== "undefined") {
		try {
			const context = soundContext ?? new AudioContext();
			soundContext = context;
			void context.resume();
			for (let i = 0; i < 3; i++) {
				const oscillator = context.createOscillator();
				const gain = context.createGain();
				const at = context.currentTime + i * 0.42;
				const tone = timerPreferences.soundTone;
				oscillator.frequency.value =
					tone === "soft" ? (i === 1 ? 660 : 440) : tone === "bright" ? (i === 1 ? 1046 : 880) : i === 1 ? 880 : 660;
				gain.gain.setValueAtTime(0.0001, at);
				gain.gain.exponentialRampToValueAtTime(Math.max(0.005, Math.min(0.5, volume)), at + 0.025);
				gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
				oscillator.connect(gain);
				gain.connect(context.destination);
				let oscillators = alarmOscillators.get(timer.id);
				if (!oscillators) {
					oscillators = new Set();
					alarmOscillators.set(timer.id, oscillators);
				}
				oscillator.onended = () => {
					oscillators?.delete(oscillator);
					if (oscillators?.size === 0) alarmOscillators.delete(timer.id);
				};
				oscillators.add(oscillator);
				oscillator.start(at);
				oscillator.stop(at + 0.32);
			}
		} catch {
			/* the visual alert remains available if audio is unavailable */
		}
	}
	if (
		timerPreferences.notificationEnabled &&
		typeof Notification !== "undefined" &&
		Notification.permission === "granted"
	) {
		const t = translator(resolveLocale(getSetting?.(languageSetting) ?? languageSetting.default));
		try {
			new Notification(t("pluginQuality.timerDone"), {
				body: t("pluginQuality.timerDoneBody", { name: timer.name || t("marketplace.widgets.timer.countdownMode") }),
				tag: `island_timer_alarm_${timer.id}`,
			});
		} catch {
			/* the timer completes even if Windows rejects the notification */
		}
	}
}

function patchTimer(id: string, change: Partial<TimerEntry>) {
	state = { ...state, timers: state.timers.map((timer) => (timer.id === id ? { ...timer, ...change } : timer)) };
	publish();
}

function dismissReminder(id: string) {
	state = { ...state, reminderQueue: removeReminder(state.reminderQueue, id) };
}

function startTimer(timer: TimerEntry) {
	if (timer.running) return;
	stopAlarm(timer.id);
	if (
		timerPreferences.notificationEnabled &&
		timer.mode !== "stopwatch" &&
		typeof Notification !== "undefined" &&
		Notification.permission === "default"
	)
		void Notification.requestPermission();
	if (typeof AudioContext !== "undefined") {
		try {
			soundContext ??= new AudioContext();
			void soundContext.resume();
		} catch {
			/* sound can stay unavailable */
		}
	}
	dismissReminder(timer.id);
	const clean = { ...timer, snoozeEndAt: null };
	if (timer.mode === "stopwatch") {
		state = {
			...state,
			selectedId: timer.id,
			timers: state.timers.map((item) =>
				item.id === timer.id
					? {
							...clean,
							running: true,
							completed: false,
							hasStarted: true,
							startedAt: Date.now() - timer.remainingSeconds * 1000,
						}
					: item,
			),
		};
		publish();
		return;
	}
	const now = Date.now();
	const target =
		timer.mode === "clock"
			? !timer.hasStarted || timer.completed
				? timerClockTarget(timer.clockTime, now)
				: (timer.endAt ?? undefined)
			: undefined;
	const remainingSeconds = target
		? Math.max(0, Math.ceil((target - now) / 1000))
		: Math.max(1, timer.completed ? timer.durationSeconds : timer.remainingSeconds);
	state = {
		...state,
		selectedId: timer.id,
		timers: state.timers.map((item) =>
			item.id === timer.id
				? {
						...clean,
						endAt: target ?? now + remainingSeconds * 1000,
						durationSeconds: target ? remainingSeconds : timer.durationSeconds,
						clockTime: timer.clockTime,
						countdownSeconds: timer.mode === "countdown" ? timer.durationSeconds : timer.countdownSeconds,
						durationDraft: timer.mode === "countdown" ? undefined : timer.durationDraft,
						remainingSeconds,
						running: true,
						completed: false,
						hasStarted: true,
						startedAt: null,
					}
				: item,
		),
	};
	publish();
}

function pauseTimer(timer: TimerEntry) {
	const remainingSeconds =
		timer.mode === "stopwatch"
			? Math.floor((Date.now() - (timer.startedAt ?? Date.now())) / 1000)
			: timer.endAt
				? Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000))
				: timer.remainingSeconds;
	if (timer.mode === "clock")
		patchTimer(timer.id, { running: false, startedAt: null, remainingSeconds, hasStarted: true });
	else patchTimer(timer.id, { running: false, startedAt: null, endAt: null, remainingSeconds, hasStarted: true });
}

function resetTimer(timer: TimerEntry) {
	stopAlarm(timer.id);
	dismissReminder(timer.id);
	patchTimer(timer.id, {
		remainingSeconds: timer.durationSeconds,
		startedAt: null,
		endAt: null,
		running: false,
		completed: false,
		hasStarted: false,
		snoozeEndAt: null,
	});
}

function restartTimer(timer: TimerEntry) {
	startTimer({ ...timer, remainingSeconds: timer.durationSeconds, completed: true, snoozeEndAt: null });
}

function setDuration(id: string, seconds: number) {
	if (!Number.isFinite(seconds)) return;
	const durationSeconds = Math.max(1, Math.min(99 * 3600 + 59 * 60 + 59, Math.floor(seconds)));
	stopAlarm(id);
	dismissReminder(id);
	state = {
		...state,
		timers: state.timers.map((timer) =>
			timer.id === id
				? {
						...timer,
						mode: "countdown",
						durationDraft: undefined,
						countdownSeconds: durationSeconds,
						durationSeconds,
						remainingSeconds: durationSeconds,
						startedAt: null,
						endAt: null,
						running: false,
						completed: false,
						hasStarted: false,
						snoozeEndAt: null,
					}
				: timer,
		),
	};
	publish();
}

function adjustTimer(timer: TimerEntry, deltaSeconds: number) {
	if (timer.mode === "stopwatch") {
		const remainingSeconds = Math.max(0, timer.remainingSeconds + deltaSeconds);
		patchTimer(timer.id, {
			remainingSeconds,
			startedAt: timer.running ? Date.now() - remainingSeconds * 1000 : null,
		});
		return;
	}
	const remaining =
		timer.running && timer.endAt ? Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000)) : timer.remainingSeconds;
	const remainingSeconds = Math.max(0, Math.min(99 * 3600 + 59 * 60 + 59, remaining + deltaSeconds));
	if (!timer.hasStarted && timer.mode === "countdown") {
		setDuration(timer.id, remainingSeconds);
		return;
	}
	patchTimer(timer.id, {
		remainingSeconds,
		endAt:
			timer.running || (timer.mode === "clock" && timer.hasStarted)
				? (timer.endAt ?? Date.now() + remaining * 1000) + (remainingSeconds - remaining) * 1000
				: null,
		hasStarted: timer.hasStarted || timer.running,
	});
}

function defaultTimerSeconds(settings: Record<string, unknown>) {
	const value = Number(settings.defaultDurationMinutes ?? 10);
	return Number.isFinite(value) ? Math.min(359999, Math.max(1, Math.round(value * 60))) : DEFAULT_DURATION;
}

function readMinutes(value: unknown, fallback: number) {
	const minutes = Number(value ?? fallback);
	return Number.isFinite(minutes) ? Math.max(1, Math.min(120, Math.floor(minutes))) : fallback;
}

function setTargetClock(id: string, clockTime: string) {
	const now = Date.now();
	const target = timerClockTarget(clockTime, now);
	if (target === undefined) return false;
	const durationSeconds = Math.ceil((target - now) / 1000);
	dismissReminder(id);
	patchTimer(id, {
		clockTime,
		durationSeconds,
		remainingSeconds: durationSeconds,
		endAt: null,
		startedAt: null,
		running: false,
		completed: false,
		hasStarted: false,
		snoozeEndAt: null,
	});
	return true;
}

function snoozeTimer(timer: TimerEntry, minutes: number) {
	if (!timerPreferences.snoozeEnabled) return;
	stopAlarm(timer.id);
	state = { ...state, selectedId: timer.id, reminderQueue: removeReminder(state.reminderQueue, timer.id) };
	state = {
		...state,
		timers: state.timers.map((item) =>
			item.id === timer.id ? { ...item, snoozeEndAt: snoozeDeadline(Date.now(), minutes) } : item,
		),
	};
	publish();
}

function finishTimer(timer: TimerEntry) {
	stopAlarm(timer.id);
	dismissReminder(timer.id);
	state = { ...state, selectedId: timer.id };
	patchTimer(timer.id, { snoozeEndAt: null, completed: true, running: false, remainingSeconds: 0 });
}

function addTimer(duration: number) {
	const timer = createTimer("", duration);
	state = { ...state, timers: [...state.timers, timer], selectedId: timer.id };
	publish();
}

function selectTimer(id: string) {
	state = { ...state, selectedId: id };
	publish();
}

function removeTimer(timer: TimerEntry) {
	stopAlarm(timer.id);
	const timers = state.timers.filter((item) => item.id !== timer.id);
	state = {
		timers: timers.length ? timers : [createTimer()],
		selectedId: timers.find((item) => item.id !== timer.id)?.id ?? timers[0]?.id ?? "",
		reminderQueue: removeReminder(state.reminderQueue, timer.id),
	};
	publish();
}

function changeMode(timer: TimerEntry, mode: TimerMode, defaultDuration: number) {
	if (timer.mode === mode) return;
	stopAlarm(timer.id);
	dismissReminder(timer.id);
	const savedDuration =
		timer.countdownSeconds ?? (timer.mode === "countdown" ? timer.durationSeconds : defaultDuration);
	patchTimer(timer.id, {
		mode,
		completed: false,
		countdownSeconds: savedDuration,
		remainingSeconds: mode === "stopwatch" ? 0 : savedDuration,
		durationSeconds: mode === "stopwatch" ? 0 : savedDuration,
		startedAt: null,
		endAt: null,
		running: false,
		hasStarted: false,
		snoozeEndAt: null,
	});
}

export function TimerBackground({ settings = {} }: { settings?: Record<string, unknown> }) {
	const snapshot = useTimerState();
	const t = useT();
	useEffect(() => {
		timerPreferences = {
			defaultDurationSeconds: defaultTimerSeconds(settings),
			soundEnabled: settings.soundEnabled !== false,
			notificationEnabled: settings.notificationEnabled !== false,
			completionAlertEnabled: settings.completionAlertEnabled !== false,
			snoozeEnabled: settings.snoozeEnabled !== false,
			defaultSnoozeMinutes: readMinutes(settings.defaultSnoozeMinutes, 5),
			customSnoozeMinutes: readMinutes(settings.customSnoozeMinutes, 15),
			volume: Math.max(0, Math.min(1, Number(settings.volume ?? 65) / 100)),
			soundTone: String(settings.soundTone ?? "classic"),
		};
		if (!timerPreferences.completionAlertEnabled && state.reminderQueue.length) {
			state = { ...state, reminderQueue: [] };
			publish();
		}
	}, [settings]);
	useEffect(() => {
		const onStorage = (event: StorageEvent) => {
			if (event.key === STORAGE_KEY && event.newValue) {
				state = loadState();
				for (const listener of listeners) listener();
			}
		};
		window.addEventListener("storage", onStorage);
		const interval = window.setInterval(() => {
			const result = advanceTimerState(state, Date.now(), timerPreferences.completionAlertEnabled);
			if (!result.changed) return;
			state = result.state;
			publish(result.persist);
			for (const timer of result.alerts) alarm(timer);
		}, 250);
		return () => {
			window.clearInterval(interval);
			window.removeEventListener("storage", onStorage);
			stopAlarm();
			if (soundContext) {
				void soundContext.close();
				soundContext = null;
			}
		};
	}, []);
	useEffect(() => {
		const reminder = snapshot.reminderQueue.map((id) => snapshot.timers.find((timer) => timer.id === id)).find(Boolean);
		const selected = snapshot.timers.find((item) => item.id === snapshot.selectedId) ?? snapshot.timers[0];
		const selectedInSession =
			selected?.running || (selected?.hasStarted && !selected.completed) || selected?.snoozeEndAt != null;
		const panelSize = reminder
			? COMPLETION_PANEL
			: selectedInSession
				? { width: 500, height: selected?.running && selected.mode === "countdown" ? 104 : 100 }
				: {
						width: 540,
						height: 136 + (selected?.mode === "countdown" ? 24 : 0) + (snapshot.timers.length > 1 ? 22 : 0),
					};
		const running = selected?.running ? selected : snapshot.timers.find((item) => item.running);
		const paused = snapshot.timers.find((item) => item.hasStarted && !item.completed && !item.running);
		const snoozed = snapshot.timers
			.filter((item) => item.snoozeEndAt != null)
			.sort((a, b) => (a.snoozeEndAt ?? 0) - (b.snoozeEndAt ?? 0))[0];
		const timer = reminder ?? snoozed ?? running ?? paused;
		if (!timer) {
			pluginSdk?.setPluginActivity(TIMER_ID, { active: false, panelSize });
			return;
		}
		const isSnoozed = timer.snoozeEndAt != null;
		const time = formatTimerTime(
			timer.snoozeEndAt != null
				? Math.max(0, Math.ceil((timer.snoozeEndAt - Date.now()) / 1000))
				: timer.remainingSeconds,
		);
		const title =
			timer.name ||
			t(
				`marketplace.widgets.timer.${timer.mode === "stopwatch" ? "stopwatch" : timer.mode === "clock" ? "clock" : "countdownMode"}`,
			);
		pluginSdk?.setPluginActivity(TIMER_ID, {
			active: true,
			panelSize,
			standalonePanel: Boolean(reminder),
			swipeActivityKey: timer.id,
			priority: 86,
			left: reminder
				? t("pluginQuality.timerUi.completion")
				: isSnoozed
					? `${t("pluginQuality.timerUi.snooze")}${title ? ` · ${title}` : ""}`
					: `${title}${!timer.running && timer.hasStarted && !timer.completed ? " · ⏸" : ""}`,
			right: time,
			shortValue: time,
			pulse: timer.running || Boolean(reminder),
			progress:
				!isSnoozed && timer.mode === "countdown"
					? Math.min(
							100,
							Math.max(0, Math.round(100 * (1 - timer.remainingSeconds / Math.max(1, timer.durationSeconds)))),
						)
					: undefined,
			accent: reminder ? "#FCD34D" : "#A78BFA",
			icon: reminder ? "Bell" : isSnoozed ? "AlarmClock" : "Timer",
			forceExpanded: timerPreferences.completionAlertEnabled && Boolean(reminder),
			activityKey: reminder
				? `timer-finished:${timer.id}:${timer.lastCompletedAt ?? "done"}:${timer.reminderSequence ?? 1}`
				: isSnoozed || timer.mode === "stopwatch"
					? undefined
					: `timer:${timer.id}`,
		});
	}, [snapshot, t]);
	return null;
}

function TimerCompletionView({
	timer,
	defaultSnoozeMinutes,
	customSnoozeMinutes,
	snoozeEnabled,
	onSnooze,
	onRestart,
	onDone,
}: {
	timer: TimerEntry;
	defaultSnoozeMinutes: number;
	customSnoozeMinutes: number;
	snoozeEnabled: boolean;
	onSnooze: (minutes: number) => void;
	onRestart: () => void;
	onDone: () => void;
}) {
	const t = useT();
	const { keepOpen } = useIsland();
	const zeroRef = useTimerCompletionMotion<HTMLDivElement>("zero");
	const haloRef = useTimerCompletionMotion<HTMLSpanElement>("halo");
	const bellRef = useTimerCompletionMotion<HTMLSpanElement>("bell");
	const actionsRef = useTimerCompletionMotion<HTMLDivElement>("actions");
	const [delay, setDelay] = useState(defaultSnoozeMinutes);
	useEffect(() => setDelay(defaultSnoozeMinutes), [defaultSnoozeMinutes]);
	useEffect(() => () => keepOpen(false, "timer-snooze"), [keepOpen]);
	const options = [...new Set([1, 3, 5, 10, defaultSnoozeMinutes, customSnoozeMinutes])];
	return (
		<div
			className="flex flex-col gap-2 px-4 py-2 text-white @max-[360px]:px-3 @max-[250px]:px-2"
			data-no-drag
			data-timer-completion
		>
			<div className="grid min-h-13 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,44%)] items-center gap-3">
				<div className="min-w-0">
					<h1 className="text-[clamp(21px,10cqw,60px)] font-bold leading-none tracking-[-0.045em] text-white">
						{t("pluginQuality.timerUi.timeUp")}
					</h1>
					<p className="mt-1.5 truncate text-[12px] text-white/65">
						{timer.name ? t("pluginQuality.timerDoneBody", { name: timer.name }) : t("pluginQuality.timerDone")}
					</p>
				</div>
				<div className="relative flex min-w-0 items-center justify-end gap-[clamp(.2rem,1.8cqw,.65rem)] text-[#fcd34d]">
					<span
						ref={haloRef}
						data-timer-halo
						aria-hidden="true"
						className="pointer-events-none absolute -inset-3 opacity-0 [background:radial-gradient(ellipse_at_center,#f59e0b73,transparent_72%)]"
					/>
					<span
						ref={bellRef}
						data-timer-bell
						className="z-10 inline-flex shrink-0 [transform-origin:50%_18%]"
						aria-hidden="true"
					>
						<BellIcon className="size-[clamp(.9rem,4cqw,1.4rem)]" />
					</span>
					<div
						ref={zeroRef}
						data-timer-zero
						className="z-10 whitespace-nowrap text-[clamp(1.25rem,8.8cqw,3rem)] font-semibold leading-none tracking-[-.055em] tabular-nums"
					>
						00:00
					</div>
				</div>
			</div>
			<div
				ref={actionsRef}
				data-timer-completion-actions
				className="flex shrink-0 flex-nowrap items-center justify-end gap-2 @max-[360px]:gap-1"
			>
				{snoozeEnabled && (
					<div className="flex min-w-0 items-center gap-0.5 rounded-full bg-white/8 p-0.5">
						<button
							type="button"
							aria-label={t("pluginQuality.timerUi.snooze")}
							title={t("pluginQuality.timerUi.snooze")}
							onClick={() => onSnooze(delay)}
							className="grid h-8 shrink-0 place-items-center rounded-full px-3 text-xs font-semibold text-violet-100 hover:bg-violet-300/16 @max-[280px]:px-2"
						>
							<span className="whitespace-nowrap @max-[280px]:hidden">{t("pluginQuality.timerUi.snooze")}</span>
							<AlarmClockIcon size={15} className="hidden @max-[280px]:block" aria-hidden="true" />
						</button>
						<select
							aria-label={t("pluginQuality.timerUi.snoozeDelay")}
							value={delay}
							onFocus={() => {
								keepOpen(true, "timer-snooze");
								void command("focus_island");
							}}
							onBlur={() => keepOpen(false, "timer-snooze")}
							onKeyDown={(event) => {
								if (event.key !== "Escape") return;
								event.stopPropagation();
								event.currentTarget.blur();
							}}
							onChange={(event) => setDelay(Number(event.target.value))}
							className="h-8 min-w-0 flex-1 max-w-29 rounded-full bg-white/6 px-2 text-xs text-white [color-scheme:dark] @max-[360px]:max-w-23 @max-[280px]:max-w-20 @max-[280px]:px-1"
						>
							{options.map((minutes) => (
								<option key={minutes} value={minutes} className="bg-neutral-900 text-white">
									{t("pluginQuality.timerUi.minutes", { n: minutes })}
								</option>
							))}
						</select>
					</div>
				)}
				<IconButton label={t("pluginQuality.timerUi.restart")} className={completionAction} onClick={onRestart}>
					<RotateCcwIcon size={15} aria-hidden="true" />
				</IconButton>
				<IconButton
					label={t("pluginQuality.timerUi.done")}
					className={`${completionAction} bg-violet-300/18 text-violet-100`}
					onClick={onDone}
				>
					<CheckIcon size={16} aria-hidden="true" />
				</IconButton>
			</div>
		</div>
	);
}

const roundButton = "grid size-10 shrink-0 place-items-center rounded-full transition-colors disabled:opacity-35";
const primaryButton = `${roundButton} bg-violet-300/18 text-violet-100 hover:bg-violet-300/28`;
const activeLayout =
	"grid min-h-0 flex-1 grid-cols-[minmax(36px,1fr)_minmax(0,3fr)_minmax(44px,1fr)] items-center gap-2";
const idleLayout = "grid min-h-0 flex-1 grid-cols-[minmax(72px,1fr)_minmax(0,2.4fr)_auto] items-center gap-2";
const smallButton =
	"grid size-9 shrink-0 place-items-center rounded-full bg-white/8 text-white/80 transition-colors hover:bg-white/14 @max-[410px]:size-8";
const completionAction = `${smallButton} @max-[280px]:size-8`;
const adjustButton =
	"grid size-7 shrink-0 place-items-center rounded-full text-white/65 hover:bg-white/10 hover:text-white disabled:opacity-35 @max-[285px]:size-6";

// Fixed optical metrics for the approved running timer, independent of the device font.
const countdownGlyphs: Record<string, string> = {
	"0": "M30 11C15 11 8 26 8 51s7 40 22 40 22-15 22-40-7-40-22-40Z",
	"1": "M16 24L31 12v79",
	"2": "M9 31c1-12 9-20 22-20 13 0 22 9 22 21 0 10-5 19-15 30L10 90h43",
	"3": "M12 27c2-10 10-16 21-16 12 0 21 8 21 19 0 10-7 18-19 20 12 2 21 8 21 20 0 13-9 21-23 21-12 0-21-7-23-19",
	"4": "M46 91V12L7 65h49",
	"5": "M53 12H14l-4 40c5-5 11-7 20-7 15 0 24 10 24 23 0 14-10 23-24 23-12 0-21-6-23-16",
	"6": "M50 24c-3-8-9-13-19-13C16 11 8 25 8 53c0 25 8 38 24 38 13 0 22-9 22-23 0-15-9-24-22-24-15 0-23 12-23 23",
	"7": "M9 12h46L24 91",
	"8": "M31 11c-13 0-21 8-21 19 0 12 9 18 21 21 12-3 21-9 21-21 0-11-8-19-21-19ZM31 51C16 52 8 61 8 73c0 11 9 18 23 18s23-7 23-18c0-12-8-21-23-22Z",
	"9": "M11 78c4 9 10 13 20 13 15 0 24-15 24-41 0-26-9-39-25-39-13 0-22 9-22 23 0 15 9 24 22 24 15 0 23-12 24-23",
};

function CountdownGlyph({ value }: { value: string }) {
	if (value === ":")
		return (
			<svg aria-hidden="true" viewBox="0 0 24 104" className="size-full fill-current">
				<circle cx="12" cy="35" r="3.15" />
				<circle cx="12" cy="68" r="3.15" />
			</svg>
		);
	return (
		<svg aria-hidden="true" viewBox="0 0 62 104" className="size-full scale-x-[1.12]" fill="none">
			<path
				d={countdownGlyphs[value]}
				stroke="currentColor"
				strokeWidth="5.65"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

function CountdownDigit({ value, animate }: { value: string; animate: boolean }) {
	const [frame, setFrame] = useState({ value, previous: value });
	if (frame.value !== value) setFrame({ value, previous: frame.value });
	const incoming = useRef<HTMLSpanElement>(null);
	const outgoing = useRef<HTMLSpanElement>(null);
	const rolling = animate && value !== ":" && frame.previous !== ":" && frame.value !== frame.previous;
	useLayoutEffect(() => {
		if (!rolling || frame.value === frame.previous || typeof incoming.current?.animate !== "function") return;
		const arrive = incoming.current.animate(
			[
				{ transform: "translateY(56%)", opacity: 0.2, color: "#cc6a34" },
				{ offset: 0.38, opacity: 0.75, color: "#ea8736" },
				{ transform: "translateY(0)", opacity: 1 },
			],
			{ duration: 240, easing: "cubic-bezier(.21,.73,.38,1)" },
		);
		const exit = outgoing.current?.animate(
			[
				{ transform: "translateY(0)", opacity: 1 },
				{ transform: "translateY(-72%)", opacity: 0 },
			],
			{ duration: 240, easing: "cubic-bezier(.25,.72,.38,1)" },
		);
		return () => {
			arrive.cancel();
			exit?.cancel();
		};
	}, [frame.value, frame.previous, rolling]);
	return (
		<span
			aria-hidden="true"
			data-countdown-column={value}
			className={`relative block h-[1em] shrink-0 overflow-hidden ${value === ":" ? "w-[.245em]" : "w-[.645em]"}`}
		>
			{rolling && (
				<span ref={outgoing} className="absolute inset-0 opacity-0">
					<CountdownGlyph value={frame.previous} />
				</span>
			)}
			<span ref={incoming} className="absolute inset-0">
				<CountdownGlyph value={value} />
			</span>
		</span>
	);
}

const countdownMotion = "(prefers-reduced-motion: reduce)";
function subscribeCountdownMotion(listener: () => void) {
	const media = window.matchMedia(countdownMotion);
	media.addEventListener("change", listener);
	return () => media.removeEventListener("change", listener);
}

function reduceCountdownMotion() {
	return typeof window !== "undefined" && window.matchMedia(countdownMotion).matches;
}

function LiveCountdown({ seconds, running }: { seconds: number; running: boolean }) {
	const time = formatLiveCountdown(seconds);
	const reduce = useSyncExternalStore(subscribeCountdownMotion, reduceCountdownMotion, () => false);
	return (
		<span
			role="img"
			aria-label={time}
			data-countdown-readout
			className={`flex shrink-0 items-end leading-none ${time.length > 5 ? "text-[clamp(1rem,8.4cqw,3.65rem)]" : "text-[clamp(1.35rem,10.7cqw,3.65rem)]"} ${running ? "text-[#ffb43d]" : "text-[#e8b875]"}`}
		>
			{Array.from(time, (value, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: Anchor each digit column to its position from the right.
				<CountdownDigit key={time.length - index} value={value} animate={running && !reduce} />
			))}
		</span>
	);
}

function IconButton({
	label,
	className,
	children,
	onClick,
	disabled = false,
	buttonRef,
}: {
	label: string;
	className: string;
	children: ReactNode;
	onClick: () => void;
	disabled?: boolean;
	buttonRef?: Ref<HTMLButtonElement>;
}) {
	return (
		<button
			ref={buttonRef}
			type="button"
			aria-label={label}
			title={label}
			disabled={disabled}
			onClick={onClick}
			className={className}
		>
			{children}
		</button>
	);
}

export function TimerWidget({ settings = {} }: { settings?: Record<string, unknown> }) {
	const t = useT();
	const { keepOpen } = useIsland();
	const snapshot = useTimerState();
	const defaultDuration = defaultTimerSeconds(settings);
	const defaultSnoozeMinutes = readMinutes(settings.defaultSnoozeMinutes, 5);
	const customSnoozeMinutes = readMinutes(settings.customSnoozeMinutes, 15);
	const completionAlertEnabled = settings.completionAlertEnabled !== false;
	const snoozeEnabled = settings.snoozeEnabled !== false;
	const current = snapshot.timers.find((timer) => timer.id === snapshot.selectedId) ?? snapshot.timers[0];
	const currentReminder = completionAlertEnabled
		? snapshot.reminderQueue.map((id) => snapshot.timers.find((timer) => timer.id === id)).find(Boolean)
		: undefined;
	const [editing, setEditing] = useState(false);
	const [clockDraft, setClockDraft] = useState("");
	const [menuOpen, setMenuOpen] = useState(false);
	const menuRef = useRef<HTMLDivElement>(null);
	const menuTriggerRef = useRef<HTMLButtonElement>(null);
	const startButtonRef = useRef<HTMLButtonElement>(null);
	const focusAfterReset = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: Reset local UI state only when the selected timer changes.
	useEffect(() => {
		setEditing(false);
		setMenuOpen(false);
	}, [current?.id]);
	useEffect(() => {
		if (!editing) keepOpen(false, "timer-edit");
	}, [editing, keepOpen]);
	useEffect(() => () => keepOpen(false, "timer-edit"), [keepOpen]);
	useEffect(() => {
		if (!menuOpen) return;
		keepOpen(true, "timer-menu");
		const onPointer = (event: PointerEvent) => {
			if (!(event.target instanceof Node)) return;
			if (!menuRef.current?.contains(event.target) && !menuTriggerRef.current?.contains(event.target)) {
				setMenuOpen(false);
			}
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.stopPropagation();
			event.preventDefault();
			setMenuOpen(false);
			menuTriggerRef.current?.focus();
		};
		document.addEventListener("pointerdown", onPointer, true);
		document.addEventListener("keydown", onKey, true);
		return () => {
			keepOpen(false, "timer-menu");
			document.removeEventListener("pointerdown", onPointer, true);
			document.removeEventListener("keydown", onKey, true);
		};
	}, [menuOpen, keepOpen]);
	const editingLocked = Boolean(current?.running || (current?.hasStarted && !current.completed));
	useLayoutEffect(() => {
		if (editingLocked || !focusAfterReset.current) return;
		focusAfterReset.current = false;
		startButtonRef.current?.focus();
	}, [editingLocked]);
	if (!current) return null;

	const running = current.running;
	const snoozed = !running && current.snoozeEndAt != null;
	const savedDuration =
		current.countdownSeconds ?? (current.mode === "countdown" ? current.durationSeconds : defaultDuration);
	const hours = current.durationDraft?.hours ?? String(Math.floor(savedDuration / 3600));
	const minutes = current.durationDraft?.minutes ?? String(Math.floor((savedDuration % 3600) / 60));
	const seconds = current.durationDraft?.seconds ?? String(savedDuration % 60);
	const now = Date.now();
	const snoozeRemaining = current.snoozeEndAt ? Math.max(0, Math.ceil((current.snoozeEndAt - now) / 1000)) : 0;
	const clock = new Date(current.mode === "clock" && current.endAt ? current.endAt : Date.now() + 10 * 60_000);
	const clockTime =
		current.clockTime ?? `${String(clock.getHours()).padStart(2, "0")}:${String(clock.getMinutes()).padStart(2, "0")}`;
	const canStart = current.mode !== "clock" || timerClockTarget(clockDraft || clockTime, Date.now()) !== undefined;

	function addNewTimer() {
		setEditing(false);
		addTimer(defaultDuration);
	}

	function beginClockEdit() {
		setClockDraft(clockTime);
		setEditing(true);
	}

	function applyClockEdit() {
		if (setTargetClock(current.id, clockDraft)) setEditing(false);
	}

	function applyCountdownEdit() {
		const duration = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
		if (!Number.isFinite(duration)) return;
		setDuration(current.id, duration);
		setEditing(false);
	}

	function toggleTimer() {
		if (running) {
			pauseTimer(current);
			return;
		}
		setEditing(false);
		if (current.completed) {
			restartTimer(current);
			return;
		}
		if (current.mode === "countdown" && !current.hasStarted) {
			const duration = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
			if (Number.isFinite(duration)) setDuration(current.id, duration);
			startTimer({
				...current,
				durationSeconds: Number.isFinite(duration) ? Math.max(1, Math.floor(duration)) : current.durationSeconds,
				remainingSeconds: Number.isFinite(duration) ? Math.max(1, Math.floor(duration)) : current.remainingSeconds,
			});
			return;
		}
		if (current.mode === "clock" && (!current.hasStarted || current.completed)) {
			const targetTime = editing ? clockDraft : clockTime;
			if (!timerClockTarget(targetTime, Date.now())) return;
			startTimer({ ...current, clockTime: targetTime });
			return;
		}
		startTimer(current);
	}

	const addButton = (
		<IconButton
			label={t("marketplace.widgets.timer.add")}
			className="grid size-6 shrink-0 place-items-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white"
			onClick={addNewTimer}
		>
			<PlusIcon size={14} aria-hidden="true" />
		</IconButton>
	);
	const timerSwitcher = snapshot.timers.length > 1 && (
		<div className="flex min-w-0 shrink-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
			{snapshot.timers.map((timer, index) => (
				<button
					key={timer.id}
					type="button"
					aria-pressed={current.id === timer.id}
					onClick={() => selectTimer(timer.id)}
					className={
						current.id === timer.id
							? "max-w-40 shrink-0 truncate rounded-full bg-violet-300/18 px-2 py-0.5 text-[10px] text-violet-100"
							: "max-w-40 shrink-0 truncate rounded-full bg-white/6 px-2 py-0.5 text-[10px] text-white/65 hover:text-white"
					}
				>
					{timer.name || t("pluginQuality.timerNumber", { n: index + 1 })}
					{timer.running ? ` · ${formatTimerTime(timer.remainingSeconds)}` : ""}
				</button>
			))}
		</div>
	);

	if (currentReminder) {
		return (
			<div className="@container min-w-0" data-no-drag onClick={(event) => event.stopPropagation()}>
				<TimerCompletionView
					key={`${currentReminder.id}:${currentReminder.lastCompletedAt}:${currentReminder.reminderSequence}`}
					timer={currentReminder}
					defaultSnoozeMinutes={defaultSnoozeMinutes}
					customSnoozeMinutes={customSnoozeMinutes}
					snoozeEnabled={snoozeEnabled}
					onSnooze={(delay) => snoozeTimer(currentReminder, delay)}
					onRestart={() => restartTimer(currentReminder)}
					onDone={() => finishTimer(currentReminder)}
				/>
			</div>
		);
	}

	const remaining = running
		? current.mode === "stopwatch"
			? Math.floor((Date.now() - (current.startedAt ?? Date.now())) / 1000)
			: current.endAt
				? Math.max(0, Math.ceil((current.endAt - Date.now()) / 1000))
				: current.remainingSeconds
		: current.remainingSeconds;
	const displayedTime = editingLocked
		? formatTimerTime(remaining)
		: current.mode === "clock"
			? clockTime
			: formatTimerTime(current.mode === "stopwatch" ? remaining : savedDuration);
	const hint = current.mode === "stopwatch" ? t("pluginQuality.timerUi.elapsed") : t("pluginQuality.timerUi.remaining");
	const adjustLabel = (delta: number) =>
		t(delta < 0 ? "pluginQuality.timerUi.subtractMinute" : "pluginQuality.timerUi.addMinute");
	const showIdleAdjustment = current.mode !== "stopwatch" && !editing;

	if (editingLocked || snoozed) {
		const liveCountdown = !snoozed && current.mode === "countdown";
		return (
			<div
				className="@container relative flex flex-col gap-1 px-2 py-0.5 text-white"
				data-no-drag
				data-timer-panel={snoozed ? "snoozed" : running ? "running" : "paused"}
				onClick={(event) => event.stopPropagation()}
			>
				{liveCountdown ? (
					<div
						data-live-countdown
						className="flex min-h-[clamp(3rem,18cqw,5.1rem)] min-w-0 items-center justify-between gap-2 px-[clamp(.125rem,3.3cqw,1.4rem)]"
					>
						<div className="flex shrink-0 items-center gap-[clamp(.2rem,2.5cqw,.8rem)]">
							<IconButton
								label={running ? t("marketplace.widgets.timer.pause") : t("pluginQuality.timerUi.resume")}
								className="grid size-[clamp(2rem,13.7cqw,3.95rem)] shrink-0 place-items-center rounded-full bg-[#84560f] text-[#ffc140] transition-colors hover:bg-[#986716] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffc140]"
								onClick={toggleTimer}
							>
								{running ? (
									<svg aria-hidden="true" viewBox="0 0 24 24" className="size-[53%] fill-current">
										<rect x="4" y="3" width="6.5" height="18" rx="1.4" />
										<rect x="13.5" y="3" width="6.5" height="18" rx="1.4" />
									</svg>
								) : (
									<PlayIcon aria-hidden="true" className="size-[49%] fill-current" />
								)}
							</IconButton>
							<IconButton
								label={t("marketplace.widgets.timer.reset")}
								className="grid size-[clamp(2rem,13.7cqw,3.95rem)] shrink-0 place-items-center rounded-full bg-[#3a4241] text-[#f6f9f9] transition-colors hover:bg-[#505a58] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
								onClick={() => {
									focusAfterReset.current = true;
									setMenuOpen(false);
									resetTimer(current);
								}}
							>
								<XIcon aria-hidden="true" className="size-[67%]" strokeWidth={2} />
							</IconButton>
						</div>
						<div className="flex min-w-0 items-end gap-[clamp(.2rem,.8cqw,.44rem)]">
							<button
								ref={menuTriggerRef}
								type="button"
								aria-expanded={menuOpen}
								aria-label={t("pluginQuality.timerUi.moreActions")}
								title={current.name || t("pluginQuality.timerUi.moreActions")}
								onClick={() => setMenuOpen((open) => !open)}
								className="relative -translate-y-[.13em] truncate rounded-sm text-[clamp(.65rem,3.8cqw,1.42rem)] leading-none font-semibold tracking-[-.035em] text-[#ffb648] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffc140]"
							>
								{current.name || t("clock.timer")}
							</button>
							<LiveCountdown key={current.id} seconds={remaining} running={running} />
						</div>
					</div>
				) : (
					<div className={activeLayout}>
						<div className="min-w-0">
							{snoozed ? (
								<AlarmClockIcon size={22} className="text-violet-300" aria-hidden="true" />
							) : (
								<TimerIcon size={23} className="text-violet-300" aria-hidden="true" />
							)}
						</div>
						<div className="flex min-w-0 flex-col items-center text-center">
							<div className="flex h-15 w-full justify-center">
								<HydrationReadout
									layout="stacked"
									value={snoozed ? formatTimerTime(snoozeRemaining) : displayedTime}
									hint=""
								/>
							</div>
							<div className="text-xs text-white/65">{snoozed ? t("pluginQuality.timerUi.snoozeWaiting") : hint}</div>
						</div>
						<div className="flex flex-col items-end gap-1">
							<IconButton
								label={
									snoozed
										? t("pluginQuality.timerUi.restart")
										: running
											? t("marketplace.widgets.timer.pause")
											: t("pluginQuality.timerUi.resume")
								}
								className={primaryButton}
								onClick={snoozed ? () => restartTimer(current) : toggleTimer}
							>
								{running ? <PauseIcon size={16} aria-hidden="true" /> : <PlayIcon size={16} aria-hidden="true" />}
							</IconButton>
							<button
								ref={menuTriggerRef}
								type="button"
								aria-expanded={menuOpen}
								aria-label={t("pluginQuality.timerUi.moreActions")}
								title={t("pluginQuality.timerUi.moreActions")}
								onClick={() => setMenuOpen((open) => !open)}
								className="grid size-7 place-items-center rounded-full text-white/65 hover:bg-white/10 hover:text-white"
							>
								<EllipsisIcon size={17} aria-hidden="true" />
							</button>
						</div>
					</div>
				)}
				{menuOpen && (
					<div
						ref={menuRef}
						role="menu"
						className={`absolute top-1 z-20 flex max-h-20 w-max max-w-[calc(100%-20px)] flex-col gap-1 overflow-y-auto rounded-xl bg-neutral-900/95 p-1.5 shadow-lg ring-1 ring-white/12 backdrop-blur-md ${liveCountdown ? "right-2" : "right-12"}`}
					>
						<div className="flex flex-wrap items-center gap-1">
							{!snoozed &&
								[-60, 60].map((delta) => (
									<button
										key={delta}
										type="button"
										aria-label={adjustLabel(delta)}
										title={adjustLabel(delta)}
										onClick={() => adjustTimer(current, delta)}
										className="rounded-md bg-white/8 px-2 py-1 text-xs tabular-nums text-white/90 hover:bg-white/14"
									>
										{delta < 0 ? "−" : "+"}1m
									</button>
								))}
							<button
								type="button"
								className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-white/85 hover:bg-white/10"
								onClick={() => {
									setMenuOpen(false);
									if (snoozed) finishTimer(current);
									else resetTimer(current);
								}}
							>
								{snoozed ? <CheckIcon size={13} aria-hidden="true" /> : <RotateCcwIcon size={13} aria-hidden="true" />}
								{snoozed ? t("pluginQuality.timerUi.done") : t("marketplace.widgets.timer.reset")}
							</button>
							<button
								type="button"
								className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-white/85 hover:bg-white/10"
								onClick={() => {
									setMenuOpen(false);
									addNewTimer();
								}}
							>
								<PlusIcon size={13} aria-hidden="true" />
								{t("marketplace.widgets.timer.add")}
							</button>
						</div>
						{snapshot.timers.length > 1 && (
							<div className="flex flex-wrap items-center gap-1 border-t border-white/8 pt-1">
								{snapshot.timers.map((timer, index) => (
									<button
										key={timer.id}
										type="button"
										className={
											timer.id === current.id
												? "flex max-w-34 items-center gap-1 truncate rounded-md bg-violet-300/18 px-2 py-0.5 text-[11px] text-violet-100"
												: "flex max-w-34 items-center gap-1 truncate rounded-md bg-white/6 px-2 py-0.5 text-[11px] text-white/75 hover:bg-white/10 hover:text-white"
										}
										aria-pressed={timer.id === current.id}
										onClick={() => {
											selectTimer(timer.id);
											setMenuOpen(false);
										}}
									>
										<span className="truncate">{timer.name || t("pluginQuality.timerNumber", { n: index + 1 })}</span>
										{timer.id === current.id && (
											<CheckIcon size={11} className="shrink-0 text-violet-300" aria-hidden="true" />
										)}
									</button>
								))}
							</div>
						)}
					</div>
				)}
			</div>
		);
	}

	const modes = [
		{ value: "countdown" as const, label: t("marketplace.widgets.timer.countdownMode"), Icon: HourglassIcon },
		{ value: "stopwatch" as const, label: t("marketplace.widgets.timer.stopwatch"), Icon: TimerIcon },
		{ value: "clock" as const, label: t("marketplace.widgets.timer.clock"), Icon: ClockIcon },
	];
	const selectedModeIndex = Math.max(
		0,
		modes.findIndex(({ value }) => current.mode === value),
	);
	const timeFields = [
		{ field: "hours" as const, value: hours, max: 99, label: t("marketplace.widgets.timer.hours") },
		{ field: "minutes" as const, value: minutes, max: 59, label: t("marketplace.widgets.timer.minutes") },
		{ field: "seconds" as const, value: seconds, max: 59, label: t("marketplace.widgets.timer.seconds") },
	];
	return (
		<div
			className="@container flex flex-col gap-1 px-2 py-0.5 text-white"
			data-no-drag
			data-timer-panel="idle"
			onClick={(event) => event.stopPropagation()}
		>
			<div className="flex min-w-0 shrink-0 items-center justify-between gap-2">
				<fieldset className="w-full max-w-75 min-w-0 rounded-full bg-white/8 p-0.5 @max-[330px]:max-w-28">
					<legend className="sr-only">{t("pluginQuality.timerUi.mode")}</legend>
					<div className="grid grid-cols-3">
						<span
							aria-hidden="true"
							className="pointer-events-none col-start-1 row-start-1 rounded-full bg-violet-300/20 transition-transform duration-250 ease-out motion-reduce:transition-none"
							style={{ transform: `translateX(${selectedModeIndex * 100}%)` }}
						/>
						{modes.map(({ value, label, Icon }, index) => (
							<button
								key={value}
								type="button"
								aria-label={label}
								title={label}
								aria-pressed={current.mode === value}
								style={{ gridColumnStart: index + 1 }}
								onClick={() => {
									setEditing(false);
									changeMode(current, value, defaultDuration);
								}}
								className="relative row-start-1 flex h-6 min-w-0 items-center justify-center gap-1.5 rounded-full px-1 text-[11px] font-semibold text-white/65 transition-colors hover:text-white aria-pressed:text-violet-100"
							>
								<Icon size={13} className="shrink-0" aria-hidden="true" />
								<span className="whitespace-nowrap @max-[330px]:hidden">{label}</span>
							</button>
						))}
					</div>
				</fieldset>
				{addButton}
			</div>
			{timerSwitcher}
			<div className={idleLayout}>
				<div className="flex min-w-0 flex-col items-start gap-0.5">
					<TimerIcon size={23} className="ml-0.5 text-violet-300" aria-hidden="true" />
					<input
						aria-label={t("marketplace.widgets.timer.name")}
						value={current.name}
						onFocus={() => {
							keepOpen(true, "timer-edit");
							void command("focus_island");
						}}
						onBlur={() => keepOpen(false, "timer-edit")}
						onKeyDown={(event) => {
							if (event.key !== "Escape") return;
							event.stopPropagation();
							event.currentTarget.blur();
						}}
						onChange={(event) => patchTimer(current.id, { name: event.target.value })}
						placeholder={t("pluginQuality.timerUi.timerName")}
						className="min-w-0 w-full rounded-md border border-transparent bg-transparent px-0.5 py-1 text-[11px] text-white outline-none placeholder:text-white/45 focus:border-white/15 focus:bg-white/5"
					/>
				</div>
				<div className="flex min-w-0 flex-col items-center text-center">
					{editing && current.mode === "clock" ? (
						<div className="flex min-w-0 flex-wrap items-center justify-center gap-1">
							<input
								aria-label={t("marketplace.widgets.timer.endAt")}
								type="time"
								value={clockDraft}
								onFocus={() => {
									keepOpen(true, "timer-edit");
									void command("focus_island");
								}}
								onBlur={() => keepOpen(false, "timer-edit")}
								onKeyDown={(event) => {
									if (event.key === "Enter") applyClockEdit();
									if (event.key === "Escape") {
										event.stopPropagation();
										setEditing(false);
									}
								}}
								onChange={(event) => setClockDraft(event.target.value)}
								className="min-w-0 max-w-full rounded-lg border border-white/10 bg-white/8 px-1.5 py-1.5 text-base tabular-nums text-white [color-scheme:dark]"
							/>
							<IconButton label={t("marketplace.widgets.timer.set")} className={smallButton} onClick={applyClockEdit}>
								<CheckIcon size={14} aria-hidden="true" />
							</IconButton>
						</div>
					) : editing ? (
						<div className="flex min-w-0 items-end justify-center gap-1">
							{timeFields.map(({ field, value, max, label }) => (
								<label
									key={field}
									className="flex min-w-0 max-w-12 flex-col items-center gap-1 text-[9px] text-white/65"
								>
									{label}
									<input
										aria-label={label}
										type="number"
										min="0"
										max={max}
										value={value}
										onFocus={() => {
											keepOpen(true, "timer-edit");
											void command("focus_island");
										}}
										onBlur={() => keepOpen(false, "timer-edit")}
										onKeyDown={(event) => {
											if (event.key === "Enter") applyCountdownEdit();
											if (event.key === "Escape") {
												event.stopPropagation();
												setEditing(false);
											}
										}}
										onChange={(event) =>
											patchTimer(current.id, {
												durationDraft: { ...current.durationDraft, [field]: event.target.value },
											})
										}
										className="w-full min-w-0 rounded-lg border border-white/10 bg-white/8 px-1 py-1.5 text-center text-sm tabular-nums text-white"
									/>
								</label>
							))}
							<IconButton
								label={t("marketplace.widgets.timer.set")}
								className={smallButton}
								onClick={applyCountdownEdit}
							>
								<CheckIcon size={14} aria-hidden="true" />
							</IconButton>
						</div>
					) : (
						<div
							className={
								showIdleAdjustment
									? "grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1"
									: "w-full min-w-0"
							}
						>
							{showIdleAdjustment && (
								<IconButton
									label={adjustLabel(-60)}
									className={adjustButton}
									disabled={current.completed}
									onClick={() => adjustTimer(current, -60)}
								>
									<MinusIcon size={14} aria-hidden="true" />
								</IconButton>
							)}
							<button
								type="button"
								disabled={current.mode === "stopwatch"}
								aria-label={t("pluginQuality.timerUi.editTime")}
								title={t("pluginQuality.timerUi.editTime")}
								onClick={current.mode === "clock" ? beginClockEdit : () => setEditing(true)}
								className="flex h-17 w-full min-w-0 justify-center rounded-xl transition-colors hover:text-violet-100 disabled:hover:text-white"
							>
								<HydrationReadout layout="stacked" value={displayedTime} hint="" />
							</button>
							{showIdleAdjustment && (
								<IconButton
									label={adjustLabel(60)}
									className={adjustButton}
									disabled={current.completed}
									onClick={() => adjustTimer(current, 60)}
								>
									<PlusIcon size={14} aria-hidden="true" />
								</IconButton>
							)}
						</div>
					)}
				</div>
				<div className="flex min-w-0 shrink-0 flex-nowrap items-center justify-end gap-1">
					<IconButton
						label={current.completed ? t("pluginQuality.timerUi.restart") : t("marketplace.widgets.timer.start")}
						className={primaryButton}
						onClick={toggleTimer}
						buttonRef={startButtonRef}
						disabled={!canStart}
					>
						{current.completed ? (
							<RotateCcwIcon size={16} aria-hidden="true" />
						) : (
							<PlayIcon size={16} aria-hidden="true" />
						)}
					</IconButton>
					<IconButton
						label={t("marketplace.widgets.timer.reset")}
						className={smallButton}
						onClick={() => {
							setEditing(false);
							resetTimer(current);
						}}
					>
						<RotateCcwIcon size={15} aria-hidden="true" />
					</IconButton>
					{snapshot.timers.length > 1 && (
						<IconButton
							label={t("marketplace.widgets.timer.remove")}
							className={smallButton}
							onClick={() => removeTimer(current)}
						>
							<XIcon size={14} aria-hidden="true" />
						</IconButton>
					)}
				</div>
			</div>
			{current.mode === "countdown" && (
				<div className="flex min-w-0 shrink-0 items-center justify-center">
					<div className="flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none]">
						{[15, 30, 60, 5 * 60, 10 * 60, 25 * 60].map((preset) => (
							<button
								key={preset}
								type="button"
								onClick={() => {
									setEditing(false);
									setDuration(current.id, preset);
								}}
								className="shrink-0 rounded-full bg-white/6 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-white/75 hover:bg-violet-300/15 hover:text-violet-100 @max-[300px]:px-1.25"
							>
								{formatTimerTime(preset)}
							</button>
						))}
					</div>
				</div>
			)}
		</div>
	);
}
