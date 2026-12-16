import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

assert.equal(process.env.GITHUB_ACTIONS, "true", "disposable runner only");
const root = process.argv[2];
const predecessor = "e823d2d9012e5e8d5f6ab0683019abeff8a49438";
const verified = "2ddcfb5eff4273bf1e52ee8d623a0328df68ea18a8d9fc83345d8d4fc7b74897";
assert(root && /^[A-Za-z]:[\\/]/.test(root));
const pet = join(root, "resources/app/node_modules/cortico-world-desktop-pet");
for (const file of [
	"host/electron-main.cjs",
	"host/island.cjs",
	"web/pet-app.js",
	"web/native-dock.js",
	"web/island.js",
	"web/pet.css",
	"src/packs.ts",
]) {
	const bytes = execFileSync("git", ["show", `${predecessor}:src-tauri/coopanion-runtime/${file}`]);
	await writeFile(join(pet, file), bytes);
}
const entries = [];
const hash = (buffer) => createHash("sha256").update(buffer).digest("hex");
async function walk(dir) {
	for (const item of await readdir(dir, { withFileTypes: true })) {
		const path = join(dir, item.name);
		if (item.isDirectory()) await walk(path);
		else if (item.isFile())
			entries.push(`${hash(await readFile(path))}  ${relative(root, path).split(sep).join("/")}\n`);
		else throw new Error("unexpected non-regular file in official runtime fixture");
	}
}
await walk(root);
assert.equal(hash(entries.sort().join("")), verified);
console.log("Official 0.9.63 native runtime fingerprint verified before offline upgrade.");
