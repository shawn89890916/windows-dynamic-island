import {
	BellIcon,
	EllipsisIcon,
	HourglassIcon,
	PauseIcon,
	PlayIcon,
	RotateCcwIcon,
	TimerIcon,
	XIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { type Translate, translator, useLocale, useT } from "../../i18n";
import type { PluginActivity } from "../activity";
import { reactPet } from "../coopanionEvents";
import { timerClockTarget } from "./timerClock";
import {
	advanceTimerState,
	formatTimerTime,
	isTimerPaused,
	normalizeReminderQueue,
	pausedCompactDeadline,
	removeReminder,
	snoozeDeadline,
	type TimerEntry,
	type TimerMode,
	type TimerState,
	timerRemainingProgress,
} from "./timerState";

const STORAGE_KEY = "island_timer_state";
const DEFAULT_DURATION = 10 * 60;
const TIMER_ID = "com.island.timer";
const TIMER_ORANGE = "#FF9F0A";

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
	pausedAt: null,
	snoozeEndAt: null,
	reminderSequence: 0,
});

function normalizeTimer(saved: Partial<TimerEntry>, id?: string): TimerEntry {
	const mode = saved.mode === "stopwatch" || saved.mode === "clock" ? saved.mode : "countdown";
	const duration =
		typeof saved.durationSeconds === "number" && Number.isFinite(saved.durationSeconds)
			? Math.max(0, saved.durationSeconds)
			: mode === "stopwatch"
				? 0
				: DEFAULT_DURATION;
	const completed = saved.completed === true;
	const running =
		!completed && saved.running === true && Number.isFinite(mode === "stopwatch" ? saved.startedAt : saved.endAt);
	const remaining = Number.isFinite(saved.remainingSeconds) ? Math.max(0, saved.remainingSeconds ?? 0) : duration;
	const fallback = createTimer("", duration, mode);
	const hasStarted = running || completed || (saved.hasStarted ?? remaining !== duration);
	return {
		...fallback,
		...saved,
		id: id ?? saved.id ?? fallback.id,
		name: typeof saved.name === "string" ? saved.name : "",
		mode,
		durationSeconds: duration,
		remainingSeconds: completed ? 0 : remaining,
		running,
		completed,
		hasStarted,
		pausedAt: !running && !completed && hasStarted && Number.isFinite(saved.pausedAt) ? saved.pausedAt : null,
	};
}

