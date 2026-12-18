import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { wardrobe } from "./verify-pet-lxk.mjs";

export async function verifyIslandPhotos({ view, invoke, waitFor }) {
	assert.equal(process.env.GITHUB_ACTIONS, "true");
	assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
	const root = join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion");
	const config = join(root, "profile", "home", "companion", "config.json");
	const control = (action, data = {}) => invoke(view, "coopanion_control", { action, data });
	const photoId = /^photo-[a-f0-9]{16}$/;
	const origin = await waitFor(wardrobe, "authenticated host's installed wardrobe origin");

	const workerCsp = (
		await fetch(new URL("/web/photo-pet-cutout-worker.js", origin), {
			redirect: "error",
		})
	).headers.get("content-security-policy");
	assert(workerCsp, "installed photo worker must have a Content Security Policy");
	assert.match(workerCsp, /(?:^|;)\s*default-src 'none'(?:;|$)/);
	const connect = workerCsp.split(";").find((rule) => rule.trim().startsWith("connect-src "));
	assert.deepEqual(connect?.trim().split(/\s+/), [
		"connect-src",
		`${origin}/web/photo-cutout/vision_wasm_internal.wasm`,
		`${origin}/web/photo-cutout/selfie.tflite`,
	]);
	console.log("Installed cutter CSP limits work to the local bundled model path.");

	const savedFigure = async () => JSON.parse(await readFile(config, "utf8")).worlds["desktop-pet"].skin.figure;
	const make = async (withWave, previous) => {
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
				...(withWave ? ["-WithWave"] : []),
			],
			{ encoding: "utf8", windowsHide: true, timeout: 300_000 },
		);
		console.log(report.trim());

		return waitFor(
			async () => {
				const state = await control("state");
				if (
					!state?.nativeDock ||
					state.hidden ||
					state.figure === previous ||
					!photoId.test(state.figure) ||
					(await savedFigure()) !== state.figure
				)
					return false;
				return state.figure;
			},
			"custom photo pet active in the installed Island bridge and persisted",
			75_000,
		);
	};
	const baseline = await make(false);
	const id = await make(true, baseline);
	const profile = join(root, "profile");
	const manifests = (await readdir(profile, { recursive: true })).filter(
		(path) => path.split(/[\\/]/).at(-1) === "figure.json",
	);
	const poseRoot = async (figure) => {
		const matches = [];
		for (const rel of manifests) {
			const path = join(profile, rel);
			if (JSON.parse(await readFile(path, "utf8")).id === figure) matches.push(dirname(path));
		}
		assert.equal(matches.length, 1, "each test figure has one persisted manifest");
		return matches[0];
	};
	const [defaultPoses, actionPoses] = await Promise.all([poseRoot(baseline), poseRoot(id)]);
	for (const stem of ["idle", "jump", "step-a", "step-b", "wave"]) {
		const [before, after] = await Promise.all([
			readFile(join(defaultPoses, `${stem}.png`)),
			readFile(join(actionPoses, `${stem}.png`)),
		]);
		assert.equal(before.equals(after), stem !== "wave", `unexpected generated pose: ${stem}`);
	}
	console.log("Native multi-photo: Wave overrides the default; all unfilled actions reuse the default.");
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
