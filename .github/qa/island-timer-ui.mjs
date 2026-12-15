import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import http from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(path.join(process.env.ISLAND_QA_PLAYWRIGHT, "package.json"))("playwright-core");
const evidence = path.resolve("timer-ui-evidence");
const exe = process.env.ISLAND_QA_EXE;
const port = 9231;
assert.ok(exe, "The locally built Dynamic Island executable is required");
assert.ok(process.env.ISLAND_QA_TIMER_PACKAGE, "The Timer package is required");
await mkdir(evidence, { recursive: true });
const config = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
await mkdir(config, { recursive: true });
await writeFile(
	path.join(config, "settings.json"),
	JSON.stringify({
		"app.language": "en",
		"app.automaticUpdates": false,
		"appearance.style": "windows",
		"appearance.idleClock": false,
		"appearance.tabsPosition": "bottom",
		"appearance.border": "none",
		"appearance.glow": false,
		"island.taskCount": 4,
		"island.mainTaskCount": 2,
		"island.topMargin": -4,
		"island.expandedWidthPercent": 100,
		"island.expandedHeightPercent": 100,
		"island.size.windows.expanded.uniformPercent": 100,
		"island.swipeToHide": false,
		"island.hideInFullscreen": false,
		"island.expandOnHover": false,
		"island.switchPanelsOnHover": false,
		"island.pinnedAlways": ["com.island.timer"],
		"plugins.installed": [],
	}),
);
const env = {
	...process.env,
	WEBVIEW2_USER_DATA_FOLDER: path.join(process.env.RUNNER_TEMP, "island-timer-ui-webview2"),
	WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
};
const log = [];
const failures = [];
let app;
let appOutput = "";
let browser;

async function until(probe, message, ms = 25_000) {
	const deadline = Date.now() + ms;
	while (Date.now() < deadline) {
		try {
			const value = await probe();
			if (value) return value;
		} catch {
			// The WebView can be navigating while the native window initializes.
		}
		await sleep(160);
	}
	throw new Error(message);
}

async function byLabel(label) {
	return until(async () => {
		for (const context of browser.contexts()) {
			for (const page of context.pages()) {
				const current = await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null);
				if (current === label) return page;
			}
		}
		return undefined;
	}, `No Tauri window labeled ${label}`);
}

const invoke = (page, cmd, payload) =>
	page.evaluate(({ cmd, payload }) => window.__TAURI_INTERNALS__.invoke(cmd, payload), { cmd, payload });
const setSetting = (page, key, value) => invoke(page, "set_setting", { key, value });

async function screenshot(page, name) {
	await page.screenshot({ path: path.join(evidence, `${name}.png`), timeout: 10_000 });
}

function webViewProcessInfo() {
	try {
		return execFileSync("powershell.exe", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedgewebview2.exe' } | Select-Object -ExpandProperty CommandLine"], {
			encoding: "utf8",
			timeout: 20_000,
		}).trim().slice(-2_500);
	} catch (error) {
		return `process query failed: ${String(error)}`;
	}
}

function assertInside(parent, child, label) {
	assert.ok(child.left >= parent.left - 1 && child.right <= parent.right + 1, `${label} horizontal overflow`);
	assert.ok(child.top >= parent.top - 1 && child.bottom <= parent.bottom + 1, `${label} vertical overflow`);
}

