import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const matrix = JSON.parse(await readFile(new URL("./verify-ruian-badge.json", import.meta.url), "utf8"));
const sum = (bytes) => createHash("sha256").update(bytes).digest("hex");
const home = join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion");
const art = join(home, "portable", "resources/app/node_modules/cortico-world-desktop-pet/web/ruian-wolf");
const testingProfile = join(home, "profile", "qa-ruian-existing-profile");
const profileTag = "disposable existing preference sentinel";

export async function verifyBadge(phase) {
	assert.equal(process.env.GITHUB_ACTIONS, "true");
	assert.equal(Object.keys(matrix.files).length, 20);
	assert.equal(Object.keys(matrix.unchanged).length, 68);
	for (const [name, pair] of Object.entries(matrix.files)) {
		assert.equal(sum(await readFile(join(art, name))), pair[phase === "before" ? 0 : 1], name);
	}
	for (const [name, hash] of Object.entries(matrix.unchanged)) {
		assert.equal(sum(await readFile(join(art, name))), hash, name);
	}
	console.log("Actual verified native pet runtime:", phase, "20 sleeve-specific pose hashes, 68 unchanged hashes.");
}
export async function testExistingProfile(write) {
	if (write) await writeFile(testingProfile, profileTag, { flag: "wx" });
	assert.equal(await readFile(testingProfile, "utf8"), profileTag);
}
