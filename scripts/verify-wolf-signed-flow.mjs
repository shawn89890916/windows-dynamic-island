import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Only the authenticated, unmodified signed-host path. Never include IPC payloads in logs.
export async function checkVisibility({ view, settings, invoke, readPair, waitFor, sleep }, docked) {
	assert.equal(process.env.GITHUB_ACTIONS, "true");
	assert.equal(process.env.RUNNER_OS, "Windows");
	if (docked) await proveWolf(view, settings, waitFor, readPair);
	const control = (action, data) => invoke(view, "coopanion_control", { action, data });
	const stateMatches = (hidden) =>
		view.evalCode(
			"(()=>{const s=window.islandQaActualNativeState;return !!s&&s.experienceV1===true&&s.hidden===" +
				String(hidden) +
				"&&s.docked===" +
				String(docked) +
				"})()",
		);
	await waitFor(() => stateMatches(false), "current V1 host placement", 12500);
	await assert.rejects(
		control("preview", {
			source: "dynamic-island",
			word: "start",
			motion: "high",
		}),
	);
	await assert.rejects(control("visibility", { mode: "hide", extra: true }));
	await control("visibility", { mode: "hide" });
	await waitFor(async () => (await stateMatches(true)) && !(await readPair()), "hide clears the pet target", 12500);
	await control("event", {
		source: "dynamic-island",
		event: "hydration.due",
		motion: "high",
	});
	await sleep(850);
	assert(await stateMatches(true), "reminders do not unhide the pet");
	assert.equal(await readPair(), null);
	await waitFor(
		() =>
			settings.evalCode(
				'(()=>{const b=[...document.querySelectorAll("button")].find(b=>/^(Show pet|显示桌宠)$/.test(b.textContent.trim())&&!b.disabled);if(!b)return false;b.click();return true;})()',
			),
		"real settings recovery action",
		12500,
	);
	await waitFor(
		async () => {
			const p = await readPair();
			return p && p.away === !docked && p.y < 0.5 && (!docked || p.paint) && (await stateMatches(false));
		},
		"restored prior placement, correct bottom alignment",
		15000,
	);
	await sleep(800);
	console.log(
		"Signed host: hidden reminder suppression and Settings recovery verified:",
		docked ? "docked" : "desktop",
	);
}
// Select the authentic new figure through the disposable, signed runner's private pet API.
async function proveWolf(view, settings, waitFor, readPair) {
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
	assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), "exactly one isolated application pet origin");
	const figures = await (await fetch(`${origin}/api/figures`, { redirect: "error" })).json();
	assert(figures.some((f) => f.id === "ruian-wolf"));
	const selection = await fetch(`${origin}/api/skin`, {
		method: "POST",
		redirect: "error",
		headers: { Origin: origin, "Content-Type": "application/json" },
		body: JSON.stringify({ skin: { figure: "ruian-wolf", scheme: "default" } }),
	});
	assert(selection.ok, "built-in wardrobe selection");
	await waitFor(
		() => view.evalCode('window.islandQaActualNativeState?.figure === "ruian-wolf"'),
		"real wardrobe reports Wolf",
		15000,
	);
	await waitFor(
		() =>
			settings.evalCode(
				'(()=>{const s=[...document.querySelectorAll("details select")].find(s=>s.querySelector("option[value=wolf-focus]"));if(!s)return false;const d=s.closest("details");if(!d.open)d.querySelector("summary").click();s.value="wolf-focus";s.dispatchEvent(new Event("change",{bubbles:true}));return d.open && s.options.length>37 && s.querySelectorAll("optgroup").length===4;})()',
			),
		"four groups of real preview actions",
		15000,
	);
	await view.evalCode("window.islandQaActualNativeState=null; true");
	assert(
		await settings.evalCode(
			'(()=>{const d=[...document.querySelectorAll("details[open]")].find(d=>d.querySelector("select")?.value==="wolf-focus");const b=d?.querySelector("button");if(!b||b.disabled||!/^(播放|Play)$/.test(b.textContent.trim()))return false;b.click();return true;})()',
		),
	);
	await waitFor(
		() =>
			view.evalCode(
				'window.islandQaActualNativeState?.figure === "ruian-wolf" && window.islandQaActualNativeState?.docked===true',
			),
		"native Wolf callback after Settings Play",
		12500,
	);
	await waitFor(
		async () => {
			const p = await readPair();
			return p && !p.away && p.paint && p.y < 0.5;
		},
		"docked Wolf target paint",
		12000,
	);
	console.log("Signed build: original skin selection and Settings Play reported by docked Wolf");
}
