import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const [mode, file, output] = process.argv.slice(2);
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.match(process.env.GITHUB_SHA, /^[a-f0-9]{40}$/);
assert.match(process.env.ISLAND_CANDIDATE_ARTIFACT_KEY, /^[a-fA-F0-9]{64}$/);
assert(["encrypt", "decrypt"].includes(mode));
const key = Buffer.from(process.env.ISLAND_CANDIDATE_ARTIFACT_KEY, "hex");
const aad = Buffer.from(`qa-predecessor-v1:${process.env.GITHUB_REPOSITORY}:${process.env.GITHUB_SHA}`);
const input = await readFile(file);
if (mode === "encrypt") {
	assert.equal(input.subarray(0, 2).toString(), "MZ");
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", key, iv);
	cipher.setAAD(aad);
	const data = Buffer.concat([cipher.update(input), cipher.final()]);
	await writeFile(output, Buffer.concat([iv, cipher.getAuthTag(), data]), { flag: "wx" });
} else {
	const decipher = createDecipheriv("aes-256-gcm", key, input.subarray(0, 12));
	decipher.setAAD(aad);
	decipher.setAuthTag(input.subarray(12, 28));
	const data = Buffer.concat([decipher.update(input.subarray(28)), decipher.final()]);
	assert.equal(data.subarray(0, 2).toString(), "MZ");
	await writeFile(output, data, { flag: "wx" });
}
