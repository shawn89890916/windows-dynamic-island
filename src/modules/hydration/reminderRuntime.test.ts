import { describe, expect, it } from "bun:test";
import { parseReminderRuntime, restoreReminderRuntime } from "./reminderRuntime";
import { getReminderSchedule } from "./reminderSchedule";

const hour = (day: number, h: number, min: number) => new Date(2026, 11, day, h, min).getTime();
const config = "30:true:true";
const interval = 30 * 60_000;
const restore = (saved: unknown, now: number) => restoreReminderRuntime(saved, config, true, true, interval, now);

describe("hydration restart persistence", () => {
	it("retains a running or snoozed deadline through time spent offline", () => {
		for (const earliest of [hour(1, 12, 30), hour(1, 12, 10)]) {
			const saved = JSON.parse(JSON.stringify({ config, earliest, pausedRemaining: null }));
			expect(restore(saved, hour(1, 12, 5)).earliest).toBe(earliest);
			const restored = restore(saved, hour(1, 12, 38));
			expect(getReminderSchedule(restored.earliest ?? 0, hour(1, 12, 38), "07:30", "19:30")).toEqual({
				deadline: earliest,
				due: true,
				wakeAt: hour(1, 19, 30),
			});
		}
	});

	it("keeps an overdue hydration reminder outside quiet hours until the next allowed window", () => {
		const saved = { config, earliest: hour(1, 19, 20), pausedRemaining: null };
		const now = hour(1, 20, 10);
		const restored = restore(saved, now);
		expect(getReminderSchedule(restored.earliest ?? 0, now, "07:30", "19:30")).toEqual({
			deadline: hour(2, 7, 30),
			due: false,
			wakeAt: hour(2, 7, 30),
		});
	});

	it("keeps paused and idle sessions idle even with auto-start enabled", () => {
		for (const pausedRemaining of [0, 12_000, null]) {
			const saved = { config, earliest: null, pausedRemaining };
			expect(restore(saved, hour(2, 12, 0))).toEqual(saved);
		}
	});

	it("starts fresh only after a genuine configuration change or a bad/missing snapshot", () => {
		const now = hour(2, 12, 0);
		const bad = { config, earliest: Infinity, pausedRemaining: -1 };
		expect(parseReminderRuntime(bad)).toBeUndefined();
		expect(restore(bad, now)).toEqual({ config, earliest: now + interval, pausedRemaining: null });
		expect(
			restoreReminderRuntime(
				{ config, earliest: 50, pausedRemaining: null },
				"15:true:false",
				true,
				false,
				interval,
				now,
			),
		).toEqual({ config: "15:true:false", earliest: null, pausedRemaining: null });
	});
});
