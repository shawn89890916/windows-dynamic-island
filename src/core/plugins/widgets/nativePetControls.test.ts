import { expect, test } from "bun:test";
import { nativePetControls } from "./nativePetControls";

test("the only movement action goes to the other surface", () => {
	expect(nativePetControls({ place: "island" })).toEqual({
		state: "petOnIsland",
		action: "release",
	});
	expect(nativePetControls({ place: "desktop" })).toEqual({
		state: "petOnDesktop",
		action: "dock",
	});
});

test("manual hide offers only restore and remembers the old surface", () => {
	for (const place of ["desktop", "island"] as const) {
		expect(nativePetControls({ place, hidden: true })).toEqual({
			state: "petHidden",
			action: "show",
		});
		expect(nativePetControls({ place, hidden: true, retry: true })).toEqual({
			state: "petRetry",
			action: "show",
		});
		expect(nativePetControls({ place, busy: true }).action).toBeNull();
		expect(nativePetControls({ place, busy: true, hidden: true }).action).toBeNull();
	}
});

test("never offer a no-op for a missing or connecting sidecar; expose reconnect on loss", () => {
	expect(nativePetControls(null).action).toBeNull();
	expect(nativePetControls({ place: "starting" }).action).toBeNull();
	expect(nativePetControls({ place: "offline", hidden: true })).toEqual({
		state: "petOffline",
		action: "retry",
	});
	expect(nativePetControls({ place: "offline", standaloneOpen: true })).toEqual({
		state: "petStandaloneOpen",
		action: "retry",
	});
	expect(nativePetControls({ place: "offline", managedReconnectBlocked: true })).toEqual({
		state: "petManagedReconnectBlocked",
		action: "retry",
	});
});
