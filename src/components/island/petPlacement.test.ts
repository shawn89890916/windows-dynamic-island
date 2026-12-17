import { expect, test } from "bun:test";
import { petPanelReserve, petPlacement, petPortraitSize } from "./petPlacement";

const dimensions = {
	mainWidth: 180,
	anchor: { height: 42, scale: 1 },
	viewportWidth: 800,
	left: 27,
	right: 75,
	attached: false,
};

test("normal resting island uses the right, after other status pills", () => {
	expect(petPlacement(dimensions)).toEqual({ side: "right", gap: 8, width: 45, height: 38, top: 4, offset: 83 });
});
test("attached island falls back to the left only when the right is full", () => {
	const position = petPlacement({ ...dimensions, attached: true, viewportWidth: 500, right: 220 });
	expect(position?.side).toBe("left");
	expect(position?.offset).toBe(35);
	// Once the alert hides the busy right rail, don't teleport the pet across the panel.
	const expanded = petPlacement({
		...dimensions,
		mainWidth: 500,
		attached: true,
		anchor: { ...dimensions.anchor, side: position?.side },
		right: 0,
	});
	expect(expanded?.side).toBe("left");
});
test("small and full-width windows do not overlap media, alerts or the main island", () => {
	expect(petPlacement({ ...dimensions, viewportWidth: 308 })).toBeNull();
	const small = petPlacement({ ...dimensions, anchor: { height: 22, scale: 0.7 } });
	expect(small).toMatchObject({ height: 22, width: 26, top: 0 });
});

test("opening from idle or compact only moves the pet horizontally, even with custom sizing", () => {
	for (const anchor of [
		{ height: 27, scale: 0.88 },
		{ height: 51, scale: 0.92 },
		{ height: 8, scale: 1 },
	]) {
		const resting = petPlacement({ ...dimensions, anchor });
		if (!resting) throw new Error("Expected a resting dock");
		expect(resting.top + resting.height).toBe(Math.max(27, anchor.height));
		for (const mainWidth of [240, 490, 550, 490, 240, 180]) {
			const panel = petPlacement({ ...dimensions, anchor, mainWidth, right: 0 });
			expect(panel).toEqual({ ...resting, offset: resting.gap });
		}
	}
});

test("a wide panel leaves just enough space for a dock on a narrow desktop", () => {
	const anchor = { height: 27, scale: 1 };
	for (const attached of [false, true]) {
		const reserve = petPanelReserve(anchor, attached);
		expect(reserve).toBe(attached ? 80 : 40);
		for (const viewportWidth of [320, 390, 530, 768]) {
			const ear = attached ? 14 : 0;
			const mainWidth = viewportWidth - 24 - 2 * ear - reserve;
			const request = { mainWidth, viewportWidth, attached, anchor, left: ear, right: ear };
			expect(petPlacement(request)).toMatchObject({ side: "right", height: 27, width: 32, top: 0 });
			expect(petPlacement({ ...request, mainWidth: mainWidth + 1 })).toBeNull();
		}
	}
});

test("tiny empty notch preserves the resting pet's size through open and close", () => {
	const anchor = { height: 8, scale: 0.85 };
	const idle = petPlacement({ ...dimensions, attached: true, anchor, mainWidth: 150, left: 6, right: 6 });
	if (!idle) throw new Error("Expected an idle dock");
	expect(idle).toMatchObject({ width: 32, height: 27, top: 0 });
	const viewportWidth = 300;
	const ear = 14 * 1.3;
	const mainWidth = viewportWidth - 24 - 2 * ear - petPanelReserve(anchor, true);
	const expanded = petPlacement({ anchor, attached: true, viewportWidth, mainWidth, left: ear, right: ear });
	expect(expanded).toEqual({ ...idle, offset: ear + idle.gap });
});

test("ears stay within the top screen edge with a grounded pose", () => {
	expect(petPortraitSize(38, 45, 0)).toBe(38);
	expect(petPortraitSize(38, 45, 2)).toBe(40);
	expect(petPortraitSize(38, 45, 20)).toBe(44);
	expect(petPortraitSize(28, 18, 20)).toBe(20);
});

test("a normally scaled compact island stays bottom aligned below the default 27px", () => {
	const anchor = { height: 23, scale: 0.9 } as const;
	const dock = petPlacement({ mainWidth: 190, anchor, viewportWidth: 800, left: 0, right: 0, attached: false });
	expect(dock?.top).toBe(0);
	expect(dock?.height).toBe(23);
	const expanded = petPlacement({ mainWidth: 425, anchor, viewportWidth: 800, left: 0, right: 0, attached: false });
	expect(expanded?.top).toBe(dock?.top);
	expect(expanded?.height).toBe(dock?.height);
});