function loadState(): TimerState {
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as
			| (Partial<TimerState> & Partial<TimerEntry>)
			| null;
		if (Array.isArray(saved?.timers)) {
			const timers = saved.timers
				.filter((timer) => timer && typeof timer === "object")
				.map((timer) => normalizeTimer(timer));
			const first = timers[0];
			if (first)
				return {
					timers,
					selectedId: timers.find((timer) => timer.id === saved.selectedId)?.id ?? first.id,
					reminderQueue: normalizeReminderQueue(saved.reminderQueue, timers),
				};
		} else if (saved && typeof saved.durationSeconds === "number") {
			const timer = normalizeTimer(saved, "migrated-timer");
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
	soundEnabled: true,
	notificationEnabled: true,
	completionAlertEnabled: true,
	snoozeEnabled: true,
	volume: 0.65,
	soundTone: "classic",
};

const pluginSdk = (
	globalThis as typeof globalThis & {
		__ISLAND_PLUGIN_SDK__: {
			setPluginActivity: (id: string, value: PluginActivity | null) => void;
			Island: Pick<typeof import("../../island"), "useIsland">;
			Bridge: Pick<typeof import("../../bridge"), "command">;
		};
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

const getTimerState = () => state;

function useTimerState() {
	return useSyncExternalStore(subscribe, getTimerState);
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

function alarm(timer: TimerEntry, t: Translate) {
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
			void context.resume().catch(() => {});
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
	reactPet(timer.pausedAt == null ? "timer.started" : "timer.resumed");
	stopAlarm(timer.id);
	if (
		timerPreferences.notificationEnabled &&
		timer.mode !== "stopwatch" &&
		typeof Notification !== "undefined" &&
		Notification.permission === "default"
	)
		void Notification.requestPermission().catch(() => {});
	if (typeof AudioContext !== "undefined") {
		try {
			soundContext ??= new AudioContext();
			void soundContext.resume().catch(() => {});
		} catch {
			/* sound can stay unavailable */
		}
	}
	dismissReminder(timer.id);
	const clean = { ...timer, pausedAt: null, snoozeEndAt: null };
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
		timer.mode === "clock" && (!timer.hasStarted || timer.completed)
			? timerClockTarget(timer.clockTime, now)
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
	const now = Date.now();
	const remainingSeconds =
		timer.mode === "stopwatch"
			? Math.max(0, Math.floor((now - (timer.startedAt ?? now)) / 1000))
			: Math.max(0, Math.ceil(((timer.endAt ?? now) - now) / 1000));
	// Let the background complete an elapsed timer, even if the user clicks before its next tick.
	if (!timer.running || (timer.mode !== "stopwatch" && remainingSeconds === 0)) return;
	reactPet("timer.paused");
	patchTimer(timer.id, {
		running: false,
		startedAt: null,
		endAt: null,
		remainingSeconds,
		hasStarted: true,
		pausedAt: now,
	});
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
		pausedAt: null,
		snoozeEndAt: null,
	});
}

function restartTimer(timer: TimerEntry) {
	startTimer({ ...timer, remainingSeconds: timer.durationSeconds, completed: true, snoozeEndAt: null });
}

function setDuration(id: string, seconds: number) {
	const durationSeconds = Math.max(0, Math.min(359999, seconds));
	patchTimer(id, {
		durationDraft: undefined,
		countdownSeconds: durationSeconds,
		durationSeconds,
		remainingSeconds: durationSeconds,
	});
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
		endAt: timer.running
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
		pausedAt: null,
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
	if (!timers.length) timers.push(createTimer());
	state = {
		timers,
		selectedId: timers[0]?.id ?? "",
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
		pausedAt: null,
		snoozeEndAt: null,
	});
}

export function TimerBackground({ settings = {} }: { settings?: Record<string, unknown> }) {
	const snapshot = useTimerState();
	const locale = useLocale();
	useEffect(() => {
		timerPreferences = {
			soundEnabled: settings.soundEnabled !== false,
			notificationEnabled: settings.notificationEnabled !== false,
			completionAlertEnabled: settings.completionAlertEnabled !== false,
			snoozeEnabled: settings.snoozeEnabled !== false,
			volume: Math.max(0, Math.min(1, Number(settings.volume ?? 65) / 100)),
			soundTone: String(settings.soundTone ?? "classic"),
		};
		if (!timerPreferences.completionAlertEnabled && state.reminderQueue.length) {
			state = { ...state, reminderQueue: [] };
			publish();
		}
	}, [settings]);
	useEffect(() => {
		const t = translator(locale);
		const tick = () => {
			const result = advanceTimerState(state, Date.now(), timerPreferences.completionAlertEnabled);
			if (!result.changed) return;
			if (
				result.state.timers.some(
					(item) => item.completed && state.timers.some((old) => old.id === item.id && old.running),
				)
			)
				reactPet("timer.completed");
			state = result.state;
			publish(result.persist);
			for (const timer of result.alerts) alarm(timer, t);
		};
		const onStorage = (event: StorageEvent) => {
			if (event.key !== STORAGE_KEY || !event.newValue) return;
			state = loadState();
			publish(false);
			tick();
		};
		tick();
		window.addEventListener("storage", onStorage);
		document.addEventListener("visibilitychange", tick);
		const interval = window.setInterval(tick, 250);
		return () => {
			window.clearInterval(interval);
			window.removeEventListener("storage", onStorage);
			document.removeEventListener("visibilitychange", tick);
		};
	}, [locale]);
	useEffect(
		() => () => {
			pluginSdk.setPluginActivity(TIMER_ID, null);
			stopAlarm();
			if (soundContext) {
				void soundContext.close().catch(() => {});
				soundContext = null;
			}
		},
		[],
	);

	useEffect(() => {
		const t = translator(locale);
		const updateActivity = (now: number) => {
			const selected = snapshot.timers.find((item) => item.id === snapshot.selectedId);
			const reminder = snapshot.timers.find((item) => item.id === snapshot.reminderQueue[0]);
			const running = selected?.running ? selected : snapshot.timers.find((item) => item.running);
			const paused =
				selected && pausedCompactDeadline(selected) > now
					? selected
					: snapshot.timers.find((item) => pausedCompactDeadline(item) > now);
			const snoozed = snapshot.timers
				.filter((item) => item.snoozeEndAt != null)
				.sort((a, b) => (a.snoozeEndAt ?? 0) - (b.snoozeEndAt ?? 0))[0];
			const completed = selected?.completed ? selected : snapshot.timers.find((item) => item.completed);
			const timer = reminder ?? running ?? paused ?? snoozed ?? completed;
			if (!timer) {
				pluginSdk.setPluginActivity(TIMER_ID, null);
				return;
			}
			const snoozing = timer.snoozeEndAt != null;
			const finished = timer.completed && !snoozing;
			const pausing = isTimerPaused(timer);
			const time = formatTimerTime(
				snoozing ? Math.ceil(((timer.snoozeEndAt ?? now) - now) / 1000) : timer.remainingSeconds,
			);
			const status = finished
				? t("pluginQuality.timerUi.completion")
				: snoozing
					? t("pluginQuality.timerUi.snoozeWaiting")
					: pausing
						? t("pluginQuality.timerUi.paused")
						: timer.name || modeLabel(timer.mode, t, locale);
			pluginSdk.setPluginActivity(TIMER_ID, {
				active: true,
				compactMinimal: true,
				compactWidth: time.length > 5 ? 210 : 186,
				paused: pausing,
				pulse: finished,
				priority: 86,
				swipeActivityKey: timer.id,
				left: status,
				right: time,
				sideLabel: `${status} · ${time}`,
				progress: snoozing || timer.mode === "stopwatch" ? undefined : timerRemainingProgress(timer),
				accent: TIMER_ORANGE,
				standalonePanel: Boolean(reminder),
				forceExpanded: Boolean(reminder),
				activityKey: reminder
					? ["timer-finished", timer.id, timer.lastCompletedAt, timer.reminderSequence ?? 1].join(":")
					: undefined,
			});
		};
		let timeout: number | undefined;
		const syncActivity = () => {
			window.clearTimeout(timeout);
			const now = Date.now();
			updateActivity(now);
			const nextExpiry = Math.min(...snapshot.timers.map(pausedCompactDeadline).filter((deadline) => deadline > now));
			if (Number.isFinite(nextExpiry)) timeout = window.setTimeout(syncActivity, Math.max(0, nextExpiry - Date.now()));
		};
		syncActivity();
		document.addEventListener("visibilitychange", syncActivity);
		return () => {
			window.clearTimeout(timeout);
			document.removeEventListener("visibilitychange", syncActivity);
		};
	}, [locale, snapshot]);
	return null;
}

// Ship the new label with the widget so existing hosts can translate it too.
function modeLabel(mode: TimerMode, t: Translate, locale: string) {
	if (mode === "stopwatch" && locale.startsWith("zh")) return "秒表";
	if (mode === "clock") return locale.startsWith("zh") ? "闹钟" : locale.startsWith("pt") ? "Alarme" : "Alarm";
	return t(mode === "stopwatch" ? "marketplace.widgets.timer.stopwatch" : "marketplace.widgets.timer.countdownMode");
}
const twoDigits = (value: number) => String(value).padStart(2, "0");
const localClock = (time: number) => {
	const date = new Date(time);
	return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
};

const motionPreference = "(prefers-reduced-motion: reduce)";
function subscribeMotionPreference(listener: () => void) {
	const query = window.matchMedia(motionPreference);
	query.addEventListener("change", listener);
	return () => query.removeEventListener("change", listener);
}
const reduceMotion = () => window.matchMedia(motionPreference).matches;

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9F0A]";
const roundButton =
	"grid size-12 shrink-0 cursor-pointer place-items-center rounded-full transition-colors motion-reduce:transition-none disabled:cursor-default disabled:opacity-35";
