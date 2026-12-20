import { expect, test } from "bun:test";
import { canDismissTouchOpenedPanel, compactClickTarget, pointerOpenSource } from "./islandTouchDismiss";

test("a compact agent click explicitly selects its panel without overriding other modes", () => {
	expect(compactClickTarget("compact", "ai-agents", true)).toBe("ai-agents");
	expect(compactClickTarget("compact", "ai-agents", false)).toBe("ai-agents");
	expect(compactClickTarget("idle", "ai-agents", true)).toBeUndefined();
	expect(compactClickTarget("compact", "timer", true)).toBeUndefined();
	expect(compactClickTarget("compact", "music", true)).toBe("music");
});

test("only direct pointer activation arms outside dismissal", () => {
	expect(pointerOpenSource("touch")).toBe("touch");
	expect(pointerOpenSource("pen")).toBe("touch");
	expect(pointerOpenSource("mouse")).toBeUndefined();
	expect(pointerOpenSource("")).toBeUndefined();
	expect(pointerOpenSource(undefined)).toBeUndefined();
});

test("outside taps only dismiss a touch-opened manual expansion", () => {
	expect(canDismissTouchOpenedPanel("expanded", true, false)).toBe(true);
	expect(canDismissTouchOpenedPanel("expanded", false, false)).toBe(false);
	expect(canDismissTouchOpenedPanel("hidden", true, false)).toBe(false);
	expect(canDismissTouchOpenedPanel("idle", true, false)).toBe(false);
	expect(canDismissTouchOpenedPanel("peek", true, false)).toBe(false);
});

test("a reminder is protected even if it interrupts a touch-opened panel", () => {
	expect(canDismissTouchOpenedPanel("expanded", false, true)).toBe(false);
	expect(canDismissTouchOpenedPanel("expanded", true, true)).toBe(false);
	expect(canDismissTouchOpenedPanel("peek", true, true)).toBe(false);
});
