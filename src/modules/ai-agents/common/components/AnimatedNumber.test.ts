import { describe, expect, test } from "bun:test";
import { digitRollStep } from "./AnimatedNumber";

describe("AnimatedNumber digit retargeting", () => {
	test("rolls through zero in the direction of the overall value", () => {
		expect(digitRollStep(9, 0, 1)).toBe(1);
		expect(digitRollStep(0, 9, -1)).toBe(-1);
	});

	test("retargets changed digits without moving unchanged digits", () => {
		expect(digitRollStep(4, 7, 1)).toBe(3);
		expect(digitRollStep(7, 4, -1)).toBe(-3);
		expect(digitRollStep(3, 3, 1)).toBe(0);
	});
});
