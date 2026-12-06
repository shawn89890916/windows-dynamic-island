import { describe, expect, test } from "bun:test";
import { resolveTransitionSound } from "./sound";

describe("island sound transition selection", () => {
	test("stays silent on mount or unchanged mode", () => {
		expect(resolveTransitionSound(null, "idle")).toBeNull();
		expect(resolveTransitionSound(null, "compact")).toBeNull();
		expect(resolveTransitionSound("compact", "compact")).toBeNull();
	});

	test("picks wake, expand, collapse, and pop appropriately", () => {
		expect(resolveTransitionSound("swallowed", "idle")).toBe("wake");
		expect(resolveTransitionSound("swallowed", "compact")).toBe("wake");
		expect(resolveTransitionSound("swallowed", "hidden")).toBeNull();
		expect(resolveTransitionSound("idle", "expanded")).toBe("expand");
		expect(resolveTransitionSound("compact", "expanded")).toBe("expand");
		expect(resolveTransitionSound("expanded", "compact")).toBe("collapse");
		expect(resolveTransitionSound("expanded", "idle")).toBe("collapse");
		expect(resolveTransitionSound("idle", "compact")).toBe("pop");
		expect(resolveTransitionSound("idle", "peek")).toBe("pop");
	});
});
