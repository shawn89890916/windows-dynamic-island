import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [operation, directory, version, sha, repository] = process.argv.slice(2);
assert(operation === "prepare" || operation === "verify");
assert(/^\d+\.\d+\.\d+$/.test(version), "Use an exact stable version");
assert(/^[a-f0-9]{40}$/.test(sha), "Use an exact source commit");
assert(/^[\w.-]+\/[\w.-]+$/.test(repository), "Invalid repository");
const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(packageJson.version, version);
const read = (name) => readFileSync(join(directory, name));
const write = (name, value) => writeFileSync(join(directory, name), `${JSON.stringify(value, null, 2)}\n`);
const checksum = (buffer) => createHash("sha256").update(buffer).digest("hex");
const nsis = `Dynamic.Island_${version}_x64-setup.exe`;
const msi = `Dynamic.Island_${version}_x64_en-US.msi`;
const portable = `Dynamic.Island_${version}_x64-portable.zip`;
const releaseUrl = `https://github.com/${repository}/releases/download/v${version}/`;

const publicKeyLines = Buffer.from(config.plugins.updater.pubkey, "base64").toString("utf8").trimEnd().split(/\r?\n/);
const publicKey = Buffer.from(publicKeyLines[1], "base64");
assert.equal(publicKey.length, 42);
assert.equal(publicKey.subarray(0, 2).toString("ascii"), "Ed");
const signatureKey = createPublicKey({
	format: "der",
	type: "spki",
	key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), publicKey.subarray(10)]),
});

function signedInstaller(name) {
	const signature = read(`${name}.sig`).toString("utf8").trim();
	const lines = Buffer.from(signature, "base64").toString("utf8").trimEnd().split(/\r?\n/);
	assert.equal(lines.length, 4, "Malformed updater signature");
	assert(lines[2].startsWith("trusted comment: "), "Missing trusted minisign comment");
	const message = Buffer.from(lines[1], "base64");
	const globalSignature = Buffer.from(lines[3], "base64");
	assert.equal(message.length, 74);
	assert.equal(globalSignature.length, 64);
	assert.equal(message.subarray(0, 2).toString("ascii"), "ED", "Expected a prehashed Tauri installer signature");
	assert(message.subarray(2, 10).equals(publicKey.subarray(2, 10)), "Unexpected signing key ID");
	const bytes = read(name);
	const bodySignature = message.subarray(10);
	assert(
		verify(null, createHash("blake2b512").update(bytes).digest(), signatureKey, bodySignature),
		`Invalid signature: ${name}`,
	);
	assert(
		verify(null, Buffer.concat([bodySignature, Buffer.from(lines[2].slice(17))]), signatureKey, globalSignature),
		`Invalid minisign trusted comment: ${name}`,
	);
	return { signature, url: releaseUrl + name };
}

const windowsNsis = signedInstaller(nsis);
const windowsMsi = signedInstaller(msi);
if (operation === "prepare") {
	write("latest.json", {
		version,
		notes: `See https://github.com/${repository}/releases/tag/v${version}`,
		pub_date: new Date().toISOString(),
		platforms: { "windows-x86_64": windowsNsis, "windows-x86_64-nsis": windowsNsis, "windows-x86_64-msi": windowsMsi },
	});
}

const latest = JSON.parse(read("latest.json"));
assert.equal(latest.version, version);
assert(Number.isFinite(Date.parse(latest.pub_date)));
assert.deepEqual(latest.platforms, {
	"windows-x86_64": windowsNsis,
	"windows-x86_64-nsis": windowsNsis,
	"windows-x86_64-msi": windowsMsi,
});
const names = [nsis, `${nsis}.sig`, msi, `${msi}.sig`, portable, "latest.json"].sort();
if (version.localeCompare("0.9.65", "en", { numeric: true }) >= 0) {
	const pet = "Dynamic.Island.Pet-Setup.exe";
	signedInstaller(pet);
	assert.notEqual(checksum(read(pet)), checksum(read(nsis)), "Expected a distinct Pet installer");
	names.push(pet, `${pet}.sig`);
	names.sort();
}
const files = Object.fromEntries(names.map((name) => [name, checksum(read(name))]));
const manifest = { repository, version, source_sha: sha, files };
if (operation === "prepare") write("candidate.json", manifest);
assert.deepEqual(JSON.parse(read("candidate.json")), manifest, "Candidate metadata or asset bytes changed");
assert.deepEqual(readdirSync(directory).sort(), [...names, "candidate.json"].sort(), "Unexpected staged file");
console.log(checksum(read("candidate.json")));
