import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(join(import.meta.dir, "TimerWidget.tsx"), "utf8");

describe("TimerWidget UI invariants", () => {
	it("omits hardcoded opaque bg-black and inner rounded-[28px] frames", () => {
		expect(source).not.toContain("bg-black");
		expect(source).not.toContain("rounded-[28px]");
	});

	it("keeps the island focused and open during input/select/menu interactions", () => {
		expect(source).toContain('command("focus_island")');
		expect(source).toContain("keepOpen(true, hold)");
		expect(source).toContain('keepOpen(true, "timer-menu")');
		expect(source).not.toContain('type="number"');
		expect(source).not.toContain('type="time"');
		expect(source).not.toContain("<details");
	});

	it("uses a centered, responsive run/pause layout with accessible side controls", () => {
		expect(source).toContain("data-timer-running-readout");
		expect(source).toContain("runningOrPaused");
		expect(source).toContain("grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)]");
		expect(source).toContain('data-timer-panel={idle ? "idle" : "active"}');
		expect(source).toContain("isTimerPaused(timer)");
		expect(source).toContain("text-[#FF9F0A]");
		expect(source).toContain("text-[#30D158]");
	});
});
