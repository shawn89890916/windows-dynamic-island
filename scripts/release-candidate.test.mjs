import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("release promotes only the signed and unchanged bytes from the requested source", () => {
	const root = mkdtempSync(join(tmpdir(), "island-candidate-"));
	const version = "0.0.1";
	const sha = "1".repeat(40);
	const repository = "test/island";
	const secret = randomBytes(32).toString("hex");
	const { privateKey, publicKey } = generateKeyPairSync("ed25519");
	const id = randomBytes(8);
	const nsis = `Dynamic.Island_${version}_x64-setup.exe`;
	const msi = `Dynamic.Island_${version}_x64_en-US.msi`;
	const fakeSignature = (bytes) => {
		const body = sign(null, createHash("blake2b512").update(bytes).digest(), privateKey);
		const message = Buffer.concat([Buffer.from("ED"), id, body]).toString("base64");
		const comment = "test candidate";
		const global = sign(null, Buffer.concat([body, Buffer.from(comment)]), privateKey).toString("base64");
		return Buffer.from(`untrusted comment: test\n${message}\ntrusted comment: ${comment}\n${global}\n`).toString(
			"base64",
		);
	};
	const write = (file, value) => writeFileSync(join(root, file), value);
	const run = (script, args, source = sha) =>
		spawnSync("node", [fileURLToPath(new URL(script, import.meta.url)), ...args, version, source, repository], {
			cwd: root,
			encoding: "utf8",
			env: { ...process.env, ISLAND_CANDIDATE_ARTIFACT_KEY: secret },
		});
	try {
		mkdirSync(join(root, "src-tauri"));
		mkdirSync(join(root, "candidate"));
		const key = Buffer.concat([Buffer.from("Ed"), id, publicKey.export({ type: "spki", format: "der" }).subarray(-32)]);
		const pubkey = Buffer.from(`untrusted comment: test\n${key.toString("base64")}\n`).toString("base64");
		write("src-tauri/tauri.conf.json", JSON.stringify({ plugins: { updater: { pubkey } } }));
		write("package.json", JSON.stringify({ version }));
		for (const name of [nsis, msi]) {
			const bytes = Buffer.from(name);
			write(`candidate/${name}`, bytes);
			write(`candidate/${name}.sig`, fakeSignature(bytes));
		}
		write(`candidate/Dynamic.Island_${version}_x64-portable.zip`, "portable-fixture");
		const prepared = run("./release-candidate.mjs", ["prepare", "candidate"]);
		assert.equal(prepared.status, 0, prepared.stderr);
		assert.equal(run("./seal-release-candidate.mjs", ["seal", "candidate", "sealed"]).status, 0);
		assert.notEqual(
			run("./seal-release-candidate.mjs", ["unseal", "sealed", "wrong-source"], "2".repeat(40)).status,
			0,
		);
		assert.equal(run("./seal-release-candidate.mjs", ["unseal", "sealed", "accepted"]).status, 0);
		const verified = run("./release-candidate.mjs", ["verify", "accepted"]);
		assert.equal(verified.status, 0, verified.stderr);
		assert.equal(verified.stdout, prepared.stdout);
		write(`accepted/${nsis}`, "changed executable");
		assert.notEqual(run("./release-candidate.mjs", ["verify", "accepted"]).status, 0);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
