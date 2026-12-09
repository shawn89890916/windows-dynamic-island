import { describe, expect, it } from "bun:test";
import { fitHydrationReadout } from "./HydrationReadout";

describe("hydration readout sizing", () => {
	it("keeps the original size when the available panel can fit it", () => {
		expect(fitHydrationReadout(240, 400, 100)).toEqual({ width: 240, height: 86 });
	});

	it("scales down proportionally to the remaining height below the module bar", () => {
		const fitted = fitHydrationReadout(240, 400, 54);
		expect(fitted.height).toBe(54);
		expect(fitted.width).toBeCloseTo(150.7, 1);
	});

	it("fits a narrow panel without changing the SVG aspect ratio", () => {
		const fitted = fitHydrationReadout(240, 120, 200);
		expect(fitted).toEqual({ width: 120, height: 43 });
	});

	it("uses the natural size until the host has a measurable box", () => {
		expect(fitHydrationReadout(240, 0, 0)).toEqual({ width: 240, height: 86 });
	});
});
