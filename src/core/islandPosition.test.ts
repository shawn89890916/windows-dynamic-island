import { expect, test } from "bun:test";
import { anchoredOffset, horizontalBounds } from "./islandPosition";

test("floating position keeps the entire cluster on the active screen through expansion", () => {
	for (const dpi of [1, 1.25, 1.5, 2]) {
		const viewport = 1920 / dpi;
		for (const [left, right] of [
			[0, 0],
			[0, 44],
			[58, 128],
			[222, 42],
		]) {
			for (const width of [44, 128, 244.5, 512, viewport - left - right - 24]) {
				const shift = (left - right) / 2;
				const { min, max } = horizontalBounds(viewport, width, left, right, shift);
				for (const anchor of [-1, -0.8, 0, 0.3, 1]) {
					const x = viewport / 2 + shift + anchoredOffset(anchor, min, max) - width / 2;
					expect(x - left).toBeGreaterThanOrEqual(11.999);
					expect(x + width + right).toBeLessThanOrEqual(viewport - 11.999);
					if (anchor === -1) expect(x - left).toBeCloseTo(12);
					if (anchor === 1) expect(x + width + right).toBeCloseTo(viewport - 12);
					if (anchor === 0) expect(x + (width + right - left) / 2).toBeCloseTo(viewport / 2);
				}
			}
		}
	}
});
