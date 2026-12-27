import { expect, test } from "bun:test";
import { measuredHeight } from "../components/island/ExpandedPanelLayout";
import { shouldAutoPeek } from "./usePeek";

test("starting a Pomodoro on its own tab does not start a second close timer", () => {
	const id = "com.island.pomodoro";
	expect(shouldAutoPeek(id, id, true)).toBe(false);
	expect(shouldAutoPeek(id, null, true)).toBe(true);
	expect(shouldAutoPeek(id, null, false)).toBe(false);
	expect(shouldAutoPeek("music", "music", true, 4500)).toBe(false);
	expect(shouldAutoPeek("schedule", "schedule", true, 5000)).toBe(true);
});

test("short reminders shrink from their full presets without scaling the measured body twice", () => {
	expect(measuredHeight(138.8, 380, 100, true)).toBe(139);
	expect(measuredHeight(143, 220, 125, true)).toBe(143);
	expect(measuredHeight(85, 220, 100, true)).toBe(85);
	expect(measuredHeight(85, 220, 100, false)).toBe(116);
	expect(measuredHeight(null, 152, 125, true)).toBe(190);
	expect(measuredHeight(820, 380, 100, true)).toBe(380);
});