const orangeButton = "bg-[#FF9F0A]/22 text-[#FF9F0A] hover:bg-[#FF9F0A]/30";
const neutralButton = "bg-white/14 text-[#F5F5F7] hover:bg-white/20";
const setupStartButton = "bg-[#203520] text-[#77CE6B] hover:bg-[#294329]";
const runningPauseButton = "bg-[#392A16] text-[#F5AD48] hover:bg-[#48351E]";
const runningResumeButton = "bg-[#203520] text-[#77CE6B] hover:bg-[#294329]";
const quietButton = "cursor-pointer rounded-full bg-[#2C2C2E] px-2 py-1 text-xs text-[#F5F5F7]/75 hover:bg-[#3A3A3C]";
const completionPulse = "motion-safe:animate-[pulse_2.5s_ease-in-out_infinite]";

function TimerButton({
	label,
	color,
	children,
	onClick,
	disabled,
}: {
	label: string;
	color: string;
	children: ReactNode;
	onClick: () => void;
	disabled?: boolean;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			onClick={onClick}
			disabled={disabled}
			className={[roundButton, color, focusRing].join(" ")}
		>
			{children}
		</button>
	);
}

function TimerWheel({
	min = 0,
	label,
	value,
	max,
	onChange,
}: {
	label: string;
	value: number;
	min?: number;
	max: number;
	onChange: (value: number) => void;
}) {
	const track = useRef<HTMLDivElement>(null);
	const wheelPixels = useRef(0);
	const [draft, setDraft] = useState<string>();
	const { keepOpen } = pluginSdk.Island.useIsland();
	const holdId = useId();
	const hold = `timer-edit:${holdId}`;
	const count = max - min + 1;
	const wrap = (offset: number) => min + ((value - min + offset + count) % count);
	const editing = useRef(false);
	useEffect(
		() => () => {
			if (editing.current) keepOpen(false, hold);
		},
		[hold, keepOpen],
	);
	useEffect(() => {
		const element = track.current;
		if (!element) return;
		const onWheel = (event: WheelEvent) => {
			if (!event.deltaY || event.ctrlKey) return;
			event.preventDefault();
			event.stopPropagation();
			const pixels = event.deltaMode === 0 ? event.deltaY : event.deltaY * 32;
			if (Math.sign(wheelPixels.current) !== Math.sign(pixels)) wheelPixels.current = 0;
			wheelPixels.current += pixels;
			if (Math.abs(wheelPixels.current) < 28) return;
			const step = Math.sign(wheelPixels.current);
			wheelPixels.current = 0;
			setDraft(undefined);
			onChange(min + ((value - min + step + count) % count));
		};
		element.addEventListener("wheel", onWheel, { passive: false });
		return () => element.removeEventListener("wheel", onWheel);
	}, [min, count, onChange, value]);
	return (
		<div
			ref={track}
			data-timer-wheel
			className="relative grid min-w-0 grid-rows-[24px_44px_24px] items-center justify-items-center tabular-nums"
		>
			{[-1, 1].map((offset) => (
				<button
					key={offset}
					type="button"
					tabIndex={-1}
					aria-hidden="true"
					onClick={() => {
						setDraft(undefined);
						onChange(wrap(offset));
					}}
					className={
						"relative grid w-full cursor-pointer place-items-center text-[18px] font-medium leading-none tracking-[-0.025em] text-[#999999]/55 hover:text-[#999999] tabular-nums " +
						(offset < 0 ? "row-start-1" : "row-start-3")
					}
				>
					{twoDigits(wrap(offset))}
				</button>
			))}
			<div className="relative row-start-2 flex min-w-0 items-center justify-center gap-1">
				<input
					type="text"
					inputMode="numeric"
					role="spinbutton"
					aria-label={label}
					aria-valuemin={min}
					aria-valuemax={max}
					aria-valuenow={value}
					value={draft ?? twoDigits(value)}
					onPointerDown={() => {
						void pluginSdk.Bridge.command("focus_island");
					}}
					onFocus={(event) => {
						editing.current = true;
						keepOpen(true, hold);
						event.currentTarget.select();
					}}
					onBlur={() => {
						editing.current = false;
						setDraft(undefined);
						keepOpen(false, hold);
					}}
					onChange={(event) => {
						const digits = event.target.value.replace(/\D/g, "").slice(0, 2);
						setDraft(digits);
						if (digits) onChange(Math.max(min, Math.min(max, Number(digits))));
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter" || event.key === "Escape") {
							event.preventDefault();
							event.stopPropagation();
							event.currentTarget.blur();
						}
						if (event.key === "ArrowUp" || event.key === "ArrowDown") {
							event.preventDefault();
							event.stopPropagation();
							setDraft(undefined);
							onChange(wrap(event.key === "ArrowUp" ? 1 : -1));
						}
					}}
					className={
						"w-[2.2ch] rounded bg-transparent text-center text-[clamp(24px,6.55cqw,34px)] font-semibold leading-none tracking-[-0.025em] text-white tabular-nums " +
						focusRing
					}
					style={{ fontVariantNumeric: "tabular-nums", fontFeatureSettings: '"zero" 0, "tnum" 1' }}
				/>
				<span aria-hidden className="shrink-0 text-[12px] font-medium leading-none text-[#999999]">
					{label}
				</span>
			</div>
		</div>
	);
}

