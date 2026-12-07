import { describe, expect, it } from "bun:test";
import { type FittedGeo, fitMeasuredHeight } from "./geometry";

const notchGeo: FittedGeo = {
	width: 560,
	height: 220,
	radius: 32,
	radiusY: 32,
	ear: 14,
	earHeight: 14,
};

const floatingGeo: FittedGeo = {
	width: 560,
	height: 220,
	radius: 34,
	radiusY: 34,
	ear: 0,
	earHeight: 0,
};

describe("fitMeasuredHeight", () => {
	it("shrinks height to the measured content height while keeping notch ear geometry", () => {
		const fitted = fitMeasuredHeight(notchGeo, 148, true);
		expect(fitted.height).toBe(148);
		expect(fitted.ear).toBe(14);
		expect(fitted.earHeight).toBe(14);
		expect(fitted.radius).toBe(32);
	});

	it("never expands past geo.height", () => {
		expect(fitMeasuredHeight(notchGeo, 310, true)).toBe(notchGeo);
	});

	it("clamps floating pills down to minHeight and shrinks radiusY proportionally if needed", () => {
		const fitted = fitMeasuredHeight(floatingGeo, 50, false, 60);
		expect(fitted.height).toBe(60);
		expect(fitted.earHeight).toBe(0);
		expect(fitted.radiusY).toBe(34);

		const tight = fitMeasuredHeight(floatingGeo, 20, false, 24);
		expect(tight.height).toBe(24);
		expect(tight.radiusY).toBe(24);
		expect(tight.radius).toBe(24);
	});

	it("ignores non-positive or non-finite measurements", () => {
		expect(fitMeasuredHeight(notchGeo, 0, true)).toBe(notchGeo);
		expect(fitMeasuredHeight(notchGeo, Number.NaN, true)).toBe(notchGeo);
	});
});
