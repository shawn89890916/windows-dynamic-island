import { expect, test } from "bun:test";
import { MIRROR_CATALOG, mirroredPluginUrl } from "./official-mirror";

const base = "https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/";
const sha = "ab".repeat(32);
const file = "com.island.timer.island-plugin.json";

test("canonical and versioned release assets use the same hash-pinned mirror route", () => {
	const expected = new URL(`./packages/${sha}/${file}`, MIRROR_CATALOG).href;
	expect(mirroredPluginUrl("com.island.timer", "1.2.3", sha, base + file)).toBe(expected);
	expect(mirroredPluginUrl("com.island.timer", "1.2.3", sha, `${base}com.island.timer-1.2.3.island-plugin.json`)).toBe(
		expected,
	);
});

test("rejects an unrelated origin, arbitrary path, malformed pin and a different version", () => {
	expect(mirroredPluginUrl("com.island.timer", "1.2.3", sha, `https://other.example/${file}`)).toBeUndefined();
	expect(mirroredPluginUrl("../timer", "1.2.3", sha, base + file)).toBeUndefined();
	expect(mirroredPluginUrl("com.island.timer", "1.2.3", "abc", base + file)).toBeUndefined();
	expect(
		mirroredPluginUrl("com.island.timer", "1.2.3", sha, `${base}com.island.timer-1.0.0.island-plugin.json`),
	).toBeUndefined();
});
