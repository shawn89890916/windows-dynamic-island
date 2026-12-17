import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const matrix = JSON.parse(await readFile(new URL("./verify-ruian-official-crest.json", import.meta.url), "utf8"));
const sum = (bytes) => createHash("sha256").update(bytes).digest("hex");
const home = join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion");
const art = join(home, "portable", "resources/app/node_modules/cortico-world-desktop-pet/web/ruian-wolf");
const testingProfile = join(home, "profile", "qa-ruian-existing-profile");
const profileTag = "disposable existing preference sentinel";

export async function verifyCrest(phase) {
	assert.equal(process.env.GITHUB_ACTIONS, "true");
	assert.equal(Object.keys(matrix).length, 88);
	assert.equal(Object.values(matrix).filter(([before, after]) => before !== after).length, 83);
	for (const [name, pair] of Object.entries(matrix)) {
		assert.equal(sum(await readFile(join(art, name))), pair[phase === "before" ? 0 : 1], name);
	}
	console.log("Actual verified native pet runtime:", phase, "83 exact round-crest poses, 5 occluded poses preserved.");
}
export async function testExistingProfile(write) {
	if (write) await writeFile(testingProfile, profileTag, { flag: "wx" });
	assert.equal(await readFile(testingProfile, "utf8"), profileTag);
}
