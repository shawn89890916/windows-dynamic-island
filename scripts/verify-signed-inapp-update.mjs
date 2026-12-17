import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:https";
import { basename, dirname, join } from "node:path";

const { env } = process;
assert.equal(env.GITHUB_ACTIONS, "true");
assert.equal(env.RUNNER_ENVIRONMENT, "github-hosted");
const [exe, pfx, release, expected] = process.argv.slice(2);
assert(/^\d+\.\d+\.\d+$/.test(expected));
const manifest = JSON.parse(await readFile(join(release, "latest.json"), "utf8"));
assert.equal(manifest.version, expected);
const platform = manifest.platforms["windows-x86_64"];
const installerName = `Dynamic.Island_${expected}_x64-setup.exe`;
assert.equal(basename(new URL(platform.url).pathname), installerName);
const installer = await readFile(join(release, installerName));
assert.equal(platform.signature.trim(), (await readFile(join(release, `${installerName}.sig`), "utf8")).trim());
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const prior = hash(await readFile(exe));
const next = await readFile(join(release, "host-sha256.txt"), "utf8");
const requests = [];
let serveTamperedBytes = true;
const server = createServer({ pfx: await readFile(pfx), passphrase: env.ISLAND_QA_TLS_PASSWORD }, (req, res) => {
	requests.push(req.url);
	if (req.url === "/latest.json") {
		res.setHeader("Content-Type", "application/json");
		const feed = { ...platform, url: `https://localhost:45167/${installerName}` };
		res.end(JSON.stringify({ ...manifest, platforms: { "windows-x86_64": feed, "windows-x86_64-nsis": feed } }));
	} else if (req.url === `/${installerName}`) {
		res.setHeader("Content-Type", "application/octet-stream");
		res.setHeader("Content-Length", installer.length);
		if (serveTamperedBytes) {
			const negative = Buffer.from(installer);
			negative[negative.length - 1] ^= 1;
			res.end(negative);
		} else res.end(installer);
	} else {
		res.statusCode = 404;
		res.end();
	}
});
server.listen(45167, "127.0.0.1");
await once(server, "listening");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, label, ms = 30000) {
	let detail;
	for (let stop = Date.now() + ms; Date.now() < stop; ) {
		try {
			const v = await fn();
			if (v) return v;
		} catch (e) {
			detail = e.message;
		}
		await sleep(220);
	}
	throw Error(`Timed out: ${label}${detail ? ` (${detail})` : ""}`);
}
async function getView() {
	const pages = await (await fetch("http://127.0.0.1:48357/json/list", { signal: AbortSignal.timeout(1000) })).json();
	for (const page of pages) {
		if (page.type !== "page") continue;
		const ws = new WebSocket(page.webSocketDebuggerUrl);
		await once(ws, "open");
		let id = 0;
		const awaiting = new Map();
		ws.onmessage = ({ data }) => {
			const d = JSON.parse(data);
			awaiting.get(d.id)?.(d);
			awaiting.delete(d.id);
		};
		const run = (expression) =>
			new Promise((resolve, reject) => {
				const n = ++id;
				const delay = setTimeout(() => {
					awaiting.delete(n);
					reject(Error("CDP timeout"));
				}, 6000);
				awaiting.set(n, (r) => {
					clearTimeout(delay);
					if (r.error || r.result?.exceptionDetails) reject(Error("WebView evaluation failed"));
					else resolve(r.result.result.value);
				});
				ws.send(
					JSON.stringify({
						id: n,
						method: "Runtime.evaluate",
						params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
					}),
				);
			});
		if (await run('Boolean(document.querySelector("[data-island-surface]"))').catch(() => false))
			return { run, close: () => ws.close() };
		ws.close();
	}
}
const invoke = (v, n, args = {}) =>
	v.run(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(n)},${JSON.stringify(args)})`);
const state = (v) => invoke(v, "coopanion_control", { action: "state", data: {} });
function processes() {
	return JSON.parse(
		execFileSync(
			"powershell.exe",
			[
				"-NoProfile",
				"-Command",
				`
