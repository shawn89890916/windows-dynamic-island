import { describe, expect, test } from "bun:test";
import { parsePluginPackage } from "./packageInspection";

const validPackage = JSON.stringify({
	formatVersion: 1,
	manifest: { id: "com.example.upload", name: "Upload test", version: "1.0.0", sdkVersion: 2 },
	code: "export default {};",
	css: "",
});

describe("local plugin package inspection", () => {
	test("accepts a valid executable package without evaluating plugin code", () => {
		const pkg = parsePluginPackage(validPackage);
		expect(pkg.manifest.id).toBe("com.example.upload");
		expect(pkg.code).toBe("export default {};");
	});

	test("rejects malformed manifests and package content", () => {
		expect(() => parsePluginPackage("{")).toThrow();
		expect(() => parsePluginPackage(JSON.stringify({ formatVersion: 1, manifest: {}, code: "" }))).toThrow();
		expect(() =>
			parsePluginPackage(
				JSON.stringify({
					formatVersion: 1,
					manifest: { id: "com.example.upload", name: "Upload test", version: "1", sdkVersion: 3 },
					code: "code",
				}),
			),
		).toThrow();
	});

	test("enforces the package, code, and style size ceilings", () => {
		expect(() => parsePluginPackage(" ".repeat(8 * 1024 * 1024 + 1))).toThrow("大小限制");
		const manifest = { id: "com.example.upload", name: "Upload test", version: "1.0.0", sdkVersion: 1 };
		expect(() =>
			parsePluginPackage(JSON.stringify({ formatVersion: 1, manifest, code: "x".repeat(4 * 1024 * 1024 + 1) })),
		).toThrow();
		expect(() =>
			parsePluginPackage(
				JSON.stringify({ formatVersion: 1, manifest, code: "x", css: "x".repeat(2 * 1024 * 1024 + 1) }),
			),
		).toThrow();
	});
});
