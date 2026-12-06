import { describe, expect, test } from "bun:test";
import { resolveActivityTag, shouldRenderBatteryRing } from "./components/ActivityCard";

describe("activity card rich layout helpers", () => {
	test("enables battery ring for bluetooth, headphones, and battery with progress", () => {
		expect(shouldRenderBatteryRing({ progress: 0.85, source: "bluetooth", icon: "headphones" })).toBe(true);
		expect(shouldRenderBatteryRing({ progress: 0.4, source: "api", icon: "battery" })).toBe(true);
		expect(shouldRenderBatteryRing({ progress: null, source: "bluetooth", icon: "headphones" })).toBe(false);
		expect(shouldRenderBatteryRing({ progress: 0.5, source: "api", icon: "download" })).toBe(false);
	});

	test("resolves explicit tag or falls back to local api port on expanded alert cards", () => {
		expect(resolveActivityTag({ tag: "上海 · 实时天气", source: "api" }, 5199, false)).toBe("上海 · 实时天气");
		expect(resolveActivityTag({ tag: null, source: "api" }, 5199, false)).toBe(":5199");
		expect(resolveActivityTag({ tag: null, source: "api" }, 5199, true)).toBeNull();
		expect(resolveActivityTag({ tag: "  ", source: "bluetooth" }, 5199, false)).toBeNull();
	});
});
