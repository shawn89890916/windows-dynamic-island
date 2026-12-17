import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const expectedPoseHash = "adf119abb6cecd745d7a7351fc5f1c25e19b83c4e05668b8e244696d4397ca61";
export async function wardrobe() {
	assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
	const origin = execFileSync(
		"powershell.exe",
		[
			"-NoProfile",
			"-Command",
			'$path=(Resolve-Path -LiteralPath (Join-Path $env:LOCALAPPDATA "com.heyyczer.dynamicisland/coopanion/portable/Coopanion.exe")).Path; ' +
				'Get-CimInstance Win32_Process -Filter "Name=\'Coopanion.exe\'" | Where-Object { $_.ExecutablePath -eq $path -and $_.CommandLine -match "--pet-host" } | ForEach-Object { if ($_.CommandLine -match "--pet-url=(http://127\\.0\\.0\\.1:\\d+)/pet") { $Matches[1] } }',
		],
		{ encoding: "utf8", windowsHide: true },
	).trim();
	assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/, "exactly one disposable native pet server");
	return origin;
}
export async function verifyLxk({ view, invoke, waitFor, mode }) {
	const origin = await waitFor(wardrobe, "native wardrobe origin");
	const root = process.env.LOCALAPPDATA;
	const path = `${root}/com.heyyczer.dynamicisland/coopanion/portable/resources/app/node_modules/cortico-world-desktop-pet/web/lxk/poses/idle.webp`;
	const old = mode === "predecessor";
	const oldHasLxk = process.env.ISLAND_QA_BADGE_RELEASE === "true" || process.env.ISLAND_QA_OFFICIAL_CREST === "true";
	const figures = await (await fetch(new URL("/api/figures", origin), { redirect: "error" })).json();
	assert.equal(figures.filter((f) => f.id === "lxk").length, old && !oldHasLxk ? 0 : 1);
	assert(
		figures.some((f) => f.id === "ruian-wolf"),
		"original Wolf still offered",
	);
	if (!old || oldHasLxk) {
		const pose = await fetch(new URL("/web/lxk/poses/idle.webp", origin), { redirect: "error" });
		assert(pose.ok, "embedded local-only pose is served by the native wardrobe");
		for (const bytes of [await readFile(path), Buffer.from(await pose.arrayBuffer())]) {
			assert.equal(createHash("sha256").update(bytes).digest("hex"), expectedPoseHash);
		}
	}
	const selection = old && process.env.ISLAND_QA_YYQ !== "true" ? "coo" : "lxk";
	const res = await fetch(new URL("/api/skin", origin), {
		method: "POST",
		redirect: "error",
		headers: { Origin: origin, "Content-Type": "application/json" },
		body: JSON.stringify({ skin: { figure: selection, scheme: "default" } }),
	});
	assert(res.ok);
	await waitFor(async () => {
		const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
		return state?.nativeDock && !state.hidden && state.figure === selection;
	}, `actual native pet switches to ${selection}`);
}
