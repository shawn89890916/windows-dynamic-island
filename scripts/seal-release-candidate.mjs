import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [mode, source, destination, version, sha, repository] = process.argv.slice(2);
assert(mode === "seal" || mode === "unseal");
assert(/^\d+\.\d+\.\d+$/.test(version));
assert(/^[a-f0-9]{40}$/.test(sha));
assert(/^[\w.-]+\/[\w.-]+$/.test(repository));
const secret = process.env.ISLAND_CANDIDATE_ARTIFACT_KEY ?? "";
assert(/^[a-f0-9]{64}$/i.test(secret), "Configure a dedicated 32-byte hex ISLAND_CANDIDATE_ARTIFACT_KEY");
const key = Buffer.from(secret, "hex");
const base = `Dynamic.Island_${version}_x64`;
const names = [
	`${base}-setup.exe`,
	`${base}-setup.exe.sig`,
	`${base}_en-US.msi`,
	`${base}_en-US.msi.sig`,
	`${base}-portable.zip`,
	"latest.json",
	"candidate.json",
];
if (version.localeCompare("0.9.65", "en", { numeric: true }) >= 0)
	names.push("Dynamic.Island.Pet-Setup.exe", "Dynamic.Island.Pet-Setup.exe.sig");
const expected = names.map((name) => (mode === "seal" ? name : `${name}.gcm`)).sort();
assert.deepEqual(readdirSync(source).sort(), expected, "Unexpected candidate files");
mkdirSync(destination, { recursive: true });
for (const name of names) {
	const aad = Buffer.from(JSON.stringify([repository, sha, version, name]));
	if (mode === "seal") {
		const nonce = randomBytes(12);
		const cipher = createCipheriv("aes-256-gcm", key, nonce);
		cipher.setAAD(aad);
		const ciphertext = Buffer.concat([cipher.update(readFileSync(join(source, name))), cipher.final()]);
		writeFileSync(join(destination, `${name}.gcm`), Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]), {
			flag: "wx",
		});
	} else {
		const sealed = readFileSync(join(source, `${name}.gcm`));
		assert(sealed.length > 28, "Truncated candidate");
		const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
		decipher.setAAD(aad);
		decipher.setAuthTag(sealed.subarray(12, 28));
		const bytes = Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
		writeFileSync(join(destination, name), bytes, { flag: "wx" });
	}
}
