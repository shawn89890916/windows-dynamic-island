import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { wardrobe } from "./verify-pet-lxk.mjs";

export async function verifyIslandPhotos({ view, invoke, waitFor }) {
	assert.equal(process.env.GITHUB_ACTIONS, "true");
	assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
	const root = join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion");
	const config = join(root, "profile", "home", "companion", "config.json");
	const control = (action, data = {}) => invoke(view, "coopanion_control", { action, data });
	const photoId = /^photo-[a-f0-9]{16}$/;
	const origin = await waitFor(wardrobe, "authenticated host's installed wardrobe origin");

	// Invoke the same authenticated bridge as the Island panel's Dress up button.
	// The owned Windows UI still performs the real chooser, cutout, and apply below.
	await control("dress");

	const report = execFileSync(
		"powershell.exe",
		[
			"-NoProfile",
			"-STA",
			"-File",
			"scripts/verify-photo-wardrobe.ps1",
			"-Exe",
			join(root, "portable", "Coopanion.exe"),
			"-Fixture",
			"scripts/fixtures/photo-pet/fictional-head.jpg",
		],
		{ encoding: "utf8", windowsHide: true, timeout: 220_000 },
	);
	console.log(report.trim());

	const savedFigure = async () => JSON.parse(await readFile(config, "utf8")).worlds["desktop-pet"].skin.figure;
	const id = await waitFor(
		async () => {
			const state = await control("state");
			if (!state?.nativeDock || state.hidden || !photoId.test(state.figure) || (await savedFigure()) !== state.figure)
				return false;
			return state.figure;
		},
		"custom photo pet active in the installed Island bridge and persisted",
		75_000,
	);
	const catalog = await (await fetch(new URL("/api/figures", origin), { redirect: "error" })).json();
	assert.equal(catalog.filter((f) => f.id === id && f.removable).length, 1, "one real imported photo skin");
	assert(
		catalog.some((f) => f.id === "lxk"),
		"original LXK remains available alongside the DIY skin",
	);

	await control("stop");
	await control("start");
	await waitFor(
		async () => {
			const state = await control("state");
			return state?.nativeDock && !state.hidden && state.figure === id && (await savedFigure()) === id;
		},
		"photo skin restored by new managed process through Island bridge",
		75_000,
	);
	console.log(
		"Installed candidate: native wardrobe, local automatic cutout, direct activation and managed restart verified.",
	);
}
