import { describe, expect, it } from "bun:test";
import { shouldRenderVisualizer } from "./Visualizer";

describe("music visualizer visibility", () => {
	it("renders only when the page and island are visible", () => {
		expect(shouldRenderVisualizer(true, true, false)).toBe(true);
		expect(shouldRenderVisualizer(false, true, false)).toBe(false);
		expect(shouldRenderVisualizer(true, false, false)).toBe(false);
		expect(shouldRenderVisualizer(true, true, true)).toBe(false);
	});
});