const timeFieldKeys = {
	hours: "marketplace.widgets.timer.hours",
	minutes: "marketplace.widgets.timer.minutes",
	seconds: "marketplace.widgets.timer.seconds",
} as const;

function countdownParts(timer: TimerEntry, defaultDuration: number) {
	const total = timer.countdownSeconds ?? (timer.mode === "countdown" ? timer.durationSeconds : defaultDuration);
	const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
	return (["hours", "minutes", "seconds"] as const).map((unit, index) => {
		const max = index === 0 ? 99 : 59;
		const saved = Number(timer.durationDraft?.[unit] ?? parts[index]);
		return { unit, max, value: Number.isFinite(saved) ? Math.min(max, Math.max(0, Math.floor(saved))) : 0 };
	});
}

const modes = { countdown: HourglassIcon, stopwatch: TimerIcon, clock: BellIcon } as const;

function AlarmPicker({ timer, clock, locale, t }: { timer: TimerEntry; clock: string; locale: string; t: Translate }) {
	const [hour, minute] = clock.split(":").map(Number);
	const twelve = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hour12;
	const set = (h: number, m: number) => setTargetClock(timer.id, `${twoDigits(h)}:${twoDigits(m)}`);
	const pm = hour >= 12;
	return (
		<div
			data-timer-alarm
			data-timer-wheel-group
			className={`relative grid min-w-0 ${twelve ? "grid-cols-3" : "grid-cols-2"}`}
		>
			<SelectionBand />
			<TimerWheel
				label={t("marketplace.widgets.timer.hours")}
				min={twelve ? 1 : 0}
				max={twelve ? 12 : 23}
				value={twelve ? hour % 12 || 12 : hour}
				onChange={(h) => set(twelve ? (h % 12) + (pm ? 12 : 0) : h, minute)}
			/>
			<TimerWheel
				label={t("marketplace.widgets.timer.minutes")}
				max={59}
				value={minute}
				onChange={(m) => set(hour, m)}
			/>
			{twelve && (
				<button
					type="button"
					data-timer-period
					className={`relative self-center rounded-full py-1 text-[clamp(12px,4cqw,19px)] font-semibold text-white ${focusRing}`}
					onClick={() => set((hour + 12) % 24, minute)}
				>
					{pm ? "PM" : "AM"}
				</button>
			)}
		</div>
	);
}

