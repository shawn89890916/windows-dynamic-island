import { expect, test } from "bun:test";
import { petPlacement, petPortraitSize } from "./petPlacement";

const dimensions = {
	mainWidth: 180,
	mainHeight: 42,
	viewportWidth: 800,
	left: 27,
	right: 75,
	scale: 1,
	attached: false,
};

test("normal resting island uses the right, after other status pills", () => {
	expect(petPlacement(dimensions)).toEqual({ side: "right", gap: 8, width: 45, height: 38, offset: 83 });
});
test("attached island falls back to the left only when the right is full", () => {
	const position = petPlacement({ ...dimensions, attached: true, viewportWidth: 500, right: 220 });
	expect(position?.side).toBe("left");
	expect(position?.offset).toBe(35);
});
test("small and full-width windows do not overlap media, alerts or the main island", () => {
	expect(petPlacement({ ...dimensions, viewportWidth: 308 })).toBeNull();
	const small = petPlacement({ ...dimensions, mainHeight: 22, scale: 0.7 });
	expect(small?.height).toBe(22);
	expect(small?.width).toBe(26);
});

test("ears stay within the top screen edge with a grounded pose", () => {
	expect(petPortraitSize(38, 45, 0)).toBe(38);
	expect(petPortraitSize(38, 45, 2)).toBe(40);
	expect(petPortraitSize(38, 45, 20)).toBe(44);
	expect(petPortraitSize(28, 18, 20)).toBe(20);
});
