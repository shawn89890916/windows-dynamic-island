import {
	AlarmClockIcon,
	BellRingIcon,
	CheckIcon,
	ClockIcon,
	PauseIcon,
	PlayIcon,
	PlusIcon,
	RotateCcwIcon,
	TimerIcon,
	XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { languageSetting, resolveLocale, translator, useT } from "../../i18n";
import { getSetting } from "../../settings";
import { timerClockTarget } from "./timerClock";
import {
	advanceTimerState,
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
		const selected = snapshot.timers.find((item) => item.id === snapshot.selectedId);
		const running = selected?.running ? selected : snapshot.timers.find((item) => item.running);
		const paused = snapshot.timers.find((item) => item.hasStarted && !item.completed && !item.running);
		const snoozed = snapshot.timers
			.filter((item) => item.snoozeEndAt != null)
			.sort((a, b) => (a.snoozeEndAt ?? 0) - (b.snoozeEndAt ?? 0))[0];
		const timer = reminder ?? snoozed ?? running ?? paused;
		if (!timer) {
			pluginSdk?.setPluginActivity(TIMER_ID, null);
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
			ambient: timer.running || isSnoozed,
			swipeActivityKey: timer.id,
			priority: 86,
			left: isSnoozed
				? `${t("pluginQuality.timerUi.snooze")}${title ? ` · ${title}` : ""}`
				: `${title}${!timer.running && timer.hasStarted && !timer.completed ? " · ⏸" : ""}`,
			right: time,
			shortValue: isSnoozed ? undefined : time,
			sub: isSnoozed ? t("pluginQuality.timerUi.snooze") : timer.name || title,
			pulse: Boolean(reminder),
			progress:
				!isSnoozed && timer.mode === "countdown"
					? Math.min(
							100,
							Math.max(0, Math.round(100 * (1 - timer.remainingSeconds / Math.max(1, timer.durationSeconds)))),
						)
					: undefined,
			accent: "#A78BFA",
			icon: isSnoozed ? "AlarmClock" : "Timer",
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
	const [delay, setDelay] = useState(defaultSnoozeMinutes);
	useEffect(() => setDelay(defaultSnoozeMinutes), [defaultSnoozeMinutes]);
	const options = [...new Set([1, 3, 5, 10, defaultSnoozeMinutes, customSnoozeMinutes])];
	return (
		<div className="flex h-full min-h-0 flex-col gap-3 rounded-[28px] bg-black px-5 py-4 text-white" data-no-drag>
			<div className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-white/65">
				<BellRingIcon size={15} className="shrink-0 text-violet-300" aria-hidden="true" />
				<span className="shrink-0">{t("pluginQuality.timerUi.completion")}</span>
				{timer.name && <span className="min-w-0 truncate text-white/45">· {timer.name}</span>}
			</div>
			<div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
				<div className="min-w-0">
					<h1 className="truncate text-[clamp(38px,9cqw,60px)] font-bold leading-[1.04] tracking-[-0.045em] text-white">
						{t("pluginQuality.timerUi.timeUp")}
					</h1>
					<p className="mt-1 truncate text-[13px] text-white/55">
						{t("pluginQuality.timerUi.countdownEnded", {
							name: timer.name || t("marketplace.widgets.timer.countdownMode"),
						})}
					</p>
				</div>
				<div className="font-mono text-[clamp(24px,6cqw,34px)] font-semibold leading-none tabular-nums text-violet-300">
					00:00
				</div>
			</div>
			<div className="h-px shrink-0 bg-white/10" />
			<div className="flex flex-wrap items-center justify-between gap-2">
				{snoozeEnabled ? (
					<div className="flex items-center gap-2">
						<label htmlFor="timer-snooze-delay" className="text-[11px] text-white/45">
							{t("pluginQuality.timerUi.snoozeDelay")}
						</label>
						<select
							id="timer-snooze-delay"
							aria-label={t("pluginQuality.timerUi.snoozeDelay")}
							value={delay}
							onChange={(event) => setDelay(Number(event.target.value))}
							className="h-8 rounded-xl border border-white/10 bg-white/8 px-2 text-xs text-white outline-none focus-visible:border-violet-300/60"
						>
							{options.map((minutes) => (
								<option key={minutes} value={minutes} className="bg-neutral-900 text-white">
									{minutes === customSnoozeMinutes && ![1, 3, 5, 10].includes(minutes)
										? t("pluginQuality.timerUi.customMinutes", { n: minutes })
										: t("pluginQuality.timerUi.minutes", { n: minutes })}
								</option>
							))}
						</select>
					</div>
				) : (
					<span className="text-[11px] text-white/45" />
				)}
				<div className="flex items-center gap-2">
					{snoozeEnabled && (
						<button
							type="button"
							onClick={() => onSnooze(delay)}
							className="h-9 rounded-2xl bg-white/9 px-3 text-[12px] font-semibold text-white/80 transition-colors hover:bg-white/14"
						>
							{t("pluginQuality.timerUi.snooze")}
						</button>
					)}
					<button
						type="button"
						onClick={onRestart}
						className="h-9 rounded-2xl bg-violet-300/16 px-3 text-[12px] font-semibold text-violet-100 transition-colors hover:bg-violet-300/24"
					>
						{t("pluginQuality.timerUi.restart")}
					</button>
					<button
						type="button"
						onClick={onDone}
						className="grid size-9 place-items-center rounded-full bg-white/9 text-white/70 transition-colors hover:bg-white/14 hover:text-white"
						aria-label={t("pluginQuality.timerUi.done")}
						title={t("pluginQuality.timerUi.done")}
					>
						<CheckIcon size={16} aria-hidden="true" />
					</button>
				</div>
			</div>
		</div>
	);
}

const roundButton = "grid size-10 shrink-0 place-items-center rounded-full transition-colors disabled:opacity-35";
const primaryButton = `${roundButton} bg-violet-300/18 text-violet-100 hover:bg-violet-300/28`;
const secondaryButton = `${roundButton} bg-white/8 text-white/70 hover:bg-white/13 hover:text-white`;

function IconButton({
	label,
	className,
	children,
	onClick,
	disabled = false,
}: {
	label: string;
	className: string;
	children: ReactNode;
	onClick: () => void;
	disabled?: boolean;
}) {
	return (
		<button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={className}>
			{children}
		</button>
	);
}

export function TimerWidget({ settings = {} }: { settings?: Record<string, unknown> }) {
	const t = useT();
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
	// biome-ignore lint/correctness/useExhaustiveDependencies: Reset the local editor only when the selected timer changes.
	useEffect(() => setEditing(false), [current?.id]);
	if (!current) return null;

	const running = current.running;
	const snoozed = !running && current.snoozeEndAt != null;
	const editingLocked = running || (current.hasStarted && !current.completed);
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

	const activeHeader = (
		<div className="flex h-8 min-w-0 shrink-0 items-center gap-2">
			<TimerIcon size={15} className="shrink-0 text-violet-300" aria-hidden="true" />
			<input
				aria-label={t("marketplace.widgets.timer.name")}
				value={current.name}
				disabled={editingLocked || snoozed}
				onChange={(event) => patchTimer(current.id, { name: event.target.value })}
				placeholder={t("pluginQuality.timerUi.timerName")}
				className="h-7 min-w-0 w-28 rounded-lg border border-transparent bg-transparent px-1 text-[12px] font-semibold text-white outline-none placeholder:text-white/35 focus:border-white/10 focus:bg-white/5 disabled:opacity-60"
			/>
			<div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
				{snapshot.timers.map((timer, index) => (
					<button
						key={timer.id}
						type="button"
						aria-pressed={current.id === timer.id}
						onClick={() => selectTimer(timer.id)}
						className={`shrink-0 rounded-full px-2 py-1 text-[10px] transition-colors ${current.id === timer.id ? "bg-violet-300/18 text-violet-100" : "bg-white/6 text-white/45 hover:text-white/75"}`}
					>
						{timer.name || t("pluginQuality.timerNumber", { n: index + 1 })}
						{timer.running ? ` · ${formatTimerTime(timer.remainingSeconds)}` : ""}
					</button>
				))}
			</div>
			<IconButton
				label={t("marketplace.widgets.timer.add")}
				className="grid size-7 shrink-0 place-items-center rounded-full bg-white/8 text-white/70 transition-colors hover:bg-white/14 hover:text-white"
				onClick={addNewTimer}
			>
				<PlusIcon size={14} aria-hidden="true" />
			</IconButton>
		</div>
	);

	if (currentReminder) {
		return (
			<div className="@container h-full min-h-0 bg-black p-1" data-no-drag onClick={(event) => event.stopPropagation()}>
				<TimerCompletionView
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

	if (snoozed) {
		return (
			<div
				className="@container flex h-full min-h-0 flex-col gap-3 rounded-[28px] bg-black px-4 py-3 text-white"
				data-no-drag
				onClick={(event) => event.stopPropagation()}
			>
				{activeHeader}
				<div className="grid min-h-0 flex-1 grid-cols-[minmax(74px,.8fr)_minmax(0,1fr)_auto] items-center gap-3">
					<div className="min-w-0">
						<AlarmClockIcon size={24} className="mb-1 text-violet-300" aria-hidden="true" />
						<div className="truncate text-[11px] font-semibold text-white/70">{t("pluginQuality.timerUi.snooze")}</div>
					</div>
					<div className="min-w-0 text-center">
						<div className="whitespace-nowrap font-mono text-[clamp(36px,11cqw,60px)] font-bold leading-none tracking-[-0.04em] tabular-nums text-white">
							{formatTimerTime(snoozeRemaining)}
						</div>
						<div className="mt-1 text-[11px] text-white/45">
							{current.name || t("pluginQuality.timerUi.snoozeWaiting")}
						</div>
					</div>
					<div className="flex flex-col gap-2">
						<IconButton
							label={t("pluginQuality.timerUi.restart")}
							className={primaryButton}
							onClick={() => restartTimer(current)}
						>
							<PlayIcon size={16} aria-hidden="true" />
						</IconButton>
						<IconButton
							label={t("pluginQuality.timerUi.done")}
							className={secondaryButton}
							onClick={() => finishTimer(current)}
						>
							<CheckIcon size={15} aria-hidden="true" />
						</IconButton>
					</div>
				</div>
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
	const hint =
		current.mode === "stopwatch"
			? t("pluginQuality.timerUi.elapsed")
			: current.mode === "clock"
				? t("pluginQuality.timerUi.clockTarget")
				: t("pluginQuality.timerUi.remaining");
	const showProgress = running && current.mode === "countdown";
	const progress = showProgress
		? Math.min(100, Math.max(0, 100 * (1 - remaining / Math.max(1, current.durationSeconds))))
		: 0;
	const modeOptions = [
		{ value: "countdown" as const, label: t("marketplace.widgets.timer.countdownMode"), Icon: TimerIcon },
		{ value: "stopwatch" as const, label: t("marketplace.widgets.timer.stopwatch"), Icon: ClockIcon },
		{ value: "clock" as const, label: t("marketplace.widgets.timer.clock"), Icon: AlarmClockIcon },
	];

	return (
		<div
			className="@container flex h-full min-h-0 flex-col gap-2 rounded-[28px] bg-black px-4 py-3 text-white"
			data-no-drag
			onClick={(event) => event.stopPropagation()}
		>
			{activeHeader}
			{editingLocked ? (
				<div className="flex min-h-0 flex-1 flex-col justify-center gap-2">
					<div className="grid min-h-0 flex-1 grid-cols-[minmax(72px,.8fr)_minmax(0,1fr)_auto] items-center gap-3">
						<div className="min-w-0">
							<TimerIcon size={24} className="mb-1 text-violet-300" aria-hidden="true" />
							<div className="truncate text-[11px] font-semibold text-white/70">
								{current.name ||
									t(
										`marketplace.widgets.timer.${current.mode === "stopwatch" ? "stopwatch" : current.mode === "clock" ? "clock" : "countdownMode"}`,
									)}
							</div>
						</div>
						<div className="min-w-0 text-center">
							<div className="whitespace-nowrap font-mono text-[clamp(36px,11cqw,64px)] font-bold leading-none tracking-[-0.045em] tabular-nums text-white">
								{displayedTime}
							</div>
							<div className="mt-1 text-[11px] text-white/45">{hint}</div>
							<div className="mt-1 flex items-center justify-center gap-1">
								<button
									type="button"
									onClick={() => adjustTimer(current, -60)}
									className="rounded-lg px-2 py-0.5 text-[10px] text-white/45 hover:bg-white/8 hover:text-white/75"
								>
									−1m
								</button>
								<button
									type="button"
									onClick={() => adjustTimer(current, 60)}
									className="rounded-lg px-2 py-0.5 text-[10px] text-white/45 hover:bg-white/8 hover:text-white/75"
								>
									+1m
								</button>
							</div>
						</div>
						<div className="flex flex-col gap-2">
							<IconButton
								label={running ? t("marketplace.widgets.timer.pause") : t("pluginQuality.timerUi.resume")}
								className={primaryButton}
								onClick={toggleTimer}
							>
								{running ? <PauseIcon size={16} aria-hidden="true" /> : <PlayIcon size={16} aria-hidden="true" />}
							</IconButton>
							<IconButton
								label={t("marketplace.widgets.timer.reset")}
								className={secondaryButton}
								onClick={() => resetTimer(current)}
							>
								<RotateCcwIcon size={15} aria-hidden="true" />
							</IconButton>
						</div>
					</div>
					{showProgress && (
						<div className="h-[3px] w-full overflow-hidden rounded-full bg-white/10">
							<div
								className="h-full rounded-full bg-violet-300 transition-[width] duration-300"
								style={{ width: `${progress}%` }}
							/>
						</div>
					)}
				</div>
			) : (
				<>
					<div className="grid min-h-0 flex-1 grid-cols-[minmax(75px,.78fr)_minmax(0,1fr)_44px] items-center gap-2">
						<div className="flex flex-col gap-1">
							{modeOptions.map(({ value, label, Icon }) => (
								<button
									key={value}
									type="button"
									disabled={editingLocked || snoozed}
									aria-pressed={current.mode === value}
									onClick={() => changeMode(current, value, defaultDuration)}
									className={`flex h-8 min-w-0 items-center gap-2 rounded-xl px-2 text-left text-[10px] transition-colors disabled:opacity-40 ${current.mode === value ? "bg-violet-300/16 text-violet-100" : "text-white/48 hover:bg-white/6 hover:text-white/75"}`}
								>
									<Icon size={14} className="shrink-0" aria-hidden="true" />
									<span className="truncate">{label}</span>
								</button>
							))}
						</div>
						<div className="flex min-w-0 flex-col items-center justify-center gap-1">
							{editing ? (
								current.mode === "clock" ? (
									<div className="flex min-w-0 flex-col items-center gap-2">
										<input
											aria-label={t("marketplace.widgets.timer.endAt")}
											type="time"
											value={clockDraft}
											onChange={(event) => setClockDraft(event.target.value)}
											className="h-12 rounded-xl border border-white/10 bg-white/8 px-3 font-mono text-2xl text-white [color-scheme:dark]"
										/>
										<button
											type="button"
											onClick={applyClockEdit}
											className="rounded-full bg-violet-300/18 px-3 py-1 text-[11px] font-semibold text-violet-100"
										>
											{t("marketplace.widgets.timer.set")}
										</button>
									</div>
								) : (
									<div className="flex min-w-0 items-end gap-1">
										{[
											{ field: "hours" as const, value: hours, max: 99, label: t("marketplace.widgets.timer.hours") },
											{
												field: "minutes" as const,
												value: minutes,
												max: 59,
												label: t("marketplace.widgets.timer.minutes"),
											},
											{
												field: "seconds" as const,
												value: seconds,
												max: 59,
												label: t("marketplace.widgets.timer.seconds"),
											},
										].map(({ field, value, max, label }) => (
											<label key={field} className="flex min-w-0 flex-col items-center gap-1 text-[9px] text-white/45">
												{label}
												<input
													aria-label={String(label)}
													type="number"
													min="0"
													max={max}
													value={value}
													onChange={(event) =>
														patchTimer(current.id, {
															durationDraft: { ...current.durationDraft, [field]: event.target.value },
														})
													}
													className="w-12 rounded-lg border border-white/10 bg-white/8 px-1 py-2 text-center font-mono text-sm text-white"
												/>
											</label>
										))}
										<button
											type="button"
											onClick={applyCountdownEdit}
											className="mb-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-violet-300/18 text-violet-100"
											aria-label={t("marketplace.widgets.timer.set")}
											title={t("marketplace.widgets.timer.set")}
										>
											<CheckIcon size={15} />
										</button>
									</div>
								)
							) : (
								<button
									type="button"
									disabled={current.mode === "stopwatch" || editingLocked || snoozed}
									aria-label={t("pluginQuality.timerUi.editTime")}
									title={t("pluginQuality.timerUi.editTime")}
									onClick={current.mode === "clock" ? beginClockEdit : () => setEditing(true)}
									className="max-w-full whitespace-nowrap font-mono text-[clamp(34px,11cqw,62px)] font-bold leading-none tracking-[-0.05em] tabular-nums text-white transition-colors hover:text-violet-100 disabled:cursor-default disabled:hover:text-white"
								>
									{displayedTime}
								</button>
							)}
							<div className="text-[10px] text-white/42">
								{current.mode === "stopwatch"
									? t("pluginQuality.timerUi.elapsed")
									: current.mode === "clock"
										? t("pluginQuality.timerUi.clockTarget")
										: t("pluginQuality.timerUi.tapToEdit")}
							</div>
							{current.mode !== "stopwatch" && !editing && (
								<div className="flex items-center gap-1">
									<button
										type="button"
										disabled={editingLocked || current.completed}
										onClick={() => adjustTimer(current, -60)}
										className="rounded-lg px-2 py-0.5 text-[10px] text-white/45 transition-colors hover:bg-white/8 hover:text-white/75 disabled:opacity-35"
									>
										−1m
									</button>
									<button
										type="button"
										disabled={editingLocked || current.completed}
										onClick={() => adjustTimer(current, 60)}
										className="rounded-lg px-2 py-0.5 text-[10px] text-white/45 transition-colors hover:bg-white/8 hover:text-white/75 disabled:opacity-35"
									>
										+1m
									</button>
								</div>
							)}
						</div>
						<div className="flex flex-col gap-2">
							<IconButton
								label={current.completed ? t("pluginQuality.timerUi.restart") : t("marketplace.widgets.timer.start")}
								className={primaryButton}
								onClick={toggleTimer}
								disabled={!canStart || snoozed}
							>
								{current.completed ? (
									<RotateCcwIcon size={16} aria-hidden="true" />
								) : (
									<PlayIcon size={16} aria-hidden="true" />
								)}
							</IconButton>
							<IconButton
								label={t("marketplace.widgets.timer.reset")}
								className={secondaryButton}
								onClick={() => resetTimer(current)}
								disabled={snoozed}
							>
								<RotateCcwIcon size={15} aria-hidden="true" />
							</IconButton>
							{snapshot.timers.length > 1 && (
								<IconButton
									label={t("marketplace.widgets.timer.remove")}
									className="grid size-8 shrink-0 place-items-center rounded-full bg-white/6 text-white/45 hover:bg-white/10 hover:text-white/75"
									onClick={() => removeTimer(current)}
								>
									<XIcon size={14} aria-hidden="true" />
								</IconButton>
							)}
						</div>
					</div>
					<div className="flex h-7 shrink-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
						{current.mode === "countdown" &&
							[15, 30, 60, 5 * 60, 10 * 60, 25 * 60].map((preset) => (
								<button
									key={preset}
									type="button"
									disabled={editingLocked || snoozed}
									onClick={() => setDuration(current.id, preset)}
									className="shrink-0 rounded-full bg-white/6 px-2.5 py-1 text-[10px] font-medium text-white/48 transition-colors hover:bg-violet-300/15 hover:text-violet-100 disabled:opacity-35"
								>
									{formatTimerTime(preset)}
								</button>
							))}
					</div>
				</>
			)}
		</div>
	);
}
