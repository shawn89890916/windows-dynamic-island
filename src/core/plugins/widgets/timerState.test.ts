import { describe, expect, it } from "bun:test";
import {
	advanceTimerState,
	enqueueReminder,
	formatTimerTime,
	isTimerPaused,
	normalizeReminderQueue,
	pausedCompactDeadline,
	removeReminder,
	snoozeDeadline,
	type TimerState,
	timerRemainingProgress,
} from "./timerState";

const timer = (change: Record<string, unknown> = {}) => ({
	id: "timer-1",
	name: "Focus",
	mode: "countdown" as const,
	durationSeconds: 60,
	remainingSeconds: 60,
	startedAt: null,
	endAt: null,
	running: false,
	completed: false,
	hasStarted: false,
	lastCompletedAt: null,
	...change,
});

describe("timer deadline and reminder state", () => {
	it("completes from the deadline after delayed ticks and enqueues once", () => {
		const active = timer({ running: true, hasStarted: true, endAt: 61_000 });
		const result = advanceTimerState({ timers: [active], selectedId: active.id, reminderQueue: [] }, 66_400);
		expect(result.state.timers[0]).toMatchObject({ completed: true, remainingSeconds: 0, lastCompletedAt: 61_000 });
		expect(result.state.reminderQueue).toEqual([active.id]);
		expect(result.alerts).toHaveLength(1);
		expect(result.persist).toBe(true);
		const repeated = advanceTimerState(result.state, 67_000);
		expect(repeated.alerts).toHaveLength(0);
		expect(repeated.state.reminderQueue).toEqual([active.id]);
	});

	it("requeues a snoozed completion with a new reminder sequence", () => {
		const snoozed = timer({
			completed: true,
			hasStarted: true,
			remainingSeconds: 0,
			snoozeEndAt: 90_000,
			reminderSequence: 1,
		});
		const result = advanceTimerState({ timers: [snoozed], selectedId: snoozed.id, reminderQueue: [] }, 90_100);
		expect(result.state.timers[0]).toMatchObject({ completed: true, snoozeEndAt: null, reminderSequence: 2 });
		expect(result.state.reminderQueue).toEqual([snoozed.id]);
		expect(result.alerts[0]?.reminderSequence).toBe(2);
	});

	it("refreshes a Snooze countdown without writing it back each second", () => {
		const snoozed = timer({ completed: true, remainingSeconds: 0, snoozeEndAt: 90_000 });
		const result = advanceTimerState({ timers: [snoozed], selectedId: snoozed.id, reminderQueue: [] }, 24_500);
		expect(result.changed).toBe(true);
		expect(result.persist).toBe(false);
		expect(result.state.timers[0]).toMatchObject({ snoozeRemainingSeconds: 66, remainingSeconds: 0 });
		expect(result.alerts).toEqual([]);
	});

	it("queues concurrent timer completions in a stable order without duplicates", () => {
		const first = timer({ id: "first", running: true, endAt: 20_000, remainingSeconds: 1 });
		const second = timer({ id: "second", running: true, endAt: 20_000, remainingSeconds: 1 });
		const result = advanceTimerState({ timers: [first, second], selectedId: first.id, reminderQueue: [] }, 21_500);
		expect(result.state.reminderQueue).toEqual(["first", "second"]);
		expect(result.alerts.map(({ id }) => id)).toEqual(["first", "second"]);
	});

	it("still reports completion when in-island completion alerts are disabled", () => {
		const ending = timer({ id: "quiet", running: true, endAt: 20_000, remainingSeconds: 1 });
		const result = advanceTimerState({ timers: [ending], selectedId: ending.id, reminderQueue: [] }, 21_500, false);
		expect(result.state.timers[0]).toMatchObject({ completed: true, remainingSeconds: 0 });
		expect(result.state.reminderQueue).toEqual([]);
		expect(result.alerts.map(({ id }) => id)).toEqual(["quiet"]);
	});

	it("keeps a stopwatch running without creating a completion alert", () => {
		const stopwatch = timer({ mode: "stopwatch", running: true, startedAt: 10_000, remainingSeconds: 2 });
		const result = advanceTimerState({ timers: [stopwatch], selectedId: stopwatch.id, reminderQueue: [] }, 12_500);
		expect(result.state.timers[0]).toMatchObject({ running: true, remainingSeconds: 2, completed: false });
		expect(result.alerts).toEqual([]);
		expect(result.state.reminderQueue).toEqual([]);
	});

	it("clamps snooze delay and keeps the queue unique", () => {
		expect(snoozeDeadline(1_000, 0)).toBe(61_000);
		expect(snoozeDeadline(1_000, 500)).toBe(7_201_000);
		expect(enqueueReminder(enqueueReminder(["timer-1"], "timer-1"), "timer-2")).toEqual(["timer-1", "timer-2"]);
		const timers = [timer({ completed: true }), timer({ id: "timer-2", completed: true })];
		expect(normalizeReminderQueue(["timer-1", "timer-1", "missing"], timers)).toEqual(["timer-1"]);
		expect(removeReminder(["timer-1", "timer-2"], "timer-1")).toEqual(["timer-2"]);
	});
});

describe("timer readout and paused compact activity", () => {
	it("pads minutes and seconds and adds an unpadded hour only when needed", () => {
		expect(formatTimerTime(26)).toBe("00:26");
		expect(formatTimerTime(3599)).toBe("59:59");
		expect(formatTimerTime(3600)).toBe("1:00:00");
		expect(formatTimerTime(360000)).toBe("100:00:00");
		expect(formatTimerTime(-1)).toBe("00:00");
	});

	it("keeps a persisted pause deadline and leaves older paused timers available in the panel", () => {
		const paused = timer({ hasStarted: true, remainingSeconds: 15, pausedAt: 10_000 });
		expect(pausedCompactDeadline(paused)).toBe(30_000);
		expect(pausedCompactDeadline({ ...paused, running: true })).toBe(0);
		const legacyPause = { ...paused, pausedAt: undefined };
		expect(isTimerPaused(legacyPause)).toBe(true);
		expect(pausedCompactDeadline(legacyPause)).toBe(0);
	});

	it("reports the remaining share and clamps progress when adjusting a timer", () => {
		expect(timerRemainingProgress(timer({ remainingSeconds: 15 }))).toBe(25);
		expect(timerRemainingProgress(timer({ remainingSeconds: 75 }))).toBe(100);
		expect(timerRemainingProgress(timer({ remainingSeconds: 0 }))).toBe(0);
	});
});

it("a reloaded stopwatch includes elapsed wall time, while paused time stays fixed", () => {
	const startedAt = 1000;
	const source: TimerState = {
		timers: [
			{
				id: "running",
				name: "",
				mode: "stopwatch",
				durationSeconds: 0,
				remainingSeconds: 2,
				startedAt,
				endAt: null,
				running: true,
				completed: false,
				hasStarted: true,
				lastCompletedAt: null,
			},
			{
				id: "paused",
				name: "",
				mode: "stopwatch",
				durationSeconds: 0,
				remainingSeconds: 3,
				startedAt: null,
				endAt: null,
				running: false,
				completed: false,
				hasStarted: true,
				lastCompletedAt: null,
				pausedAt: 4000,
			},
		],
		selectedId: "running",
		reminderQueue: [],
	};
	const restored: TimerState = JSON.parse(JSON.stringify(source));
	const advanced = advanceTimerState(restored, 21000);
	expect(advanced.state.timers.map((timer) => timer.remainingSeconds)).toEqual([20, 3]);
	expect(advanced.alerts).toEqual([]);
});
