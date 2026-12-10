import { describe, expect, test } from "bun:test";
import {
	activityPopupKind,
	batteryWarningColor,
	pickActivitySlots,
	resolveActivityTag,
	shouldRenderBatteryRing,
} from "./activityHelpers";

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

test("Windows notifications peek once without displacing an ongoing compact activity", () => {
	const notification = { id: "toast", source: "notification", expiresAt: 6000, expand: true };
	const ongoing = { id: "download", source: "api", expiresAt: null, expand: false };
	const brightness = { id: "brightness", source: "brightness", expiresAt: 2000, expand: false };
	expect(pickActivitySlots([notification]).top).toBeUndefined();
	expect(pickActivitySlots([notification, ongoing])).toEqual({ alert: notification, ongoing: [ongoing], top: ongoing });
	expect(pickActivitySlots([brightness, notification, ongoing]).alert).toBe(notification);
	expect(pickActivitySlots([brightness, ongoing]).top).toBe(brightness);
});

test("uses native transient identity instead of inferring a real system event from a supplied glyph", () => {
	const connected = {
		id: "system.bluetooth.connected:dev",
		source: "bluetooth",
		icon: "headphones",
		expiresAt: 7000,
		expand: true,
		progress: null,
	};
	expect(activityPopupKind(connected)).toBe("headphones-on");
	expect(activityPopupKind({ ...connected, progress: 0.86 })).toBe("headphones-on");
	expect(activityPopupKind({ ...connected, id: "system.bluetooth.low:dev" })).toBe("headphones-low");
	expect(activityPopupKind({ ...connected, id: "system.bluetooth.disconnected:dev", expand: false })).toBe(
		"headphones-off",
	);
	expect(activityPopupKind({ ...connected, source: "api" })).toBeNull();
	expect(activityPopupKind({ ...connected, expiresAt: null })).toBeNull();
});

test("distinguishes power transitions from a true native low-battery alert", () => {
	const battery = {
		id: "system.battery",
		source: "battery",
		icon: "battery",
		expiresAt: 3500,
		expand: false,
		progress: 0.08,
	};
	expect(activityPopupKind(battery)).toBe("unplugged");
	expect(activityPopupKind({ ...battery, icon: "charging" })).toBe("charging");
	expect(activityPopupKind({ ...battery, expand: true })).toBe("battery-low");
	expect(batteryWarningColor(0.2, "white")).toBe("#FF9F0A");
	expect(batteryWarningColor(0.1, "white")).toBe("#FF453A");
	expect(batteryWarningColor(null, "white")).toBe("white");
});
