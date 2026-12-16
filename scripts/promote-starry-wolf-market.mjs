import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const [catalogPath, packagePath, output] = process.argv.slice(2);
const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
const bytes = readFileSync(packagePath);
const id = "com.island.coopanion";
const expectedNew = "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669";
const expectedOld = "b28e8b6fe5514e78fda68363724f345758172abc6f29e3c6a3ff764d77499cb8";
const filename = "com.island.coopanion-0.1.1.island-plugin.json";
const url = "https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/" + filename;
assert.equal(createHash("sha256").update(bytes).digest("hex"), expectedNew);
const {manifest} = JSON.parse(bytes);
assert.equal(manifest.id, id);
assert.equal(manifest.version, "0.1.1");
assert.equal(catalog.plugins.filter((x) => x.id === id).length, 1);
const i = catalog.plugins.findIndex((x) => x.id === id);
const previous = catalog.plugins[i];
if (previous.sha256 === expectedNew && previous.version === "0.1.1") {
	assert.equal(previous.packageUrl, url);
	assert.equal(previous.packageSize, bytes.length);
	writeFileSync(output, readFileSync(catalogPath));
} else {
	assert.equal(previous.version, "0.1.0");
	assert.equal(previous.sha256, expectedOld);
	assert.deepEqual(previous.permissions, manifest.permissions);
	assert.deepEqual(previous.settings, manifest.settings);
	catalog.plugins[i] = {
		...previous,
		version: manifest.version,
		sha256: expectedNew,
		packageSize: bytes.length,
		packageUrl: url,
		compatibility: manifest.compatibility,
		description: "\u5728 0.9.58 \u7684\u63d2\u4ef6\u5e02\u573a\u4e00\u6b65\u5b89\u88c5\u684c\u5ba0\uff0c\u5305\u542b\u661f\u661f\u5c0f\u72fc\u3002\u539f Coo \u684c\u5ba0\u7ee7\u7eed\u652f\u6301 0.9.57\u3002",
		guide: {
			summary: "Optional desktop pet. 0.9.58 adds one-click installation and Starry Wolf.",
			prerequisites: ["Island for Windows 0.9.57+ (x64)", "One-click setup and Starry Wolf require 0.9.58+"],
			steps: [
				{ title: "Install the companion / \u5b89\u88c5\u684c\u5ba0", desc: "On 0.9.58 choose Install in the market and confirm the download if needed. On 0.9.57 use its original Coo portable pack and release instructions." },
				{ title: "Choose whether to start / \u5141\u8bb8\u542f\u52a8", desc: "The pet does not start until you turn on Allow local companion. A verified existing Coo installation is kept." },
				{ title: "Change figure / \u6362\u88c5", desc: "Choose Starry Wolf in Dress Up if bundled, or use the optional Starry Wolf figure pack from the 0.9.58 release with the plugin updated to 0.1.1." },
			],
		},
	};
	writeFileSync(output, JSON.stringify(catalog, null, 2) + "\n");
}

