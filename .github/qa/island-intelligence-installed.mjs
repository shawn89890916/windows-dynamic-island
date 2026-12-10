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
const seed = process.env.ISLAND_QA_SEED === "1";
const baseline = process.env.ISLAND_QA_BASELINE;
assert.ok(baseline === "0.9.27" || baseline === "0.9.28");
const packageBytes = await readFile(seed ? process.env.ISLAND_QA_OLD_PLUGIN : "plugins/dist/com.island.island-intelligence-1.0.3.island-plugin.json");
if (seed) assert.equal(createHash("sha256").update(packageBytes).digest("hex"), "7fc71e15304e69ab20a9df7b3b19454d91c3066680402c422ea70ccd5ebbcb21");
const { manifest } = JSON.parse(packageBytes);
assert.ok(manifest);
const config = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
await mkdir(config, { recursive: true });
if (seed) await writeFile(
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

	await check(seed ? `baseline-${baseline}` : `upgrade-${baseline}-to-0.9.29-spotlight`, async () => {
		await invoke(island, "open_settings", {});
		const settings = await byLabel("settings");
		const previous = (await invoke(settings, "get_settings", {}))["plugins.installed"] ?? [];
		const prior = previous.find((entry) => entry.manifest.id === "com.island.island-intelligence");
		let imported;
		if (!seed) {
			assert.equal(prior?.manifest.version, "1.0.2", "Old installed plugin survives host replacement");
			assert.equal(prior?.packageSha256, "7fc71e15304e69ab20a9df7b3b19454d91c3066680402c422ea70ccd5ebbcb21");
			assert.equal(prior?.customSettings.deepseekChatModel, "qa-preserved-model", "Old model survives host replacement");
			assert.equal(prior?.customSettings.provider, "deepseek");
			imported = await invoke(settings, "plugin_import", { content: packageBytes.toString("utf8") });
		assert.equal(imported.manifest.id, "com.island.island-intelligence");
		assert.equal(imported.manifest.version, "1.0.3");
		assert.equal(imported.sha256, createHash("sha256").update(packageBytes).digest("hex"));
		await invoke(settings, "plugin_save_settings", { expected: previous, plugins: [
			...previous.filter((entry) => entry !== prior), { ...prior, manifest: imported.manifest, packageSha256: imported.sha256 }
			] });
		} else {
			const priorPackage = await invoke(settings, "plugin_import", { content: packageBytes.toString("utf8") });
			assert.equal(priorPackage.manifest.version, "1.0.2");
			await invoke(settings, "plugin_save_settings", { expected: previous, plugins: [
				...previous, { manifest: priorPackage.manifest, packageSha256: priorPackage.sha256, enabled: true, source: "local",
					installedAt: Date.now(), customSettings: { enabled: true, animationStyle: "orb", provider: "deepseek", deepseekChatModel: "qa-preserved-model" } }
			] });
			await until(async () => (await invoke(settings, "get_settings", {}))["plugins.installed"]?.some((entry) => entry.packageSha256 === priorPackage.sha256), "Old configuration did not persist");
			return { seededVersion: "1.0.2", packageSha256: priorPackage.sha256 };
		}

		// Use the operating system, not CDP, to invoke the global shortcut.
		await sleep(850);
		const pressAltI = () => {
			const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command",
				"$shell = New-Object -ComObject WScript.Shell; $shell.SendKeys('%i')"
			], { encoding: "utf8", timeout: 5000 });
			assert.equal(result.status, 0, result.error?.message || result.stderr);
		};
		const notice = island.locator("[data-post-update-notice]");
		await notice.waitFor({ state: "visible", timeout: 7500 });
		assert.match(await notice.textContent(), /0\.9\.29/);
		await screenshot(island, "installed-update-summary");
		await island.evaluate(() => {
			window.__islandQaTextEntryEvents = 0;
			window.addEventListener("island-intelligence-text-entry", () => window.__islandQaTextEntryEvents++);
		});
		pressAltI();
		await until(() => island.evaluate(() => window.__islandQaTextEntryEvents > 0), "ALT+I did not open Intelligence while the update summary was visible", 6000);
		await notice.waitFor({ state: "hidden", timeout: 2500 });
		const surface = island.locator("[data-siri-shared-surface]");
		const integratedCanvas = surface.locator('[data-intelligence-glass="webgl"] canvas');
		await integratedCanvas.waitFor({ state: "visible", timeout: 15000 });
		await until(async () => surface.getByRole("textbox").evaluate((el) => document.activeElement === el && document.hasFocus()), "ALT+I did not focus the native WebView editor");
		await sleep(400);
		assert.ok(await integratedCanvas.evaluate((el) => Math.abs(el.getBoundingClientRect().top - el.closest("[data-island-surface]").getBoundingClientRect().top) <= 1), "Orb starts at the exact top of the island");
		await screenshot(island, "spotlight-orb");
		const field = surface.getByRole("textbox");
		await field.evaluate((el) => el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })));
		await island.keyboard.insertText("中文输入检查");
		await field.evaluate((el) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })));
		assert.equal(await field.inputValue(), "中文输入检查");
		await field.evaluate((el) => el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "中文输入检查" })));
		await island.waitForFunction(() => document.querySelector("[data-siri-shared-surface]")?.style.getPropertyValue("--siri-shape") === "1");
		assert.equal(await island.locator("[data-siri-stage]").getAttribute("data-siri-stage"), "typing");
		assert.equal(await surface.locator("button[type=submit]").count(), 0);
		await screenshot(island, "spotlight-typing");
		pressAltI();
		await surface.waitFor({ state: "hidden", timeout: 10000 });
		const after = await invoke(island, "get_settings", {});
		assert.equal(after["plugins.installed"].find((entry) => entry.manifest.id === imported.manifest.id).customSettings.deepseekChatModel, "qa-preserved-model");
		const options = { style: "orb", intensity: 65, speed: 50, orbSize: 280, display: "current", phase: "listening", reduceMotion: false };
		await invoke(settings, "island_intelligence_show_effect", options);
		const overlay = await byLabel("island-intelligence-overlay-0");
		const glass = overlay.locator('[data-intelligence-glass="webgl"]');
		await glass.waitFor({ state: "visible", timeout: 15000 });
		assert.equal(await glass.getAttribute("data-phase"), "listening");
		const geometry = await glass.boundingBox();
		assert.ok(geometry.width >= 140 && geometry.width <= 281 && geometry.height < geometry.width);
		assert.equal(await glass.evaluate(e => getComputedStyle(e).pointerEvents), "none");
		const canvas = glass.locator("canvas");
		const first = await canvas.screenshot();
		await emit(settings, "island-intelligence://audio-level", .72);
		await sleep(180);
		assert.ok(!first.equals(await canvas.screenshot()), "Native WebView canvas must animate");
		for (const phase of ["thinking", "speaking", "dismissing"]) {
			await emit(settings, "island-intelligence://state", phase);
			await overlay.waitForFunction((value) => document.querySelector("[data-intelligence-glass]")?.dataset.phase === value, phase);
			if (phase !== "dismissing") await screenshot(overlay, "orb-" + phase);
		}
		await invoke(settings, "island_intelligence_stop_effect", {});
		await until(() => overlay.isClosed(), "Native overlay survived stop command");
		await invoke(settings, "island_intelligence_show_effect", { ...options, reduceMotion: true });
		const reduced = await byLabel("island-intelligence-overlay-0");
		const reducedCanvas = reduced.locator('[data-intelligence-glass="webgl"] canvas');
		await reducedCanvas.waitFor({ state: "visible", timeout: 15000 });
		await sleep(150);
		const still = await reducedCanvas.screenshot();
		await emit(settings, "island-intelligence://audio-level", .9);
		await sleep(180);
		assert.ok(still.equals(await reducedCanvas.screenshot()), "Reduced motion must stay still");
		await invoke(settings, "island_intelligence_stop_effect", {});
		await until(() => reduced.isClosed(), "Reduced-motion overlay survived stop command");
		await invoke(settings, "island_intelligence_show_effect", { ...options, style: "edgeGlow" });
		const edge = await byLabel("island-intelligence-overlay-0");
		await edge.locator("canvas").waitFor({ state: "visible", timeout: 15000 });
		assert.equal(await edge.locator("[data-intelligence-glass]").count(), 0);
		await invoke(settings, "island_intelligence_stop_effect", {});
		await until(() => edge.isClosed(), "Edge Glow overlay survived stop command");
		return { packageSha256: imported.sha256, coverUpgrade: true, updateSummaryPassed: true, nativeShortcutWithNotice: true, phaseEvents: true, windowsWebGL: true, reducedMotion: true, edgeGlow: true };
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




