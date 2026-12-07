import { describe, expect, it } from "bun:test";
import { isInteractiveVolumeActivity } from "./activityHelpers";
import type { Activity } from "./types";

const baseActivity: Pick<Activity, "source" | "style" | "progress"> = {
	source: "volume",
	style: "level",
	progress: 42,
};

describe("isInteractiveVolumeActivity", () => {
	it("returns true for system volume level activities with progress", () => {
		expect(isInteractiveVolumeActivity(baseActivity)).toBe(true);
	});

	it("returns false for brightness, missing progress, or non-level styles", () => {
		expect(isInteractiveVolumeActivity({ ...baseActivity, source: "brightness" })).toBe(false);
		expect(isInteractiveVolumeActivity({ ...baseActivity, progress: null })).toBe(false);
		expect(isInteractiveVolumeActivity({ ...baseActivity, style: "standard" })).toBe(false);
	});
});
