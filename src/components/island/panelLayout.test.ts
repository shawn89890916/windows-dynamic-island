import { describe, expect, it } from "bun:test";
import { fillsIslandPanel } from "./panelLayout";

function panelElement({ fill = false, fullHeight = false } = {}) {
	return {
		hasAttribute: (name: string) => name === "data-panel-fill" && fill,
		classList: { contains: (name: string) => name === "h-full" && fullHeight },
	} as unknown as Element;
}

describe("expanded panel sizing", () => {
	it("keeps panels opted into fill sizing at the available height", () => {
		expect(fillsIslandPanel(panelElement({ fill: true }))).toBe(true);
	});

	it("recognizes full-height core and community panels", () => {
		expect(fillsIslandPanel(panelElement({ fullHeight: true }))).toBe(true);
	});

	it("allows natural-height content to keep shrink-wrapping", () => {
		expect(fillsIslandPanel(panelElement())).toBe(false);
		expect(fillsIslandPanel(null)).toBe(false);
	});
});