$root = Join-Path $env:LOCALAPPDATA 'com.heyyczer.dynamicisland/coopanion/portable'
$app = $env:ISLAND_QA_EXE
@{ host = @(Get-CimInstance Win32_Process -Filter "Name='dynamic-island.exe'" | Where-Object ExecutablePath -eq $app | ForEach-Object ProcessId); pet = @(Get-CimInstance Win32_Process -Filter "Name='Coopanion.exe'" | Where-Object { $_.ExecutablePath -eq (Join-Path $root 'Coopanion.exe') -and $_.CommandLine -match '--pet-host' } | ForEach-Object ProcessId) } | ConvertTo-Json -Compress
`,
			],
			{ encoding: "utf8", windowsHide: true },
		),
	);
}
function started(pid) {
	const v = execFileSync(
		"powershell.exe",
		[
			"-NoProfile",
			"-Command",
			`(Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`,
		],
		{ encoding: "utf8", windowsHide: true },
	);
	const t = Date.parse(v.trim());
	assert(Number.isFinite(t));
	return t;
}
const child = spawn(exe, [], {
	cwd: dirname(exe),
	windowsHide: true,
	stdio: "ignore",
	env: {
		...env,
		ISLAND_QA_TLS_PASSWORD: "",
		WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-address=127.0.0.1 --remote-debugging-port=48357",
	},
});
let view;
let monitor;
const startedProcesses = [];
try {
	view = await waitFor(getView, "instrumented predecessor WebView");
	await waitFor(
		async () => {
			const q = await state(view);
			return q?.nativeDock && q.figure === "ruian-wolf" && !q.hidden;
		},
		"pre-update active native Pet",
		300000,
	);
	const before = processes();
	assert.deepEqual(before.host, [child.pid]);
	const originalStarted = started(child.pid);
	assert.equal(before.pet.length, 1);
	const records = await invoke(view, "get_settings");
	await assert.rejects(invoke(view, "check_update"), "the real updater must reject the modified installer");
	assert(requests.includes(`/${installerName}`), "negative check actually fetched installer");
	assert.equal(await invoke(view, "ready_update"), null);
	console.log("Confirmed Tauri fetched and refused tampered installer; no pending update");
	serveTamperedBytes = false;
	requests.length = 0;
	assert.equal(await invoke(view, "check_update"), expected);
	assert.equal(await invoke(view, "ready_update"), expected);
	assert(
		requests.includes("/latest.json") && requests.includes(`/${installerName}`),
		"feed AND signed installer actually received",
	);
	monitor = spawn("powershell.exe", ["-NoProfile", "-File", "scripts/island-relaunch-diagnostic.ps1", expected], {
		windowsHide: true,
		stdio: ["ignore", "pipe", "inherit"],
	});
	await new Promise((resolve, reject) => {
		let pendingLine = "";
		const timeout = setTimeout(() => reject(Error("Scoped installer observer did not start")), 20000);
		monitor.stdout.on("data", (bytes) => {
			pendingLine += bytes.toString("utf8");
			const lines = pendingLine.split(/\r?\n/);
			pendingLine = lines.pop() ?? "";
			for (const line of lines) {
				console.log(line);
				if (line.startsWith("Scoped process ")) startedProcesses.push(JSON.parse(line.slice("Scoped process ".length)));
				if (line.startsWith("ISLAND_WATCH_READY")) {
					clearTimeout(timeout);
					resolve();
				}
			}
		});
	});
	const gone = once(child, "exit");
	void invoke(view, "install_update").catch(() => {});
	const outgoing = await Promise.race([
		gone,
		sleep(35000).then(() => {
			throw Error("Old host did not exit through real updater");
		}),
	]);
	console.log("Prior host exited after verified update install request", JSON.stringify(outgoing));
	view.close();
	view = null;
	await waitFor(
		async () => hash(await readFile(exe)) === next.trim(),
		"installer placed exact final executable",
		90000,
	).catch(async (e) => {
		const actual = await readFile(exe).then(hash, () => null);
		console.log(
			"Default per-user applied host",
			JSON.stringify({ actual, retainedPredecessor: actual === prior, path: exe }),
		);
		const info = execFileSync(
			"powershell.exe",
			[
				"-NoProfile",
				"-Command",
				'$old=$env:ISLAND_QA_EXE; foreach ($item in @($old,(Join-Path $env:LOCALAPPDATA "Programs/Dynamic Island/dynamic-island.exe"),(Join-Path $env:ProgramFiles "Dynamic Island/dynamic-island.exe"))) { if (Test-Path -LiteralPath $item) { [PSCustomObject]@{ version=(Get-Item -LiteralPath $item).VersionInfo.ProductVersion; sha=(Get-FileHash -LiteralPath $item).Hash; path=$item } | ConvertTo-Json -Compress } }',
			],
			{ encoding: "utf8", windowsHide: true },
		);
		console.log(info.trim());
		throw e;
	});
	assert.notEqual(prior, next.trim());
	const after = await waitFor(
		() => {
			const observed = processes();
			return observed.host.length === 1 && observed.host[0] !== child.pid && observed;
		},
		"installer automatically relaunched the exact new on-disk host before any debugger lookup",
		75000,
	).catch(async (originalError) => {
		try {
			console.log(
				"Automatic relaunch failed. CONTROL ONLY: same sealed NSIS with documented flags; success does not pass updater QA.",
			);
			const controlInstaller = join(release, installerName);
			assert.equal(hash(await readFile(controlInstaller)), hash(installer));
			const baseline = processes();
			const control = spawn(
				"powershell.exe",
				[
					"-NoProfile",
					"-Command",
					'$ErrorActionPreference = "Stop"; $p = Start-Process -FilePath $env:ISLAND_QA_CONTROL_NSIS -ArgumentList "/S /UPDATE /R /ARGS" -PassThru; if(!$p.WaitForExit(45000)) { throw "Direct control installer exceeded its bounded completion time" }; Write-Output "Direct control installer exit $($p.ExitCode)"; exit $p.ExitCode',
				],
				{
					windowsHide: true,
					stdio: ["ignore", "inherit", "inherit"],
					env: { ...env, ISLAND_QA_CONTROL_NSIS: controlInstaller },
				},
			);
			const stableControl = await waitFor(
				() => processes().host.find((pid) => !baseline.host.includes(pid)),
				"same signed NSIS launched a host in direct control",
				45000,
			).catch(() => null);
			console.log("Direct control relaunched host PID (null = no host)", stableControl);
			if (control.exitCode === null) await Promise.race([once(control, "exit"), sleep(5000)]);
		} catch (controlError) {
			console.log("Direct control failed", controlError.message);
		}
		throw originalError;
	});

	for (const [label, match] of [
		["predecessor", (p) => p.pid === child.pid && p.approvedHostPath],
		[
			"actual updater installer",
			(p) =>
				p.name.endsWith("-installer.exe") && p.parentPid === child.pid && p.quiet && p.update && p.restart && p.args,
		],
		["restarted host", (p) => p.pid === after.host[0] && p.approvedHostPath],
	]) {
		const p = await waitFor(() => startedProcesses.find(match), label + " process telemetry", 12000);
		assert.equal(p.elevation, "not elevated", label + " standard token");
		assert.equal(p.sameOwner, true, label + " same isolated user");
		assert.equal(p.session, Number(env.ISLAND_QA_EXPECT_SESSION), label + " same interactive session");
	}
	console.log(
		"Live predecessor, updater installer and relaunched host all use the same standard account and interactive session.",
	);

	const relaunchedAt = started(after.host[0]);
	assert(relaunchedAt > originalStarted);
	console.log(
		"Actual new auto-relaunched host PID and creation time",
		after.host[0],
		new Date(relaunchedAt).toISOString(),
	);
	const profile = join(env.APPDATA, "com.heyyczer.dynamicisland");
	await waitFor(
		async () => (await readFile(join(profile, "update-last-launched"), "utf8")).trim() === expected,
		"relaunched app wrote its versioned marker",
		45000,
	);
	const native = await waitFor(
		() => {
			const observed = processes();
			assert(observed.host.length <= 1 && observed.pet.length <= 1, "duplicate host/managed Pet detected");
			if (observed.host[0] !== after.host[0] || observed.pet.length !== 1 || observed.pet[0] === before.pet[0])
				return false;
			return (
				execFileSync("powershell.exe", ["-NoProfile", "-File", "scripts/verify-pet-hwnd.ps1"], {
					encoding: "utf8",
					windowsHide: true,
				}).trim() && observed
			);
		},
		"new managed Pet recovered with an actual native window",
		60000,
	);
	const loyalty = JSON.parse(await readFile(join(profile, "settings.json"), "utf8"));
	assert.equal(loyalty["test.upgrade.sentinel"], "keep");
	assert.deepEqual(loyalty["plugins.installed"], records["plugins.installed"]);
	const saved = JSON.parse(
		await readFile(
			join(env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion", "profile", "companion", "config.json"),
			"utf8",
		),
	);
	assert.equal(saved.worlds["desktop-pet"].skin.figure, "ruian-wolf");
	console.log(
		"New native host and pet PID, visible native HWND, unchanged plugin/skin, exact update marker",
		JSON.stringify(native),
	);
	view = await waitFor(getView, "optional restarted WebView debugger", 15000).catch(() => null);
	if (view) {
		await waitFor(
			async () => {
				const q = await state(view);
				return q?.nativeDock && q.figure === "ruian-wolf" && !q.hidden;
			},
			"recovered native Pet confirmed by host authenticated state",
			20000,
		);
	} else {
		console.log("Relaunch did not expose CDP; independently verified exact host, native Pet and retained profile.");
	}

	console.log("Verified Tauri HTTPS download, signer, installer-driven relaunch, and one recovered native Pet");
} finally {
	monitor?.kill();
	if (view) {
		try {
			await invoke(view, "coopanion_control", { action: "stop", data: {} });
		} catch {}
		try {
			view.close();
		} catch {}
	}
	for (const pid of processes().host) {
		try {
			execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
		} catch {}
	}
	server.close();
}
