import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import http from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(path.join(process.env.ISLAND_QA_PLAYWRIGHT, "package.json"))("playwright-core");
const evidence = path.resolve("island-qa-evidence");
const exe = process.env.ISLAND_QA_EXE;
const port = 9229;
assert.ok(exe);
await mkdir(evidence, { recursive: true });
const packageBytes = await readFile("plugins/dist/com.island.timer-1.1.10.island-plugin.json");
const { manifest } = JSON.parse(packageBytes);
assert.equal(manifest.id,"com.island.timer");
const config = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
await mkdir(config, { recursive: true });
await writeFile(
	path.join(config, "settings.json"),
	JSON.stringify({
		"app.language": "en",
		"app.automaticUpdates": false,
		"appearance.style": "dynamic",
		"island.taskCount": 3,
		"island.mainTaskCount": 1,
		"island.topMargin": 10,
		"island.swipeToHide": true,
		"island.hideInFullscreen": false,
		"island.expandOnHover": false,
		"island.switchPanelsOnHover": false,
		"island.pinnedAlways": ["hydration"],
		"module.hydration.enabled": false,
		"hydration.autoStart": true,
		"hydration.showBubble": true,
		"hydration.limitHours": true,
		"hydration.reminderStart": "07:30",
		"hydration.reminderEnd": "19:30",
		"hydration.intervalMinutes": 1,
		"clock.windowsTimer": true,
		"music.autoExpand.label": false,
		"plugins.installed": [],
	}),
);
const env = {
	...process.env,
	WEBVIEW2_USER_DATA_FOLDER: path.join(process.env.RUNNER_TEMP, "island-qa-webview2-data"),
	WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1 --enable-logging`,
	CHROME_LOG_FILE: path.join(evidence, "webview2.log"),
	RUST_BACKTRACE: "1",
};
const log = [];
const failures = [];
async function until(probe, message, ms = 20000) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		try {
			const v = await probe();
			if (v) return v;
		} catch {
			// The window or render process can be between navigations.
		}
		await sleep(180);
	}
	throw new Error(message);
}
let app;
let appOutput = "";
let browser;
async function byLabel(label) {
	return until(async () => {
		for (const context of browser.contexts()) {
			for (const page of context.pages()) {
				const current = await page
					.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label)
					.catch(() => null);
				if (current === label) return page;
			}
		}
		return undefined;
	}, `No packaged Tauri window labeled ${label}`);
}
const invoke = (page, cmd, payload) =>
	page.evaluate(({ cmd, payload }) => window.__TAURI_INTERNALS__.invoke(cmd, payload), { cmd, payload });
const settingsValue = (page, key, value) => invoke(page, "set_setting", { key, value });
const emit = (page, event, payload) => invoke(page, "plugin:event|emit", { event, payload });
const caption = (page, name) => page.getByRole("button", { name, exact: true });
async function openPinnedTab(page, title) {
	const tab = page.locator(`[data-island-surface] button[title^="${title}"]`);
	if (!(await tab.isVisible())) await page.locator("[data-island-surface]").click();
	await tab.waitFor({ state: "visible", timeout: 7000 });
	await tab.click({ timeout: 7000 });
}
async function screenshot(page, name) {
	try {
		if (page) await page.screenshot({ path: path.join(evidence, `${name}.png`), timeout: 5000 });
	} catch (error) {
		log.push(`Screenshot unavailable (${name}): ${String(error)}`);
	}
}
async function check(name, operation, page) {
	try {
		const details = await operation();
		log.push(`PASS ${name}: ${JSON.stringify(details)}`);
	} catch (error) {
		failures.push(`${name}: ${String(error)}`);
		if (page) {
			const state = await invoke(page, "diagnostics_snapshot", {}).then(({ island }) => island).catch(String);
			const viewport = await page.evaluate(() => {
				const box = document.querySelector("[data-island-surface]")?.getBoundingClientRect();
				return { width: window.innerWidth, height: window.innerHeight, rect: box?.toJSON() };
			}).catch(String);
			log.push(`STATE ${name}: ${JSON.stringify({ state, viewport })}`);
			await screenshot(page, `failure-${name}`);
		}
	}
}
try {
	const prelaunch = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
		'$ErrorActionPreference = "Stop"; $copies = @(Get-Process | Where-Object { $_.Path -eq $env:ISLAND_QA_EXE }); foreach ($copy in $copies) { Stop-Process -InputObject $copy -Force; if (!$copy.WaitForExit(5000)) { throw "Installed process did not exit" } }; exit 0'
	], { encoding: "utf8" });
	assert.equal(prelaunch.status, 0, prelaunch.error?.message || prelaunch.stderr || "Cannot stop an installer-started copy");
	app = spawn(exe, [], { env, cwd: path.dirname(exe), stdio: ["ignore", "pipe", "pipe"] });
	app.stdout.on("data", (chunk) => { appOutput += chunk; });
	app.stderr.on("data", (chunk) => { appOutput += chunk; });
	app.on("exit", (code, signal) => { appOutput += `\nApp exit: ${code} ${signal ?? ""}\n`; });
	app.on("error", (err) => failures.push(String(err)));
	await until(() => new Promise((resolve) => {
		if (app.exitCode !== null || app.signalCode !== null) return resolve(false);
		const request = http.get({ hostname: "127.0.0.1", port, path: "/json/version", timeout: 1000 }, (response) => {
			response.resume();
			resolve(response.statusCode === 200);
		});
		request.on("error", () => resolve(false));
		request.on("timeout", () => { request.destroy(); resolve(false); });
	}), "WebView2 CDP endpoint unavailable after isolated startup", 75000);
	browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 20000 });
	const island = await byLabel("island");
	await island.locator("[data-island-surface]").waitFor({ state: "visible" });
	assert.equal((await invoke(island, "get_settings", {}))["island.hideInFullscreen"], false);
	await until(async () => {
		const { island: state } = await invoke(island, "diagnostics_snapshot", {});
		return state && state.mode !== "hidden";
	}, "Fixture island did not leave fullscreen-hidden mode");

	await check("installed-playback-layouts", async () => {
		await island.evaluate(() => {
			const now = Date.now();
			localStorage.setItem("island_timer_state", JSON.stringify({timers:[{
				id:"qa-timer", name:"", mode:"countdown", durationSeconds:35, remainingSeconds:35, startedAt:now,
				endAt:now+35000,running:true,completed:false,hasStarted:true,lastCompletedAt:null
			}], selectedId:"qa-timer", reminderQueue:[]}));
		});
		await invoke(island, "open_settings", {});
		const settings = await byLabel("settings"), before=(await invoke(settings,"get_settings",{}))["plugins.installed"]??[];
		const imported=await invoke(settings,"plugin_import",{content:packageBytes.toString("utf8")});
		assert.equal(imported.manifest.version,"1.1.10");
		assert.equal(imported.sha256,createHash("sha256").update(packageBytes).digest("hex"));
		await invoke(settings,"plugin_save_settings",{expected:before,plugins:[...before,{
			manifest:imported.manifest,packageSha256:imported.sha256,source:"local",enabled:true,installedAt:Date.now(),
			customSettings:{soundEnabled:false,notificationEnabled:false}
		}]});
		await island.locator('script[data-plugin="com.island.timer"]').waitFor({state:"attached",timeout:12000});
		await emit(island,"island://toggle-module","com.island.timer");
		const timer = island.locator("[data-live-countdown]"), readout=timer.locator("[data-countdown-readout]");
		await timer.waitFor({state:"visible",timeout:12000});
		assert.match(await readout.getAttribute("aria-label"),/^0:\d{2}$/);
		await screenshot(island,"timer-installed");
		await timer.locator("button").first().click();
		const paused=await readout.getAttribute("aria-label");await sleep(1150);
		assert.equal(await readout.getAttribute("aria-label"),paused);
		await timer.locator("button").nth(1).press("Enter");
		await island.locator("[data-timer-panel=idle]").waitFor();
		assert.equal(await island.evaluate(()=>JSON.parse(localStorage.getItem("island_timer_state")).timers[0].hasStarted),false);
		// Stop returns the timer to its ready panel; it does not collapse the island.
		// Close the Timer explicitly before expecting a compact Music card.
		await emit(island,"island://toggle-module","com.island.timer");
		await island.locator("[data-timer-panel=idle]").waitFor({state:"detached",timeout:8000});
		const music={available:true,playing:true,title:"Windows playback acceptance",artist:"Test artist",album:"",appId:"qa",appName:"Test player",positionMs:75000,positionAt:Date.now(),durationMs:95000,thumbnail:null,canNext:true,canPrevious:true,youtubeId:null,volume:{muted:false,level:0.5},appVolume:null,appIcon:null,appDevice:null};
		await emit(island,"provider://update",{id:"music",data:music});
		const compact=island.locator("[data-music-compact]");
		await compact.waitFor({state:"visible",timeout:10000});
		// The native hover watchdog reads the real Windows cursor, not Playwright's
		// synthetic pointer. Open with the pointer inside as an ordinary user would.
		const bounds=await compact.boundingBox();
		assert.ok(bounds, "Music compact region not found");
		const x=Math.round(bounds.x+bounds.width/2), y=Math.round(bounds.y+bounds.height/2);
		const pointer=spawnSync("pwsh",["-NoProfile","-Command",`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = [System.Drawing.Point]::new(${x}, ${y})`],{encoding:"utf8",timeout:5000});
		assert.equal(pointer.status,0,pointer.error?.message||pointer.stderr);
		await compact.click();
		// The generic island click expands the shell but may restore a different tab.
		// Select Music from the actual toolbar before exercising its controls.
		await openPinnedTab(island,"Music");
		const full=island.locator("[data-music-full]");
		await full.waitFor({state:"visible",timeout:12000});
		await sleep(350);
		const geometry=await island.evaluate(()=>{
			const box=s=>document.querySelector(s).getBoundingClientRect();
			const track=box("[data-music-track]"), seek=box("[data-music-seek]"), row=box("[data-music-transport]");
			const controls=box("[data-music-controls]"), output=box("[data-music-output]");
			return {tracksBeforeSeek:track.bottom<seek.top,seekBeforeControl:seek.bottom<row.top,
				centering:Math.abs((controls.x+controls.width/2)-(row.x+row.width/2)),outputOnRight:output.left>controls.right};
		});
		assert.ok(geometry.tracksBeforeSeek&&geometry.seekBeforeControl&&geometry.centering<1&&geometry.outputOnRight,JSON.stringify(geometry));
		await screenshot(island,"music-installed");
		await island.getByRole("button",{name:"Playback output"}).click();
		const sound=island.getByRole("button",{name:"Windows sound settings"});
		await sound.waitFor({state:"visible",timeout:5000});
		await screenshot(island,"music-output");
		await sound.click();
		await until(()=>{
			const r=spawnSync("pwsh",["-NoProfile","-Command","if (Get-Process SystemSettings -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"],{encoding:"utf8",timeout:3000});
			return r.status===0;
		},"Windows sound settings process did not open",15000);
		return {timerPackageSha256:imported.sha256,timerPausedAndReset:true,seededMusicProvider:true,geometry,soundSettings:true};
	}, island);

} catch (error) {
	failures.push(String(error));
} finally {
	const status = spawnSync("pwsh", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('dynamic-island.exe','msedgewebview2.exe') } | Select-Object Name,ProcessId,ParentProcessId,@{Name='HasExpectedPort';Expression={ $_.CommandLine -like '*--remote-debugging-port=${port}*' }} | Format-Table | Out-String`], { encoding: "utf8" });
	const diagnostics = `App PID: ${app?.pid}; exit: ${app?.exitCode}; signal: ${app?.signalCode}\n${appOutput}\n${status.stdout ?? ""}\n${status.stderr ?? ""}`;
	await writeFile(path.join(evidence, "startup-diagnostics.txt"), diagnostics);
	if (failures.length) console.log(diagnostics);
	await writeFile(path.join(evidence, "result.txt"), [...log, ...failures.map((f) => `FAIL ${f}`)].join("\n"));
	// Persist and flush real test results before attempting bounded CDP cleanup.
	await new Promise((resolve) => process.stdout.write([...log, ...failures].join("\n") + "\n", resolve));
	if (browser) await Promise.race([browser.close().catch(() => {}), sleep(3500)]);
	if (app?.exitCode === null) app.kill();
	app?.stdout?.destroy();
	app?.stderr?.destroy();
	app?.unref();
}
process.exit(failures.length ? 1 : 0);





