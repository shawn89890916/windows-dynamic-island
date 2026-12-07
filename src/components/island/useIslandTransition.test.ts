import { expect, test } from "bun:test";
import type { FittedGeo } from "./geometry";
import { computeRetractGeo } from "./useIslandTransition";

test("computeRetractGeo contracts dynamic idle notch inward", () => {
	const idleNotch: FittedGeo = { width: 150, height: 8, radius: 10, radiusY: 8, ear: 6, earHeight: 6 };
	const retracted = computeRetractGeo(idleNotch, true, false);

	expect(retracted.width).toBeLessThan(idleNotch.width);
	expect(retracted.width).toBeGreaterThanOrEqual(108);
	expect(retracted.height).toBeLessThan(idleNotch.height);
	expect(retracted.height).toBeGreaterThanOrEqual(6);
	expect(retracted.ear).toBe(5);
	expect(retracted.earHeight).toBeLessThanOrEqual(retracted.height);
});

test("computeRetractGeo contracts windows idle pill with zero ears", () => {
	const windowsIdle: FittedGeo = { width: 140, height: 34, radius: 17, radiusY: 17, ear: 0, earHeight: 0 };
	const retracted = computeRetractGeo(windowsIdle, false, true);

	expect(retracted.width).toBe(112);
	expect(retracted.height).toBe(30);
	expect(retracted.radius).toBe(15);
	expect(retracted.radiusY).toBe(15);
	expect(retracted.ear).toBe(0);
	expect(retracted.earHeight).toBe(0);
});

test("computeRetractGeo contracts compact pills and preserves ear bounds", () => {
	const compact265: FittedGeo = { width: 265, height: 38, radius: 19, radiusY: 19, ear: 10, earHeight: 10 };
	const compact340: FittedGeo = { width: 340, height: 38, radius: 19, radiusY: 19, ear: 0, earHeight: 0 };

	const r265 = computeRetractGeo(compact265, true, false);
	expect(r265.width).toBe(212);
	expect(r265.height).toBe(34);
	expect(r265.radius).toBe(17);
	expect(r265.ear).toBe(8);

	const r340 = computeRetractGeo(compact340, false, true);
	expect(r340.width).toBe(272);
	expect(r340.height).toBe(34);
	expect(r340.radius).toBe(17);
	expect(r340.ear).toBe(0);
});