function SelectionBand() {
	return (
		<div
			data-timer-wheel-selection
			aria-hidden
			className="pointer-events-none absolute inset-x-0 top-1/2 h-[44px] -translate-y-1/2 rounded-xl bg-[#282828]"
		/>
	);
}

function CountdownPicker({
	timer,
	defaultDuration,
	total,
	t,
}: {
	timer: TimerEntry;
	defaultDuration: number;
	total: number;
	t: Translate;
}) {
	const weights = [3600, 60, 1];
	return (
		<div className="grid min-w-0 gap-1">
			<div data-timer-wheel-group className="relative grid grid-cols-3">
				<SelectionBand />
				{countdownParts(timer, defaultDuration).map(({ unit, max, value }, index) => (
					<TimerWheel
						key={unit}
						label={t(timeFieldKeys[unit])}
						max={max}
						value={value}
						onChange={(next) => setDuration(timer.id, total + (next - value) * weights[index])}
					/>
				))}
			</div>
			<div data-timer-presets className="grid min-w-0 grid-cols-5 gap-1">
				{[1, 5, 10, 15, 30].map((minutes) => (
					<button
						key={minutes}
						type="button"
						aria-pressed={total === minutes * 60}
						aria-label={t("pluginQuality.timerUi.minutes", { n: minutes })}
						className={[
							"min-w-0 rounded-full bg-[#1C1C1E] px-1 py-1.5 text-[11px] font-medium leading-none text-[#999999] aria-pressed:bg-[#282828] aria-pressed:text-white",
							focusRing,
						].join(" ")}
						onClick={() => setDuration(timer.id, minutes * 60)}
					>
						{minutes}m
					</button>
				))}
			</div>
		</div>
	);
}

