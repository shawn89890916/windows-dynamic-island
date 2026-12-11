export type TimerMode = "countdown" | "stopwatch" | "clock";

export interface TimerEntry {
	id: string;
	name: string;
	mode: TimerMode;
	durationSeconds: number;
	remainingSeconds: number;
	startedAt: number | null;
	endAt: number | null;
	running: boolean;
	completed: boolean;
	hasStarted: boolean;
	lastCompletedAt: number | null;
	pausedAt?: number | null;
	clockTime?: string;
	countdownSeconds?: number;
	durationDraft?: Partial<Record<"hours" | "minutes" | "seconds", string>>;
	snoozeEndAt?: number | null;
	snoozeRemainingSeconds?: number;
	reminderSequence?: number;
}

export interface TimerState {
	timers: TimerEntry[];
	selectedId: string;
	reminderQueue: string[];
}

export function formatTimerTime(seconds: number) {
	const safe = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(safe / 3600);
	const minutes = Math.floor((safe % 3600) / 60);
	const remainder = safe % 60;
	return hours > 0
		? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
		: `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

export function normalizeReminderQueue(queue: unknown, timers: TimerEntry[]) {
	if (!Array.isArray(queue)) return [];
	const eligible = new Set(timers.filter((timer) => timer.completed).map((timer) => timer.id));
	return [...new Set(queue.filter((id): id is string => typeof id === "string" && eligible.has(id)))];
}

export function enqueueReminder(queue: string[], id: string) {
	return queue.includes(id) ? queue : [...queue, id];
}

export function removeReminder(queue: string[], id: string) {
	return queue.filter((item) => item !== id);
}

export function snoozeDeadline(now: number, minutes: number) {
	const safeMinutes = Number.isFinite(minutes) ? Math.max(1, Math.min(120, Math.floor(minutes))) : 5;
	return now + safeMinutes * 60_000;
}

export function advanceTimerState(state: TimerState, now: number, enqueueAlerts = true) {
	let changed = false;
	let persist = false;
	const alerts: TimerEntry[] = [];
	const timers = state.timers.map((timer) => {
		let next = timer;
		if (timer.completed && timer.snoozeEndAt != null && timer.snoozeEndAt <= now) {
			next = {
				...timer,
				snoozeEndAt: null,
				snoozeRemainingSeconds: undefined,
				reminderSequence: (timer.reminderSequence ?? 1) + 1,
			};
			alerts.push(next);
			changed = true;
			persist = true;
		} else if (timer.snoozeEndAt != null) {
			const snoozeRemainingSeconds = Math.ceil((timer.snoozeEndAt - now) / 1000);
			if (timer.snoozeRemainingSeconds !== snoozeRemainingSeconds) {
				next = { ...timer, snoozeRemainingSeconds };
				changed = true;
			}
		}
		if (!next.running) return next;

		const remainingSeconds =
			next.mode === "stopwatch"
				? Math.floor((now - (next.startedAt ?? now)) / 1000)
				: Math.max(0, Math.ceil(((next.endAt ?? 0) - now) / 1000));
		if (next.mode !== "stopwatch" && remainingSeconds === 0) {
			const completed = {
				...next,
				running: false,
				endAt: null,
				remainingSeconds: 0,
				completed: true,
				hasStarted: true,
				lastCompletedAt: next.endAt ?? now,
				snoozeEndAt: null,
				reminderSequence: (next.reminderSequence ?? 0) + 1,
			};
			alerts.push(completed);
			changed = true;
			persist = true;
			return completed;
		}
		if (remainingSeconds !== next.remainingSeconds) {
			changed = true;
			return { ...next, remainingSeconds };
		}
		return next;
	});

	if (!changed) return { state, alerts, changed, persist };
	let reminderQueue = normalizeReminderQueue(state.reminderQueue, timers);
	if (enqueueAlerts) for (const alert of alerts) reminderQueue = enqueueReminder(reminderQueue, alert.id);
	return { state: { ...state, timers, reminderQueue }, alerts, changed, persist };
}

export const PAUSED_COMPACT_GRACE_MS = 20_000;

export function isTimerPaused(timer: TimerEntry) {
	return timer.hasStarted && !timer.running && !timer.completed;
}

export function pausedCompactDeadline(timer: TimerEntry) {
	return isTimerPaused(timer) && timer.pausedAt != null ? timer.pausedAt + PAUSED_COMPACT_GRACE_MS : 0;
}

export function timerRemainingProgress(timer: TimerEntry) {
	return Math.max(0, Math.min(100, (timer.remainingSeconds / Math.max(1, timer.durationSeconds)) * 100));
}
