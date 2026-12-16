import { expect, test } from "bun:test";
import { dockedCompanionPortrait } from "./coopanionPortrait";

test("the shipped Starry Wolf uses its own sidecar portrait without baked-in artwork", () => {
	const portrait = "data:image/png;base64,iVBORw0KGgoEXAMPLE";
	expect(dockedCompanionPortrait({ figure: "ruian-wolf", portrait }, {})).toBe(portrait);
	expect(dockedCompanionPortrait({ figure: "coo", portrait }, {})).toBe(portrait);
	expect(dockedCompanionPortrait({ figure: "ruian-wolf" }, {})).toBeUndefined();
});

test("only the private built artwork is a fallback, never an override of the verified portrait", () => {
	const poses = { idle: "embedded-idle", low_battery: "embedded-sleep" };
	expect(dockedCompanionPortrait({ figure: "ruian-wolf", state: "sleepy" }, poses)).toBe("embedded-sleep");
	expect(dockedCompanionPortrait({ figure: "ruian-wolf", portrait: "selected", state: "sleepy" }, poses)).toBe(
		"selected",
	);
	expect(dockedCompanionPortrait({ figure: "coo" }, poses)).toBeUndefined();
});