function TimerSetup({
	timer,
	defaultDuration,
	reduce,
	t,
	moreActions,
}: {
	timer: TimerEntry;
	defaultDuration: number;
	reduce: boolean;
	t: Translate;
	moreActions: ReactNode;
}) {
	const locale = useLocale();
	const segment = useId();

	const [fallback] = useState(() => localClock(Date.now() + 10 * 60_000));
	const clock =
		timer.clockTime && timerClockTarget(timer.clockTime, Date.now()) !== undefined ? timer.clockTime : fallback;
	const [h, m, sec] = countdownParts(timer, defaultDuration);
	const total = h.value * 3600 + m.value * 60 + sec.value;
	const stopwatch = timer.mode === "stopwatch";
	const alarm = timer.mode === "clock";
	return (
		<div data-timer-setup className="grid h-full min-h-0 w-full min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-1">
			<div data-timer-mode-row className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
				<fieldset className="grid h-8 min-w-0 grid-cols-3 gap-0.5">
					<legend className="sr-only">{t("pluginQuality.timerUi.mode")}</legend>
					{(["countdown", "stopwatch", "clock"] as const).map((mode) => {
						const Icon = modes[mode],
							selected = timer.mode === mode;
						const label = modeLabel(mode, t, locale);
						return (
							<button
								key={mode}
								type="button"
								aria-label={label}
								title={label}
								aria-pressed={selected}
								onClick={() => changeMode(timer, mode, defaultDuration)}
								className={`relative isolate flex min-w-0 cursor-pointer items-center justify-center gap-1 rounded-full text-[clamp(10px,3cqw,12px)] font-medium leading-none ${selected ? "text-[#FFAC46]" : "text-[#999999] hover:text-white"} ${focusRing}`}
							>
								{selected && (
									<motion.span
										layoutId={reduce ? undefined : segment}
										transition={{ duration: reduce ? 0 : 0.18, ease: "easeOut" }}
										className="absolute inset-0 -z-1 rounded-full bg-[#392A16]"
									/>
								)}
								<Icon aria-hidden size={14} className="shrink-0" />
								<span className="whitespace-nowrap @max-[310px]:sr-only">{label}</span>
							</button>
						);
					})}
				</fieldset>
				{moreActions}
			</div>
			<motion.section
				key={timer.mode}
				data-timer-setup-card
				initial={reduce ? false : { opacity: 0, y: 2 }}
				animate={{ opacity: 1, y: 0 }}
				transition={{ duration: reduce ? 0 : 0.14 }}
				className={`grid w-full min-w-0 items-center gap-1 ${stopwatch ? "grid-cols-[1fr_auto_1fr]" : "grid-cols-[minmax(0,4fr)_minmax(48px,1fr)]"}`}
			>
				{stopwatch ? (
					<div
						data-timer-stopwatch
						className="col-start-2 whitespace-nowrap text-[min(16cqw,51cqh,80px)] font-semibold leading-none tracking-[-0.045em] text-white tabular-nums"
						style={{ fontFeatureSettings: '"zero" 0, "tnum" 1' }}
					>
						{formatTimerTime(timer.remainingSeconds)}
					</div>
				) : alarm ? (
					<AlarmPicker timer={timer} clock={clock} locale={locale} t={t} />
				) : (
					<CountdownPicker timer={timer} defaultDuration={defaultDuration} total={total} t={t} />
				)}
				<div className={stopwatch ? "justify-self-end" : "justify-self-center"}>
					<TimerButton
						label={t("marketplace.widgets.timer.start")}
						color={setupStartButton}
						disabled={timer.mode === "countdown" && !total}
						onClick={() =>
							startTimer({
								...timer,
								clockTime: alarm ? clock : timer.clockTime,
								...(timer.mode === "countdown" ? { durationSeconds: total, remainingSeconds: total } : {}),
							})
						}
					>
						<PlayIcon size={19} fill="currentColor" aria-hidden />
					</TimerButton>
				</div>
			</motion.section>
		</div>
	);
}
function TimerReadout({
	timer,
	t,
	reduce,
	onDismiss,
}: {
	timer: TimerEntry;
	t: Translate;
	reduce: boolean;
	onDismiss: () => void;
}) {
	const snoozed = timer.snoozeEndAt != null;
	const completed = timer.completed && !snoozed;
	const paused = isTimerPaused(timer);
	const locale = useLocale();
	const runningOrPaused = timer.running || paused;
	const restart = timer.completed;
	const actionLabel = restart
		? t("pluginQuality.timerUi.restart")
		: timer.running
			? t("marketplace.widgets.timer.pause")
			: t("pluginQuality.timerUi.resume");
	const ActionIcon = restart ? RotateCcwIcon : timer.running ? PauseIcon : PlayIcon;
	const status = completed
		? t("pluginQuality.timerUi.completion")
		: snoozed
			? t("pluginQuality.timerUi.snoozeWaiting")
			: paused
				? t("pluginQuality.timerUi.paused")
				: timer.endAt
					? localClock(timer.endAt)
					: modeLabel(timer.mode, t, locale);
	const progress = snoozed || timer.mode === "stopwatch" ? 0 : timerRemainingProgress(timer);
	if (runningOrPaused) {
		const displayTime = formatTimerTime(timer.remainingSeconds);
		return (
			<section
				data-timer-running-readout
				className="grid min-h-0 w-full min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] items-center gap-x-2 gap-y-2 px-2 py-1"
			>
				<div className="col-start-1 row-start-1 flex min-w-0 items-center justify-start">
					<TimerButton
						label={t("pluginQuality.timerUi.cancelTimer")}
						color="bg-[#2C2C2E] text-[#AAAAAA] hover:bg-[#3A3A3C]"
						onClick={onDismiss}
					>
						<XIcon size={19} aria-hidden />
					</TimerButton>
				</div>
				<div className="col-start-2 row-start-1 min-w-0 text-center">
					<div
						data-timer-readout
						className={`whitespace-nowrap ${displayTime.length > 5 ? "text-[clamp(22px,min(10cqw,50cqh),63px)]" : "text-[clamp(22px,min(15cqw,50cqh),78px)]"} font-semibold leading-none tracking-[-0.045em] tabular-nums ${paused ? "text-[#AAAAAA]" : "text-white"}`}
						style={{ fontVariantNumeric: "tabular-nums", fontFeatureSettings: '"zero" 0, "tnum" 1' }}
					>
						{displayTime}
					</div>
				</div>
				<div className="col-start-3 row-start-1 flex min-w-0 items-center justify-end">
					<TimerButton
						label={actionLabel}
						color={paused ? runningResumeButton : runningPauseButton}
						onClick={() => (timer.running ? pauseTimer(timer) : startTimer(timer))}
					>
						<AnimatePresence initial={false} mode="wait">
							<motion.span
								key={timer.running ? "pause" : "resume"}
								className="grid place-items-center"
								initial={reduce ? false : { scale: 0.9, opacity: 0 }}
								animate={{ scale: 1, opacity: 1 }}
								exit={reduce ? undefined : { scale: 0.9, opacity: 0 }}
								transition={{ duration: reduce ? 0 : 0.1, ease: "easeOut" }}
							>
								{timer.running ? (
									<PauseIcon size={19} fill="currentColor" aria-hidden />
								) : (
									<PlayIcon size={19} fill="currentColor" aria-hidden />
								)}
							</motion.span>
						</AnimatePresence>
					</TimerButton>
				</div>
				{timer.mode === "countdown" && (
					<div
						data-timer-progress
						aria-hidden
						className="col-span-3 row-start-2 h-[3px] min-w-0 overflow-hidden rounded-full bg-[#292929]"
					>
						<div
							className="h-full origin-left rounded-full bg-[#EFA94D] motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-linear"
							style={{ transform: `scaleX(${progress / 100})` }}
						/>
					</div>
				)}
			</section>
		);
	}
	return (
		<div className="flex min-w-0 items-center justify-between gap-4">
			<div className="flex shrink-0 items-center gap-2.5">
				<TimerButton
					label={actionLabel}
					color={orangeButton}
					onClick={() => {
						if (restart) restartTimer(timer);
						else if (timer.running) pauseTimer(timer);
						else startTimer(timer);
					}}
				>
					<AnimatePresence initial={false} mode="wait">
						<motion.span
							key={ActionIcon === RotateCcwIcon ? "restart" : timer.running ? "pause" : "play"}
							className="grid place-items-center"
							initial={reduce ? false : { scale: 0.84, opacity: 0 }}
							animate={{ scale: 1, opacity: 1 }}
							exit={reduce ? undefined : { scale: 0.84, opacity: 0 }}
							transition={{ duration: reduce ? 0 : 0.09 }}
						>
							<ActionIcon size={19} fill={restart ? "none" : "currentColor"} aria-hidden />
						</motion.span>
					</AnimatePresence>
				</TimerButton>
				<TimerButton
					label={t(timer.completed ? "pluginQuality.timerUi.closeTimer" : "pluginQuality.timerUi.cancelTimer")}
					color={neutralButton}
					onClick={onDismiss}
				>
					<XIcon size={20} aria-hidden />
				</TimerButton>
			</div>
			<div
				className={`flex min-w-0 flex-col items-end gap-1 text-right ${paused ? "text-[#F5F5F7]/50" : "text-[#FF9F0A]"}`}
			>
				<div className="flex items-center gap-1 text-[13px] font-medium leading-none tabular-nums opacity-80">
					{((timer.running && timer.endAt) || snoozed) && <BellIcon size={12} aria-hidden />}
					<span>{status}</span>
				</div>
				<div
					data-timer-readout
					className={
						"whitespace-nowrap text-[46px] font-light leading-none tracking-[-0.02em] tabular-nums @max-[290px]:text-[36px] " +
						(completed ? completionPulse : "")
					}
				>
					{formatTimerTime(
						snoozed
							? (timer.snoozeRemainingSeconds ?? Math.ceil(((timer.snoozeEndAt ?? Date.now()) - Date.now()) / 1000))
							: timer.remainingSeconds,
					)}
				</div>
				{timer.mode !== "stopwatch" && (
					<div aria-hidden className="h-0.5 w-full overflow-hidden rounded-full bg-white/10">
						<div
							className="h-full origin-left rounded-full bg-current motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-linear"
							style={{ transform: `scaleX(${progress / 100})` }}
						/>
					</div>
				)}
			</div>
		</div>
	);
}

