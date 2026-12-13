import { expect, test } from "bun:test";
import { canDismissTouchOpenedPanel, pointerOpenSource } from "./islandTouchDismiss";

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
