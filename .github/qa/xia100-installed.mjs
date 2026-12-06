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
const content = await readFile("plugins/dist/com.example.island-lap-timer.island-plugin.json", "utf8");
const { manifest } = JSON.parse(content);
assert.ok(manifest);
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
		"island.returnDelay": 30,
		"island.swipeToHide": true,
		"island.hideInFullscreen": false,
		"island.expandOnHover": false,
		"island.switchPanelsOnHover": false,
		"island.pinnedAlways": [],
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

	await check("xia100-local-install-v0820", async () => {
		assert.equal(await invoke(island, "plugin:app|version", {}), "0.8.20");
		await invoke(island, "open_settings", {});
		const settings = await byLabel("settings");
		const previous = (await invoke(settings, "get_settings", {}))["plugins.installed"];
		assert.ok(Array.isArray(previous) && !previous.some((entry) => entry.manifest.id === manifest.id));
		const loaded = await invoke(settings, "plugin_import", { content });
		assert.equal(loaded.manifest.id, manifest.id);
		assert.equal(loaded.manifest.version, "1.0.0");
		assert.equal(loaded.manifest.sdkVersion, 1);
		assert.equal(loaded.sha256.toLowerCase(), createHash("sha256").update(content).digest("hex"));
		await invoke(settings, "plugin_save_settings", { expected: previous, plugins: [...previous, {
			manifest: loaded.manifest, packageSha256: loaded.sha256, source: "local", installedAt: Date.now(),
			enabled: true, customSettings: {},
		}] });
		await settingsValue(settings, "island.pinnedAlways", [manifest.id]);
		await caption(settings, "Close").click();
		await openPinnedTab(island, "Lap Timer");
		const panel = island.locator(".example-lap-timer");
		await panel.getByText("No laps yet", { exact: true }).waitFor({ timeout: 10000 });
		const readout = panel.locator("output");
		assert.equal(await readout.textContent(), "00:00.0");
		await until(async () => {
			const { island: state } = await invoke(island, "diagnostics_snapshot", {});
			return state?.mode === "expanded" && state.animation !== "animating";
		}, "Native expansion did not settle", 8000);
		const layout = () => panel.evaluate((p) => ({
			scrollWidth: p.scrollWidth, clientWidth: p.clientWidth,
			panelWidth: p.getBoundingClientRect().width,
			containerWidth: p.parentElement?.getBoundingClientRect().width,
		}));
		const settled = await layout();
		log.push(`NATIVE_LAYOUT_IDLE ${JSON.stringify(settled)}`);
		await screenshot(island, "01-installed-idle");
		log.push(`PASS native installation: ${loaded.manifest.id} SHA256=${loaded.sha256}`);
		const action = (name) => panel.getByRole("button", { name, exact: true });
		const pressAction = (name) => action(name).press("Enter", { timeout: 7000 });
		await action("Start").click();
		await until(async () => (await readout.textContent()) !== "00:00.0", "Installed counter did not advance");
		await action("Pause").click();
		const val = await readout.textContent();
		await sleep(350);
		assert.equal(await readout.textContent(), val);
		const note = panel.getByRole("textbox", { name: "Optional lap note…" });
		await note.click();
		await note.pressSequentially("first native lap");
		await note.press("Enter");
		await panel.getByText("first native lap", { exact: true }).waitFor({ timeout: 7000 });
		log.push("PASS native Start/Pause, keyboard entry and first lap");
		await note.fill("second native lap");
		await note.press("Enter");
		await action("Remove lap 2").waitFor({ timeout: 7000 });
		await pressAction("Remove lap 1");
		await until(async () => (await action("Remove lap 1").count()) === 0, "Removed lap did not disappear");
		await note.fill("third native lap");
		await note.press("Enter");
		await screenshot(island, "02-installed-lap");
		await action("Remove lap 3").waitFor({ timeout: 7000 });
		assert.equal(await action("Remove lap 2").count(), 1);
		assert.equal(await action("Remove lap 3").count(), 1);
		await pressAction("Reset");
		await panel.getByText("No laps yet", { exact: true }).waitFor({ timeout: 7000 });
		assert.equal(await readout.textContent(), "00:00.0");
		log.push("PASS native install, keyboard submission and lap actions");
		assert.ok(settled.scrollWidth <= settled.clientWidth + 1, `Native settled panel overflow: ${JSON.stringify(settled)}`);
		return { host: "0.8.20", plugin: manifest.id, sdk: 1, hash: loaded.sha256, nativeLocalImport: true, keyboardSubmit: true, startPauseReset: true, uniqueLapsAfterDelete: true, settled };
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