function TimerActions({
	timer,
	timers,
	idle,
	settings,
	t,
}: {
	timer: TimerEntry;
	timers: TimerEntry[];
	idle: boolean;
	settings: Record<string, unknown>;
	t: Translate;
}) {
	const { keepOpen } = pluginSdk.Island.useIsland();
	const [open, setOpen] = useState(false);
	const wrapper = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const menu = useId();
	const defaultDuration = defaultTimerSeconds(settings);
	const snoozeOptions = [
		...new Set([readMinutes(settings.defaultSnoozeMinutes, 5), readMinutes(settings.customSnoozeMinutes, 15)]),
	];
	useEffect(() => {
		if (!open) return;
		keepOpen(true, "timer-menu");
		const onPointer = (event: PointerEvent) => {
			if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false);
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.stopPropagation();
			setOpen(false);
			trigger.current?.focus();
		};
		document.addEventListener("pointerdown", onPointer, true);
		document.addEventListener("keydown", onKey, true);
		return () => {
			keepOpen(false, "timer-menu");
			document.removeEventListener("pointerdown", onPointer, true);
			document.removeEventListener("keydown", onKey, true);
		};
	}, [keepOpen, open]);
	function choose(action: () => void) {
		setOpen(false);
		action();
	}
	return (
		<div ref={wrapper} className="relative z-10 shrink-0">
			<button
				ref={trigger}
				type="button"
				aria-expanded={open}
				aria-controls={open ? menu : undefined}
				aria-label={t("pluginQuality.timerUi.moreActions")}
				title={t("pluginQuality.timerUi.moreActions")}
				className={
					"grid size-6 cursor-pointer place-items-center rounded-full text-[#F5F5F7]/56 hover:bg-white/14 hover:text-[#F5F5F7] " +
					focusRing
				}
				onClick={() => setOpen((value) => !value)}
			>
				<EllipsisIcon size={17} aria-hidden />
			</button>
			{open && (
				<div
					id={menu}
					className={
						"absolute z-20 grid max-h-[min(108px,calc(100cqh-36px))] min-w-43 max-w-[min(80vw,300px)] gap-2 overflow-y-auto rounded-xl bg-[#1C1C1E] p-2 shadow-xl ring-1 ring-white/10 " +
						"top-full right-0"
					}
					data-scroll
				>
					{idle && (
						<input
							type="text"
							value={timer.name}
							aria-label={t("pluginQuality.timerUi.timerName")}
							placeholder={t("pluginQuality.timerUi.timerName")}
							onPointerDown={() => {
								void pluginSdk.Bridge.command("focus_island");
							}}
							onChange={(event) => patchTimer(timer.id, { name: event.target.value })}
							className={`min-w-0 rounded-md bg-[#2C2C2E] px-2 py-1 text-xs ${focusRing}`}
						/>
					)}
					{timer.completed && settings.snoozeEnabled !== false && (
						<div className="flex flex-wrap gap-1">
							{snoozeOptions.map((minutes) => (
								<button
									key={minutes}
									type="button"
									className={quietButton}
									onClick={() => choose(() => snoozeTimer(timer, minutes))}
								>
									{t("pluginQuality.timerUi.snooze")} · {t("pluginQuality.timerUi.minutes", { n: minutes })}
								</button>
							))}
						</div>
					)}
					<div className="flex flex-wrap gap-1">
						<button type="button" className={quietButton} onClick={() => choose(() => addTimer(defaultDuration))}>
							{t("marketplace.widgets.timer.add")}
						</button>

						{!idle &&
							!timer.completed &&
							[-60, 60].map((delta) => (
								<button
									key={delta}
									type="button"
									className={quietButton}
									aria-label={t(delta < 0 ? "pluginQuality.timerUi.subtractMinute" : "pluginQuality.timerUi.addMinute")}
									onClick={() => adjustTimer(timer, delta)}
								>
									{delta < 0 ? "−1m" : "+1m"}
								</button>
							))}
						{idle && timers.length > 1 && (
							<button type="button" className={quietButton} onClick={() => choose(() => removeTimer(timer))}>
								{t("marketplace.widgets.timer.remove")}
							</button>
						)}
					</div>
					{timers.length > 1 && (
						<div className="flex flex-wrap gap-1">
							{timers.map((item, idx) => (
								<button
									key={item.id}
									type="button"
									aria-pressed={item.id === timer.id}
									className={`${quietButton} max-w-full truncate tabular-nums aria-pressed:text-[#FF9F0A]`}
									onClick={() => choose(() => selectTimer(item.id))}
								>
									{item.name || t("pluginQuality.timerNumber", { n: idx + 1 })}
									{(item.running || isTimerPaused(item)) && ` · ${formatTimerTime(item.remainingSeconds)}`}
								</button>
							))}
						</div>
					)}
				</div>
			)}
		</div>
	);
}

