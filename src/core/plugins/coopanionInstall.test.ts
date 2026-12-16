import { describe, expect, test } from "bun:test";
import { chooseCompanionMarketInstall } from "./coopanionInstall";

const official = {
	id: "com.island.coopanion",
	sha256: "b28e8b6fe5514e78fda68363724f345758172abc6f29e3c6a3ff764d77499cb8",
};
function unexpected(): never {
	throw Error("No prompt or native check should run");
}

describe("Coopanion marketplace installation", () => {
	test("only the authenticated catalog package on a native build can check for the runtime", async () => {
		expect(await chooseCompanionMarketInstall({ ...official, sha256: "different" }, unexpected, unexpected)).toBe(
			"plugin-only",
		);
		expect(await chooseCompanionMarketInstall(official, undefined, unexpected)).toBe("plugin-only");
	});

	test("never downloads or prompts for an installed runtime or an unavailable build", async () => {
		for (const status of ["present", "invalid", "unavailable"]) {
			expect(await chooseCompanionMarketInstall(official, async () => status, unexpected)).toBe("plugin-only");
		}
	});

	test("a missing verified runtime asks once before proceeding or cancelling", async () => {
		let calls = 0;
		for (const allow of [true, false]) {
			expect(
				await chooseCompanionMarketInstall(
					official,
					async () => "missing",
					() => {
						calls += 1;
						return allow;
					},
				),
			).toBe(allow ? "with-runtime" : "cancelled");
		}
		expect(calls).toBe(2);
	});
});