try {
	app = spawn(exe, [], { env, cwd: path.dirname(exe), stdio: ["ignore", "pipe", "pipe"] });
	app.stdout.on("data", (chunk) => { appOutput += chunk; });
	app.stderr.on("data", (chunk) => { appOutput += chunk; });
	app.on("error", (error) => failures.push(String(error)));
	await until(
		() => new Promise((resolve) => {
			if (app.exitCode !== null || app.signalCode !== null) return resolve(false);
			const request = http.get({ hostname: "127.0.0.1", port, path: "/json/version", timeout: 900 }, (response) => {
				response.resume();
				resolve(response.statusCode === 200);
			});
			request.on("error", () => resolve(false));
			request.on("timeout", () => { request.destroy(); resolve(false); });
		}),
		`WebView2 remote debugging endpoint did not start (app exit code: ${app.exitCode ?? "running"}; output: ${appOutput.slice(-2500) || "no native output"}; WebView2: ${webViewProcessInfo() || "none"})`,
		75_000,
	);
	browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 20_000 });
	const island = await byLabel("island");
	await island.context().grantPermissions(["notifications"]);
	await island.locator("[data-island-surface]").waitFor({ state: "visible" });
	// CDP mouse events alone do not move the native pointer used by the island's hover sensor.
	const point = await island.locator("[data-swipe-surface]").first().evaluate(el => {
		const r=el.getBoundingClientRect();
		return [Math.round((window.screenX+r.x+r.width/2)*devicePixelRatio), Math.round((window.screenY+r.y+r.height/2)*devicePixelRatio)];
	});
	execFileSync("pwsh",["-NoProfile","-Command","Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = [System.Drawing.Point]::new("+point.join(",")+")"]);
	const now = Date.now();
	const timerId = "timer-ui-acceptance";
	await island.evaluate(({ now, timerId }) => localStorage.setItem("island_timer_state", JSON.stringify({
		timers: [{ id: timerId, name: "UI preview", mode: "countdown", durationSeconds: 600, countdownSeconds: 600,
			remainingSeconds: 600, startedAt: null, endAt: null, running: false, completed: false, hasStarted: false,
			lastCompletedAt: null, pausedAt: null, snoozeEndAt: null, reminderSequence: 0 }],
		selectedId: timerId, reminderQueue: [],
	})), { now, timerId });

	await invoke(island, "open_settings", {});
	const settings = await byLabel("settings");
	const packageText = await readFile(process.env.ISLAND_QA_TIMER_PACKAGE, "utf8");
	const imported = await invoke(settings, "plugin_import", { content: packageText });
	assert.equal(imported.manifest.id, "com.island.timer");
	assert.equal(imported.manifest.version, "1.2.7");
	const defaults = Object.fromEntries((imported.manifest.settings ?? []).map((field) => [field.key, field.default]));
	const saved = await invoke(settings, "plugin_save_settings", {
		plugins: [{ manifest: imported.manifest, installedAt: now, enabled: true, customSettings: defaults,
			source: "marketplace", packageSha256: imported.sha256 }],
		expected: [],
	});
	assert.equal(saved[0].enabled, true);
	await invoke(settings, "plugin_load", { id: "com.island.timer" });

	const cdp = await island.context().newCDPSession(island);
	await cdp.send("Emulation.setTouchEmulationEnabled", {enabled:true,maxTouchPoints:1});
	const tap = async locator => {
		await locator.waitFor({state:"visible"});
		const box = await locator.boundingBox();
		await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
		await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
	};
	await tap(island.locator("[data-swipe-surface]").first());
	const timerTab = island.getByRole("button", { name: /^(Island Timer|\u7075\u52a8\u8ba1\u65f6\u5668|\u8ba1\u65f6\u5668)$/ });
	await timerTab.waitFor({ state: "visible" });
	await sleep(450);
	await tap(timerTab);
	const setup = island.locator("[data-timer-setup-card]");
	await setup.waitFor({ state: "visible" });
	await sleep(400);
	await tap(setup.locator("[data-timer-presets] button").nth(2));
	await sleep(350);
	const setupState = await island.evaluate(() => {
		const rect = (element) => {
			const box = element.getBoundingClientRect();
			return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height, cx: box.left + box.width / 2, cy: box.top + box.height / 2 };
		};
		const shell = document.querySelector("[data-swipe-surface]");
		const card = document.querySelector("[data-timer-setup-card]");
		const wheel = card?.querySelector("[data-timer-wheel-group]");
		const presets = card?.querySelector("[data-timer-presets]");
		const mode = document.querySelector("[data-timer-mode-row]");
		const children = card ? [...card.children] : [];
		if (!shell || !card || !wheel || !presets || !mode || children.length !== 2) throw Error("Timer layout missing "+JSON.stringify({shell:!!shell,card:!!card,wheel:!!wheel,presets:!!presets,mode:!!mode,count:children.length,text:document.body.innerText.slice(0,250)}));
		return { shell: rect(shell), card: rect(card), wheel: rect(wheel), presets: rect(presets), mode: rect(mode), columns: children.map(rect),
			wheelInputs: card.querySelectorAll('[data-timer-wheel] input[role="spinbutton"]').length,
			presetCount: presets.querySelectorAll("button").length,
			modeSegments: mode.querySelectorAll("fieldset button").length,
			actionInline: mode.querySelector('button[aria-label="Timer actions"]') !== null,
		};
	});
	assert.equal(await island.locator("[data-timer-mode-row] fieldset button").last().innerText(), "Alarm");
	assert.equal(await setup.evaluate(el=>getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
	assertInside(setupState.shell, setupState.card, "Setup card");
	assertInside(setupState.card, setupState.wheel, "Setup wheel");
	assertInside(setupState.card, setupState.presets, "Preset row");
	assert.equal(setupState.wheelInputs, 3);
	assert.equal(setupState.presetCount, 5);
	assert.equal(setupState.modeSegments, 3);
	assert.ok(setupState.actionInline, "More actions must share the mode-selector row");
	const wheelShare = setupState.columns[0].width / setupState.card.width;
	assert.ok(wheelShare > 0.72 && wheelShare < 0.85, `Wheel should use roughly 80% of the setup card, got ${wheelShare}`);
	const modes=island.locator("[data-timer-mode-row] fieldset button");
	const ensureSetup=async()=>{
		if(await setup.isVisible()) return;
		if(!(await timerTab.isVisible())) {
			await tap(island.locator("[data-swipe-surface]").first());
			await timerTab.waitFor();
			await sleep(400);
		}
		if(!(await setup.isVisible())) await tap(timerTab);
		await setup.waitFor();
		await sleep(300);
	};
	const capture=async name=>{
		const fill = await island.evaluate(()=>{
			const rect = selector => document.querySelector(selector).getBoundingClientRect();
			const body = rect('[data-timer-panel]');
			const content = rect('[data-timer-setup-card],[data-timer-running-readout]');
			return body.bottom-content.bottom;
		});
		assert.ok(Math.abs(fill)<2, name+" unused panel height "+fill);
		const clip=await island.locator("[data-swipe-surface]").first().boundingBox();
		assert.ok(clip?.height>100);
		const bytes=await island.screenshot({clip,path:path.join(evidence,name+".png"),omitBackground:true});
		// Only emit cropped Timer fixtures from this isolated test profile.
		for (const chunk of bytes.toString("base64").match(/.{1,3000}/g)) console.log("TIMER_PNG "+name+" "+chunk);
	};
	await tap(modes.nth(2));
	await island.locator("[data-timer-period]").waitFor();
	await sleep(250);
	const period=island.locator("[data-timer-period]");
	await ensureSetup();
	const before=await period.innerText();
	await tap(period);
	assert.notEqual(await period.innerText(),before);
	await setSetting(island,"app.language","zh-CN");
	await island.getByRole("button",{name:"闹钟",exact:true}).waitFor();
	await sleep(280);
	await ensureSetup();
	assert.equal(await period.count(),0);
	assert.equal(await setup.locator('[role="spinbutton"]').count(),2);
	assert.equal(await setup.locator("[data-timer-presets]").count(),0);
	await capture("alarm");
	await tap(modes.nth(1));
	await island.locator("[data-timer-stopwatch]").waitFor();
	await sleep(280);
	await ensureSetup();
	assert.equal(await setup.locator("[data-timer-wheel-selection],[data-timer-presets]").count(),0);
	assert.equal(await setup.locator("[data-timer-stopwatch]").innerText(),"00:00");
	await capture("stopwatch");
	await tap(modes.first());
	await setup.locator("[data-timer-presets]").waitFor();
	await sleep(280);
	await ensureSetup();
	await capture("countdown");
	log.push(`PASS setup layout: ${JSON.stringify(setupState)}`);

	await tap(setup.locator(":scope > div:last-child button"));
	const runningCard = island.locator("[data-timer-running-readout]");
	await runningCard.waitFor({ state: "visible" });
	const measureRunning = async () => island.evaluate(() => {
		const rect = (element) => {
			const box = element.getBoundingClientRect();
			return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, cx: box.left + box.width / 2, cy: box.top + box.height / 2 };
		};
		const shell = document.querySelector("[data-swipe-surface]");
		const card = document.querySelector("[data-timer-running-readout]");
		const digits = card?.querySelector("[data-timer-readout]");
		const buttons = card ? [...card.querySelectorAll("button")] : [];
		const progress = card?.querySelector("[data-timer-progress]");
		if (!shell || !card || !digits || buttons.length !== 2 || !progress) throw Error("Timer running layout is incomplete");
		return { mode: document.querySelector("[data-timer-active-mode] span")?.innerText, background: getComputedStyle(card).backgroundColor, shell: rect(shell), card: rect(card), digits: rect(digits), buttons: buttons.map(rect), text: card.innerText, progress: rect(progress) };
	});
	await sleep(240);
	const running = await measureRunning();
	await capture("running");
	assert.equal(running.mode, "倒计时");
	assert.equal(running.background, "rgba(0, 0, 0, 0)");
	assertInside(running.shell, running.card, "Running card");
	assert.ok(Math.abs(running.digits.cx - running.card.cx) < 1.5, "Running digits must be centered in the entire card");
	assert.ok(running.buttons.every((button) => button.left >= running.card.left && button.right <= running.card.right && button.top >= running.card.top && button.bottom <= running.card.bottom));
	assert.ok(Math.abs((running.buttons[0].cx - running.digits.cx) - (running.digits.cx - running.buttons[1].cx)) < 2, "Action zones must be symmetric");
	assert.doesNotMatch(running.text, /remaining|elapsed|paused|duration/i, "Running card should not show explanatory text");
	console.log("Running state",running);
	await setSetting(island,"app.language","en");
	log.push(`PASS running layout: ${JSON.stringify(running)}`);

	const reopen = async () => {
		if (await runningCard.isVisible()) return;
		console.log("After transition", await island.evaluate(()=>document.body.innerText.slice(0,200)));
		if (!(await timerTab.isVisible())) {
			const target = island.locator("[data-swipe-surface]").first();
			await tap(target);
		}
		if (!(await runningCard.isVisible())) await tap(timerTab);
		await runningCard.waitFor();
		await sleep(350);
	};
	await reopen();
	await tap(runningCard.locator("button").nth(1));
	await runningCard.getByRole("button", { name: "Resume", exact: true }).waitFor();
	const paused = await measureRunning();
	assert.equal(paused.mode, "Countdown");
	assertInside(paused.shell, paused.card, "Paused card");
	assert.ok(Math.abs(paused.digits.cx - paused.card.cx) < 1.5, "Paused digits must stay centered");
	assert.doesNotMatch(paused.text, /remaining|elapsed|paused|duration/i, "Paused card should hide explanatory text");
	const resumeButton = await runningCard.getByRole("button", { name: "Resume", exact: true }).getAttribute("class");
	assert.match(resumeButton, /text-\[#77CE6B\]/, "Resume button should use the green accent");
	await screenshot(island, "timer-paused");
	log.push(`PASS paused layout: ${JSON.stringify(paused)}`);

	await setSetting(island, "island.size.windows.expanded.widthPercent", 76);
	await setSetting(island, "island.size.windows.expanded.heightPercent", 78);
	await sleep(350);
	await reopen();
	const scaled = await measureRunning();
	assertInside(scaled.shell, scaled.card, "Scaled paused card");
	assert.ok(Math.abs(scaled.digits.cx - scaled.card.cx) < 1.5, "Scaled digits must remain centered");
	await screenshot(island, "timer-paused-custom-size");
	log.push("PASS independent custom width/height settings retain the running layout");

	await setSetting(island, "appearance.style", "dynamic");
	await setSetting(island, "island.size.dynamic.expanded.widthPercent", 88);
	await setSetting(island, "island.size.dynamic.expanded.heightPercent", 78);
	await sleep(350);
	await reopen();
	const notch = await measureRunning();
	assertInside(notch.shell, notch.card, "Notch paused card");
	assert.ok(Math.abs(notch.digits.cx - notch.card.cx) < 1.5, "Notch digits must remain centered");
	assert.ok(notch.buttons.every((button) => button.left >= notch.card.left && button.right <= notch.card.right && button.top >= notch.card.top && button.bottom <= notch.card.bottom));
	await screenshot(island, "timer-paused-notch");
	log.push("PASS Notch custom-size layout");
	console.log(log.join("\n"));
} catch (error) {
	failures.push(String(error));
	console.error(error);
	for(const page of browser?.contexts()[0]?.pages()??[]) console.log("Live view",await page.evaluate(()=>document.body.innerText.slice(0,200)).catch(String));
	for(const page of browser?.contexts()[0]?.pages() ?? []) { await screenshot(page,"failure-"+browser.contexts()[0].pages().indexOf(page)).catch(()=>{}); }
} finally {
	await writeFile(path.join(evidence, "result.txt"), [...log, ...failures.map((failure) => `FAIL ${failure}`)].join("\n"));
	if (browser) await Promise.race([browser.close().catch(() => {}), sleep(3000)]);
	if (app?.exitCode === null) app.kill();
	app?.stdout?.destroy();
	app?.stderr?.destroy();
	app?.unref();
	if (failures.length) {
		await writeFile(path.join(evidence, "startup-diagnostics.txt"), appOutput);
		process.exitCode = 1;
	}
}
