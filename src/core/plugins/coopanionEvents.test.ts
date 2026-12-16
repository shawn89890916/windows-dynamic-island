import { expect, test } from "bun:test";
import { activityPetReaction, isPetReaction, petEventData, petMotion } from "./coopanionEvents";
import { mergePet } from "./coopanionModel";

const alert = { id: "system.volume", source: "volume", expand: false, expiresAt: 5000, icon: "volume" };

test("only known categorical Island signals become pet events", () => {
	expect(activityPetReaction(alert)).toBe("system.volume");
	expect(activityPetReaction({ ...alert, icon: "mute" })).toBe("system.muted");
	expect(activityPetReaction({ ...alert, source: "api" })).toBeNull();
	expect(activityPetReaction({ ...alert, expiresAt: null })).toBeNull();
	expect(isPetReaction("constructor")).toBe(false);
	expect(isPetReaction({ event: "calendar.upcoming", privateText: "not an event" })).toBe(false);
	expect(petEventData("calendar.upcoming", "medium")).toEqual({
		event: "calendar.upcoming",
		motion: "medium",
		source: "dynamic-island",
	});
	expect(petMotion("high", true)).toBe("low");
});

test("manual hide keeps placement and informs the next genuine show, not magnet events", () => {
	const starting = { place: "island", nativeDock: true, experienceV1: true, busy: true } as const;
	const hidden = mergePet(starting, { docked: true, hidden: true });
	expect(hidden.place).toBe("island");
	expect(hidden.hidden).toBe(true);
	expect(hidden.busy).toBe(false);
	expect(mergePet(hidden, { magnet: false }).hidden).toBe(true);
	expect(mergePet({ ...hidden, busy: true }, { docked: true, hidden: false }).busy).toBe(false);
});
