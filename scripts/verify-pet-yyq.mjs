import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { wardrobe } from "./verify-pet-lxk.mjs";

const manifest = JSON.parse(await readFile(new URL("./verify-pet-yyq.json", import.meta.url), "utf8"));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const existingFixture = process.env.ISLAND_QA_YYQ_EXISTING === "true";
const privateName = "Disposable pre-upgrade YYQ import";
const source = new URL("../src-tauri/coopanion-runtime/web/yyq/", import.meta.url);
async function api(origin, path, body, type = "application/json") {
	return fetch(new URL(path, origin), {
		method: "POST",
		redirect: "error",
		headers: { Origin: origin, "Content-Type": type },
		body,
	});
}
async function originalBytes(path, custom = false) {
	const bytes = await readFile(new URL(path, source));
	if (!custom || path !== "figure.json") return bytes;
	const json = JSON.parse(bytes);
	json.name = { en: privateName, zh: "隔离测试私有 YYQ" };
	return Buffer.from(JSON.stringify(json) + "\n");
}
const uint = (size) => {
	const b = Buffer.alloc(4);
	b.writeUInt32LE(size);
	return b;
};
async function createDisposableImport(origin) {
	const chunks = [];
	for (const [path, hash] of Object.entries(manifest.files)) {
		assert.equal(digest(await originalBytes(path)), hash);
		const key = Buffer.from(path);
		const data = await originalBytes(path, true);
		chunks.push(uint(key.length), key, uint(data.length), data);
	}
	const stagedResponse = await api(origin, "/api/figures/import", Buffer.concat(chunks), "application/x-figure-files");
	assert(stagedResponse.ok, "old version’s real user-pack staging");
	const staged = await stagedResponse.json();
	assert.equal(staged.packs.length, 1);
	assert.equal(staged.packs[0].id, "yyq");
	const install = await api(
		origin,
		"/api/figures/import/install",
		JSON.stringify({ token: staged.token, dirs: [staged.packs[0].dir], replace: [] }),
	);
	assert(install.ok);
	assert.deepEqual((await install.json()).installed, ["yyq"]);
	const installed = (await (await fetch(new URL("/api/figures", origin), { redirect: "error" })).json()).find(
		(f) => f.id === "yyq",
	);
	assert.equal(installed.base, "/packs/yyq/");
	assert.equal(installed.name.en, privateName);
	console.log("Previous public Windows build installed the isolated same-ID import through its actual wardrobe API");
}
export async function verifyYYQ({ view, invoke, waitFor, mode }) {
	const origin = await waitFor(wardrobe, "real isolated native wardrobe");
	const figures = await (await fetch(new URL("/api/figures", origin), { redirect: "error" })).json();
	if (mode === "predecessor") {
		assert.equal(figures.filter((f) => f.id === "yyq").length, 0, "published predecessor does not bundle YYQ");
		if (existingFixture) await createDisposableImport(origin);
		return;
	}
	const candidates = figures.filter((f) => f.id === "yyq");
	assert.equal(candidates.length, 1);
	const [yyq] = candidates;
	assert.equal(yyq.base, existingFixture ? "/packs/yyq/" : "/web/yyq/");
	assert.equal(yyq.removable, existingFixture);
	if (existingFixture) assert.equal(yyq.name.en, privateName);
	assert.equal(yyq.vocab.length, 12);
	for (const word of ["yyq-salute", "yyq-read", "yyq-water", "yyq-run", "yyq-toss"])
		assert(
			yyq.vocab.some((w) => w.id === word),
			word,
		);
	assert(
		figures.some((f) => f.id === "lxk") && figures.some((f) => f.id === "ruian-wolf"),
		"both existing built-in choices unchanged",
	);
	for (const [path, hash] of Object.entries(manifest.files)) {
		const response = await fetch(new URL(yyq.base + path, origin), { redirect: "error" });
		assert(response.ok, path);
		assert.equal(
			digest(Buffer.from(await response.arrayBuffer())),
			existingFixture && path === "figure.json" ? digest(await originalBytes(path, true)) : hash,
			path,
		);
	}
	const selected = await fetch(new URL("/api/skin", origin), {
		method: "POST",
		redirect: "error",
		headers: { Origin: origin, "Content-Type": "application/json" },
		body: JSON.stringify({ skin: { figure: "yyq", scheme: "default" } }),
	});
	assert(selected.ok);
	await waitFor(async () => {
		const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
		return state?.nativeDock && !state.hidden && state.figure === "yyq";
	}, "native pet switches visibly to YYQ");
	console.log("Real native YYQ wardrobe selection and 12 reviewed local pose files verified", mode);
}
