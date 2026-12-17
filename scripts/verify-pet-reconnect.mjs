import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

if (import.meta.main) throw Error("Import from signed hosted Windows acceptance");
function managed() {
	const path = join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion", "portable", "Coopanion.exe");
	const quoted = path.replaceAll("'", "''");
	const script = `$ErrorActionPreference='Stop'; $items=@(Get-CimInstance Win32_Process -Filter "Name='Coopanion.exe'" | Where-Object {$_.ExecutablePath -eq '${quoted}' -and $_.CommandLine -match '(^|[ ])--pet-host([ ]|$)'} | Sort-Object ProcessId | ForEach-Object { "$($_.ProcessId)$($_.CreationDate.ToUniversalTime().ToString('o'))" }); ConvertTo-Json -InputObject $items -Compress`;
	return JSON.parse(
		execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8", windowsHide: true }),
	);
}

/** Isolated fresh candidate only; this is a genuine WebView navigation, not mocked events. */
export async function verifyPetReconnect({ view, getView, invoke, waitFor, sleep }) {
	assert.equal(process.env.GITHUB_ACTIONS, "true");
	assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
	assert.equal(process.platform, "win32");
	let last = view;
	let next = null;
	const send = (action, data = {}) => invoke(last, "coopanion_control", { action, data });
	const hasDock = () => last.evalCode("Boolean(document.querySelector('[data-pet-native-target]'))");
	const stages = {};
	const snapshot = () => send("state");
	try {
		const original = await waitFor(async () => {
			const p = managed();
			return p.length === 1 && p;
		}, "exactly one verified managed native host");
		const checkRunning = async (hidden, label) => {
			const state = await waitFor(
				async () => {
					const s = await snapshot();
					return s?.nativeDock && s.docked && s.hidden === hidden && (await hasDock()) === !hidden && s;
				},
				label,
				30000,
			);
			assert.deepEqual(managed(), original, "reconnect changed the single managed native process identity");
			return { ...(state.figure ? { figure: state.figure } : {}), hidden: state.hidden, docked: state.docked };
		};
		stages.initial = await checkRunning(false, "first real dock ready");
		// Exercise the currently connected start command twice without replacing the child.
		await Promise.all([send("start"), send("start")]);
		stages.duplicateStart = await checkRunning(false, "concurrent start calls preserve the current worker");
		async function reload() {
			await last.evalCode("window.petQaReloadMarker=true; setTimeout(()=>location.reload(),50); true");
			await sleep(400);
			const reloaded = await waitFor(
				async () => {
					const fresh = await getView("island");
					if (!fresh) return;
					try {
						if (!(await fresh.evalCode("!window.petQaReloadMarker && document.readyState === 'complete'"))) {
							fresh.close();
							return;
						}
						return fresh;
					} catch {
						fresh.close();
					}
				},
				"reloaded Island WebView",
				30000,
			);
			next?.close();
			last = next = reloaded;
		}
		await reload();
		stages.reload = await checkRunning(false, "docked Wolf reappears after reload without a manual reconnect");
		await send("visibility", { mode: "hide" });
		stages.hide = await checkRunning(true, "hide finishes before reload");
		await reload();
		stages.hiddenReload = await checkRunning(true, "reload keeps the explicitly hidden pet hidden");
		await send("visibility", { mode: "show" });
		stages.restore = await checkRunning(false, "same Wolf restores when shown");
		assert.equal(stages.initial.figure, stages.restore.figure);
		await writeFile("pet-reconnect-host.json", JSON.stringify(stages));
		console.log("Reconnected same native Coopanion after Island WebView reload, including hidden-state restore");
	} finally {
		next?.close();
	}
}
