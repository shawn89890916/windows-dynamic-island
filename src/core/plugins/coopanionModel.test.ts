import { expect, test } from "bun:test";
import { mergePet, petStartupIssue } from "./coopanionModel";

test("keeps the dock location until the native placement changes", () => {
	const moving = mergePet({ place: "desktop", busy: true }, { figure: "ruian-wolf" });
	expect(moving.place).toBe("desktop");
	expect(moving.busy).toBe(true);
	const arrived = mergePet(moving, { docked: true });
	expect(arrived.place).toBe("island");
	expect(arrived.busy).toBe(false);
	expect(mergePet(arrived, { offline: true })).toEqual({ place: "offline" });
});
test("a figure change cannot reuse the old portrait or import outside images", () => {
	const portrait = "data:image/png;base64,iVBORw0KGgoABCD";
	const wolf = mergePet({ place: "starting" }, { docked: true, figure: "ruian-wolf", portrait });
	expect(wolf.portrait).toBe(portrait);
	const switched = mergePet(wolf, { figure: "coo", portrait: "https://example.com/img" });
	expect(switched.portrait).toBeUndefined();
});

test("distinguishes a standalone pet from a stranded managed pet", () => {
	expect(petStartupIssue(new Error("standalone-running"))).toBe("petStandaloneOpen");
	expect(petStartupIssue("managed-rebind-unavailable")).toBe("petManagedReconnectBlocked");
	expect(petStartupIssue("unknown")).toBeUndefined();
	const connected = mergePet({ place: "offline", managedReconnectBlocked: true }, { docked: true });
	expect(connected.place).toBe("island");
	expect(connected.managedReconnectBlocked).toBeUndefined();
});
