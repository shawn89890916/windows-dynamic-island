import { describe, expect, test } from "bun:test";
import { chooseCompanionMarketInstall } from "./coopanionInstall";

const official = {
	id: "com.island.coopanion",
	sha256: "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669",
};
function unexpected(): never {
	throw Error("No prompt or native check should run");
}

describe("Coopanion marketplace installation", () => {
	test("only the authenticated catalog package on a native build can check for the runtime", async () => {
		expect(await chooseCompanionMarketInstall({ ...official, sha256: "different" }, unexpected)).toBe("plugin-only");
		expect(await chooseCompanionMarketInstall(official, undefined)).toBe("plugin-only");
	});

	test("never downloads or prompts for an installed runtime or an unavailable build", async () => {
		for (const status of ["present", "invalid", "unavailable"]) {
			expect(await chooseCompanionMarketInstall(official, async () => status)).toBe("plugin-only");
		}
	});

	test("only a missing verified runtime may be included in the existing install confirmation", async () => {
		expect(await chooseCompanionMarketInstall(official, async () => "missing")).toBe("with-runtime");
	});
});
