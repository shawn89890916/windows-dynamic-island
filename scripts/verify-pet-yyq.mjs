import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { wardrobe } from "./verify-pet-lxk.mjs";

const manifest = JSON.parse(await readFile(new URL("./verify-pet-yyq.json", import.meta.url), "utf8"));
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const yyqFigure072 = "f4853b7103a2f38783abc475f0205e4dfe3738d9ea99c97b67364d1b39e799ac";
export async function verifyYYQ({ view, invoke, waitFor, mode, baseline }) {
	const origin = await waitFor(wardrobe, "real isolated native wardrobe");
	const figures = await (await fetch(new URL("/api/figures", origin), { redirect: "error" })).json();
	if (mode === "predecessor") {
		assert.equal(figures.filter((f) => f.id === "yyq").length, 0, "published predecessor does not bundle YYQ");
		return;
	}
	const candidates = figures.filter((f) => f.id === "yyq");
	assert.equal(candidates.length, 1);
	const [yyq] = candidates;
	assert.equal(yyq.base, "/web/yyq/");
	assert.equal(yyq.removable, false);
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
		const expected = baseline === "0.9.72" && path === "figure.js" ? yyqFigure072 : hash;
		assert.equal(digest(Buffer.from(await response.arrayBuffer())), expected, path);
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
