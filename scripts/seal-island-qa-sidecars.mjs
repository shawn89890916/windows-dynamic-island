import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [mode, source, destination, sha] = process.argv.slice(2);
assert(["seal", "unseal"].includes(mode));
assert.equal(sha, "c1050156a4330b09957485c6c299e36d49ec8959");
const key = process.env.ISLAND_CANDIDATE_ARTIFACT_KEY ?? "";
assert.match(key, /^[a-f0-9]{64}$/i);
const names = {
	"Coopanion-0.2.28-starry-wolf-win-x64-portable.zip": "38f6c618e845864b0dcddad1193c84802ca624f4176bf9dc348b4154e0317631",
	"com.island.coopanion-0.1.1.island-plugin.json": "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669",
};
const suffix = mode === "seal" ? "" : ".gcm";
assert.deepEqual(readdirSync(source).sort(), Object.keys(names).map((n) => n + suffix).sort());
mkdirSync(destination, { recursive: true });
for (const [name, digest] of Object.entries(names)) {
	const src = readFileSync(join(source, name + suffix));
	const aad = Buffer.from(JSON.stringify(["shawn89890916/windows-dynamic-island", sha, "qa-draft-payload", name]));
	const check = (bytes) => assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
	if (mode === "seal") {
		check(src);
		const nonce = randomBytes(12);
		const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), nonce);
		cipher.setAAD(aad);
		const out = Buffer.concat([nonce, cipher.update(src), cipher.final(), cipher.getAuthTag()]);
		writeFileSync(join(destination, name + ".gcm"), out, { flag: "wx" });
	} else {
		assert(src.length > 28);
		const decrypter = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), src.subarray(0, 12));
		decrypter.setAAD(aad);
		decrypter.setAuthTag(src.subarray(-16));
		const out = Buffer.concat([decrypter.update(src.subarray(12, -16)), decrypter.final()]);
		check(out);
		writeFileSync(join(destination, name), out, { flag: "wx" });
	}
}