export function TimerWidget({ settings = {} }: { settings?: Record<string, unknown> }) {
	const locale = useLocale();
	const t = useT();
	const snapshot = useTimerState();
	const reduce = useSyncExternalStore(subscribeMotionPreference, reduceMotion);
	const timer =
		snapshot.timers.find((item) => item.id === snapshot.reminderQueue[0]) ??
		snapshot.timers.find((item) => item.id === snapshot.selectedId) ??
		snapshot.timers[0];
	if (!timer) return null;
	const idle = !timer.running && !timer.completed && !isTimerPaused(timer);
	return (
		<div
			className="@container relative grid h-full min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] text-[#F5F5F7]"
			data-no-drag
			data-timer-panel={idle ? "idle" : "active"}
			onClick={(event) => event.stopPropagation()}
		>
			<AnimatePresence initial={false}>
				<motion.div
					key={idle ? "setup" : "readout"}
					className="col-start-1 row-start-1 flex min-h-0 flex-col px-4"
					initial={reduce ? false : { opacity: 0, y: 3 }}
					animate={{ opacity: 1, y: 0 }}
					exit={reduce ? undefined : { opacity: 0, y: -3, pointerEvents: "none" }}
					transition={{ duration: reduce ? 0 : 0.15, ease: "easeOut" }}
				>
					{idle ? (
						<TimerSetup
							key={timer.id}
							timer={timer}
							t={t}
							reduce={reduce}
							defaultDuration={defaultTimerSeconds(settings)}
							moreActions={
								<TimerActions
									key={`${timer.id}:setup`}
									timer={timer}
									timers={snapshot.timers}
									idle={idle}
									settings={settings}
									t={t}
								/>
							}
						/>
					) : (
						<>
							<div data-timer-active-mode className="grid grid-cols-[1fr_auto_1fr] items-center">
								<span className="col-start-2 text-[13px] font-semibold text-white/80">
									{modeLabel(timer.mode, t, locale)}
									{timer.mode === "clock" &&
										timer.clockTime &&
										" · " +
											new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(
												timerClockTarget(timer.clockTime, Date.now()),
											)}
								</span>
								<div className="justify-self-end">
									<TimerActions
										key={timer.id}
										timer={timer}
										timers={snapshot.timers}
										idle={false}
										settings={settings}
										t={t}
									/>
								</div>
							</div>
							<TimerReadout
								timer={timer}
								t={t}
								reduce={reduce}
								onDismiss={() => {
									if (timer.id !== snapshot.selectedId) state = { ...state, selectedId: timer.id };
									resetTimer(timer);
								}}
							/>
						</>
					)}
				</motion.div>
			</AnimatePresence>
		</div>
	);
}
