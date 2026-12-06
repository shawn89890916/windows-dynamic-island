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
const { manifest } = JSON.parse(await readFile("plugins/dist/com.island.pomodoro.island-plugin.json", "utf8"));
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
		"plugins.installed": [{ manifest, enabled: false, source: "local", customSettings: {} }],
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
	await check("xia101-settings-navigation", async () => {
		await invoke(island, "open_settings", {});
		const page = await byLabel("settings");
		const nav = page.getByRole("navigation");
		const disclosure = nav.getByRole("button", { name: "Plugin settings", exact: true });
		await disclosure.waitFor();
		assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
		assert.deepEqual((await nav.getByRole("link").allTextContents()).slice(0, 6).map((name) => name.trim()),
			["General", "Appearance", "Shortcuts", "Diagnostics", "Core plugins", "Community plugins"]);
		for (const name of ["Shortcuts", "Diagnostics", "Core plugins", "Community plugins", "General"]) {
			await nav.getByRole("link", { name, exact: true }).click();
			await page.getByRole("heading", { name, exact: true }).first().waitFor();
		}
		await disclosure.focus();
		await page.keyboard.press("Enter");
		await until(async () => (await disclosure.getAttribute("aria-expanded")) === "true", "Keyboard opens plugin group");
		await screenshot(page, "xia101-settings-sidebar-native");
		await page.keyboard.press("Enter");
		await until(async () => (await disclosure.getAttribute("aria-expanded")) === "false", "Keyboard closes plugin group");
		await caption(page, "Close").click();
		return { order: "General, Appearance, Shortcuts, Diagnostics", defaultCollapsed: true, legacyManagement: true };
	}, island);
	await check("xia34-relaunch", async () => {
		await invoke(island, "open_settings", {});
		const page = await byLabel("settings");
		const openPomodoro = () =>
			page.evaluate(() => {
				localStorage.setItem("settings_navigate", "/plugins/com.island.pomodoro");
				window.dispatchEvent(new StorageEvent("storage", { key: "settings_navigate" }));
			});
		await page.getByRole("heading", { name: "General", exact: true }).first().waitFor({ state: "visible" });
		await openPomodoro();
		await page.getByRole("heading", { name: /pomodoro/i }).first().waitFor({ state: "visible" });
		await caption(page, "Minimize").click();
		await until(() => invoke(page, "plugin:window|is_minimized", { label: "settings" }), "Settings was not minimized");
		const second = spawn(exe, [], { env, stdio: "ignore" });
		await until(() => second.exitCode !== null, "Second launch did not exit as a single instance");
		await page.getByRole("heading", { name: "General", exact: true }).first().waitFor({ state: "visible" });
		assert.equal(await invoke(page, "plugin:window|is_minimized", { label: "settings" }), false);
		await screenshot(page, "xia34-general-after-relaunch");
		await openPomodoro();
		await page.getByRole("heading", { name: /pomodoro/i }).first().waitFor({ state: "visible" });
		await screenshot(page, "xia34-explicit-pomodoro");
		await caption(page, "Close").click();
		return { resetToGeneral: true, explicitNavigationStillWorks: true };
	}, island);
	await check("appearance-defaults-and-notch-edge", async () => {
		const windowsProfile = {
			"appearance.settingsInterface": "classic",
			"appearance.settingsTheme": "light",
			"appearance.style": "windows",
			"island.topMargin": -4,
			"island.size.windows.idle.widthPercent": 40,
			"island.size.windows.idle.heightPercent": 90,
			"island.size.windows.collapsed.widthPercent": 60,
			"island.size.windows.collapsed.heightPercent": 90,
			"island.size.windows.expanded.widthPercent": 80,
			"island.size.windows.expanded.heightPercent": 100,
			"island.returnDelay": 3,
		};
		let page;
		try {
			for (const [key, value] of Object.entries(windowsProfile)) await settingsValue(island, key, value);
			await invoke(island, "open_settings", {});
			page = await byLabel("settings");
			const advanced = caption(page, "Advanced settings");
			await advanced.waitFor({ state: "visible" });
			assert.equal(await advanced.getAttribute("aria-expanded"), "false");
			assert.equal(await page.locator("main button[aria-expanded='true']").count(), 5);
			assert.equal(await page.getByRole("spinbutton", { name: /Return after/ }).inputValue(), "3");
			await advanced.press("Enter");
			const top = page.getByRole("spinbutton", { name: "Top vertical offset", exact: true });
			assert.equal(await top.inputValue(), "0");
			const sizes = page.getByRole("region", { name: "Windows Island" }).getByRole("spinbutton");
			assert.deepEqual(await sizes.evaluateAll((fields) => fields.map((field) => field.value)), Array(6).fill("100"));
			assert.equal(await page.getByRole("region", { name: "Notch" }).getByRole("spinbutton").count(), 6);
			await screenshot(page, "appearance-advanced");
			const width = sizes.first();
			await width.fill("125");
			await width.press("Enter");
			await until(async () =>
				(await invoke(island, "get_settings", {}))["island.size.windows.idle.widthPercent"] === 50,
			"Edited 125% idle width did not reach the native settings store");
			await caption(page, "Restore default island sizes").click();
			await until(async () => await width.inputValue() === "100", "Default widths were not restored");
			await top.fill("52");
			await top.press("Enter");
			await until(async () => (await invoke(island, "get_settings", {}))["island.topMargin"] === 48,
				"Edited Windows offset did not reach the native settings store");
			await page.getByRole("link", { name: "Appearance", exact: true }).click();
			await page.getByRole("heading", { name: "Appearance", exact: true }).waitFor({ state: "visible" });
			assert.equal(await page.locator("main button[aria-expanded='true']").count(), 3);
			assert.equal(await page.getByText(/settings interface|settings theme|preview/i).count(), 0);
			await caption(page, "Notch").click();
			await until(async () => (await invoke(island, "get_settings", {}))["appearance.style"] === "dynamic",
				"Notch style did not reach the native settings store");
			await settingsValue(island, "island.notchTopMargin", 0);
			await emit(island, "island://taskbar-center", 24);
			await sleep(450);
			const surface = island.locator("[data-island-surface]");
			await until(async () => {
				const box = await surface.boundingBox();
				return box && Math.abs(box.y) < 0.5;
			}, "The default notch detached from the display edge when a top taskbar was reported");
			await screenshot(island, "appearance-notch-edge");
			return { normalizedSizes: 6, defaultOffset: 0, notchTop: 0 };
		} finally {
			if (page && !page.isClosed()) await caption(page, "Close").click({ timeout: 5000 });
			await emit(island, "island://taskbar-center", await invoke(island, "island_taskbar_center", {}));
			await settingsValue(island, "appearance.style", "dynamic");
			await settingsValue(island, "island.topMargin", 10);
			await settingsValue(island, "island.notchTopMargin", 10);
			await settingsValue(island, "island.returnDelay", 5);
		}
	}, island);
	await check("xia32-side-geometry", async () => {
		const update = (id, data) => emit(island, "provider://update", { id, data });
		const feed = () => Promise.all([
			update("windows-clock", { seconds: 600 }),
			update("music", {
				available: true, playing: true, title: "QA fixture", artist: "Test",
				album: "", appId: "fixture", appName: "Fixture", positionMs: 0, positionAt: Date.now(),
				durationMs: 120000, thumbnail: null, canNext: false, canPrevious: false, youtubeId: null,
				volume: null, appVolume: null, appIcon: null, appDevice: null,
			}),
		]);
		const side = '[data-island-secondary-bubble][data-hit-module="music"]';
		const summary = [];
		for (const style of ["dynamic", "windows"]) {
			for (const [width, height] of [[150, 75], [75, 150], [60, 90]]) {
				await settingsValue(island, "appearance.style", style);
				await settingsValue(island, `island.size.${style}.collapsed.widthPercent`, width);
				await settingsValue(island, `island.size.${style}.collapsed.heightPercent`, height);
				await feed();
				await island.locator(side).waitFor({ state: "visible", timeout: 12000 });
				await sleep(720);
				const got = await island.evaluate((selector) => {
					const m = document.querySelector("[data-island-surface]")?.getBoundingClientRect();
					const button = document.querySelector(selector);
					const s = button?.getBoundingClientRect();
					const clip = button?.querySelector("[data-side-island-icon-viewport]")?.getBoundingClientRect();
					const icon = button?.querySelector("[data-side-island-icon-viewport] > span")?.getBoundingClientRect();
					if (!m || !s || !clip || !icon) return null;
					return {
						topDelta: Math.abs(m.top - s.top),
						heightDelta: Math.abs(m.height - s.height),
						iconFits: icon.width > 0 && icon.height > 0 && icon.left >= clip.left - 1 && icon.right <= clip.right + 1 &&
							icon.top >= clip.top - 1 && icon.bottom <= clip.bottom + 1,
						hit: document.elementFromPoint(s.x + s.width / 2, s.y + s.height / 2)?.closest(selector) === button,
					};
				}, side);
				assert.ok(got && got.topDelta <= 1.5 && got.heightDelta <= 1.5 && got.iconFits && got.hit, JSON.stringify({ style, width, height, ...got }));
				await screenshot(island, `xia32-${style}-${width}x${height}`);
				summary.push({ style, width, height, ...got });
			}
		}
		const box = await island.locator(side).boundingBox();
		assert.ok(box);
		const origin = await invoke(island, "plugin:window|inner_position", { label: "island" });
		const dpr = await island.evaluate(() => window.devicePixelRatio);
		const x = Math.round(origin.x + (box.x + box.width / 2) * dpr);
		const y = Math.round(origin.y + (box.y + box.height / 2) * dpr);
		const click = spawnSync("pwsh", ["-NoProfile", "-File", ".github/qa/native-island-click.ps1", "-X", String(x), "-Y", String(y)], { encoding: "utf8" });
		assert.equal(click.status, 0, click.stderr || "Native pointer test failed");
		await island.getByRole("button", { name: "QA fixture", exact: true }).and(island.locator('[title="Fixture"]')).waitFor({ state: "visible", timeout: 7000 });
		await screenshot(island, "xia32-native-click-expanded");
		return { geometry: summary, nativeClick: { x, y } };
	}, island);
	await check("xia33-reminder-pause", async () => {
		// Persist the next scenario before reload, instead of racing settings
		// hydration and the shortcut listener. Keep the old showBubble setting.
		await settingsValue(island, "appearance.style", "dynamic");
		await settingsValue(island, "module.hydration.enabled", true);
		await settingsValue(island, "island.pinnedAlways", ["hydration"]);
		await island.clock.install({ time: new Date(2026, 11, 3, 7, 19, 59) });
		await island.reload({ waitUntil: "domcontentloaded" });
		const surface = island.locator("[data-island-surface]");
		await surface.waitFor({ state: "visible" });
		const bubble = island.locator("[data-island-ambient-bubbles]").getByRole("button", { name: "Hydration reminder", exact: true });
		const quietUntil = Date.now() + 1000;
		do {
			assert.equal(await bubble.count(), 0, "Legacy background bubble setting must not display");
			await sleep(100);
		} while (Date.now() < quietUntil);
		await openPinnedTab(island, "Hydration reminder");
		const pause = caption(island, "Pause");
		await pause.waitFor({ state: "visible", timeout: 7000 });
		await pause.click();
		await island.locator(".hydration-hint").filter({ hasText: /^Paused$/ }).waitFor({ state: "visible" });
		const paused = island.getByRole("button", { name: "Resume", exact: true });
		const readout = island.locator("[data-hydration-countdown]");
		const text = await readout.getAttribute("data-hydration-countdown");
		const design = await readout.evaluate((el) => {
			const hint = el.querySelector(".hydration-hint");
			const digits = el.querySelector("text[clip-path]");
			if (!hint || !digits) return null;
			const canvas = document.createElement("canvas").getContext("2d");
			const ink = getComputedStyle(digits), tag = getComputedStyle(hint);
			canvas.font = `${ink.fontWeight} ${ink.fontSize} ${ink.fontFamily}`;
			canvas.letterSpacing = ink.letterSpacing;
			const digitsRight = canvas.measureText(digits.textContent.replace(/\d/g, "8")).actualBoundingBoxRight;
			canvas.font = `${tag.fontWeight} ${tag.fontSize} ${tag.fontFamily}`;
			canvas.letterSpacing = "0px";
			canvas.textAlign = "right";
			const labelRight = Number(hint.getAttribute("x")) + canvas.measureText(hint.textContent).actualBoundingBoxRight;
			return { gap: Math.abs(labelRight - digitsRight), cut: !!digits.getAttribute("clip-path") };
		});
		assert.ok(design?.cut && design.gap <= 1, JSON.stringify(design));
		// The UI uses two-digit minute fields, including 09:59.
		assert.match(text ?? "", /^(10:0[01]|09:5[5-9])$/, `Paused duration must retain the wait to the window; got ${text}`);
		await screenshot(island, "xia33-paused-countdown");
		await island.clock.fastForward(5 * 60000);
		await paused.click();
		await pause.waitFor({ state: "visible" });
		await island.clock.fastForward(5 * 60000);
		assert.equal(await island.getByText("Have some water", { exact: true }).isVisible(), false, "Reminder fired at 07:30 too early");
		await island.clock.fastForward(6 * 60000);
		await island.getByText("Have some water", { exact: true }).first().waitFor({ state: "visible" });
		const panel = island.locator(".hydration-panel[data-due]");
		const dueLabel = panel.locator(".hydration-due");
		const readDueLayout = (primary, secondary) => dueLabel.evaluate((el, { primary, secondary }) => {
			const root = el.closest(".hydration-panel"), p = root.getBoundingClientRect();
			const box = el.closest(".hydration-layout").getBoundingClientRect();
			const buttons = [...root.querySelectorAll("button")];
			const confirmation = buttons.find((node) => node.textContent.trim() === primary);
			const snooze = buttons.find((node) => node.textContent.trim() === secondary);
			if (!confirmation || !snooze) return null;
			const head = document.createRange();
			head.selectNodeContents(el);
			const r = head.getBoundingClientRect(), a = confirmation.getBoundingClientRect(), b = snooze.getBoundingClientRect();
			const center = (node) => (node.left + node.right) / 2;
			const fits = (rect) => rect.left >= p.left - 1 && rect.top >= p.top - 1
				&& rect.right <= p.right + 1 && rect.bottom <= p.bottom + 1;
			const overlaps = (x, y) => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1
				&& Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1;
			const snoozeStyle = getComputedStyle(snooze);
			return { width: p.width, headlineCenter: Math.abs(center(r) - center(box)), actionCenter: Math.abs(center(a) - center(b)),
				fits: [r, a, b].every(fits), noOverlap: !overlaps(r, a) && !overlaps(r, b) && !overlaps(a, b),
				snoozeLower: b.top >= a.bottom - 1, secondarySmall: parseFloat(snoozeStyle.fontSize) < parseFloat(getComputedStyle(confirmation).fontSize),
				secondaryBare: ["transparent", "rgba(0, 0, 0, 0)"].includes(snoozeStyle.backgroundColor) && parseFloat(snoozeStyle.borderTopWidth) === 0 };
		}, { primary, secondary });
		const verify = async (title, primary, secondary, name) => {
			await dueLabel.filter({ hasText: title }).waitFor({ state: "visible", timeout: 10000 });
			const result = await readDueLayout(primary, secondary);
			assert.ok(result && result.fits && result.noOverlap && result.snoozeLower && result.secondarySmall &&
				result.secondaryBare && result.headlineCenter < 5 && result.actionCenter < 5, JSON.stringify(result));
			await screenshot(island, name);
			return result;
		};
		const en = await verify("Have some water", "I drank water", "Snooze", "xia103-hydration-en");
		await settingsValue(island, "island.size.dynamic.expanded.widthPercent", 68);
		await until(async () => (await panel.boundingBox())?.width > 0 && (await panel.boundingBox())?.width < en.width * 0.9,
			"Native hydration window did not adapt to compact display");
		const compact = await verify("Have some water", "I drank water", "Snooze", "xia103-hydration-en-narrow");
		await settingsValue(island, "app.language", "zh-CN");
		const zh = await verify("该喝水了", "已喝水", "稍后提醒", "xia103-hydration-zh-narrow");
		await settingsValue(island, "app.language", "en");
		await settingsValue(island, "island.size.dynamic.expanded.widthPercent", 100);
		assert.equal(await island.locator(".hydration-hint").count(), 0);
		return { pausedCountdown: text, respectsOpeningAndResumedDeadline: true, noAmbientBubble: true, design, en, compact, zh };
	}, island);
	// The hydration case ends with an active forced panel. Clear it before tab navigation.
	await settingsValue(island, "module.hydration.enabled", false);
	await island.getByText("Have some water", { exact: true }).first().waitFor({ state: "hidden", timeout: 7000 });
	await check("plugin-management-and-restricted-restart", async () => {
		const id = "com.qa.plugin-settings";
		const marker = "Community fixture panel";
		const pkg = {
			formatVersion: 1,
			manifest: {
				id, name: "Plugin settings fixture", version: "1.0.0", sdkVersion: 2,
				category: "tools", icon: "Sparkles", description: "Offline fixture used to test plugin management",
				author: { name: "QA" },
			},
			code: [
				// Match the production package format so the fixture can load twice in one WebView.
				'(() => { const sdk = window.__ISLAND_PLUGIN_SDK__;',
				'sdk.registerPlugin("com.qa.plugin-settings", "1.0.0", {',
				'Panel: () => sdk.React.createElement("p", null, "Community fixture panel"),',
				'Background: () => { sdk.React.useEffect(() => { document.documentElement.dataset.qaPluginRunning = "yes";',
				'return () => { delete document.documentElement.dataset.qaPluginRunning; }; }, []); return null; },',
				'}); })();',
			].join(" "),
			css: "html { --plugin-qa-css: yes; }",
		};
		await invoke(island, "open_settings", {});
		let page = await byLabel("settings");
		const previous = (await invoke(page, "get_settings", {}))["plugins.installed"];
		const loaded = await invoke(page, "plugin_import", { content: JSON.stringify(pkg) });
		await invoke(page, "plugin_save_settings", {
			expected: previous,
			plugins: [...previous, {
				manifest: loaded.manifest, packageSha256: loaded.sha256, source: "local",
				installedAt: Date.now(), enabled: true, customSettings: {},
			}],
		});

		await page.getByRole("link", { name: "Core plugins" }).click();
		const coreSearch = page.getByRole("searchbox");
		await coreSearch.fill("playback");
		await page.getByRole("button", { name: "Music", exact: true }).waitFor();
		assert.equal(await page.getByRole("switch").count(), 1);
		await coreSearch.clear();
		await screenshot(page, "plugins-core");

		await page.getByRole("link", { name: "Community plugins" }).click();
		await page.getByRole("searchbox").fill("offline fixture");
		const row = page.getByRole("listitem").filter({ hasText: "Plugin settings fixture" });
		const placement = row.getByRole("combobox");
		const installedHeading = page.getByRole("heading", { name: /^Installed plugins/ });
		assert.equal(await row.getByText("Offline fixture used to test plugin management").count(), 0);
		await installedHeading.waitFor({ state: "visible" });
		// A route's temporary transform creates an offsetParent that disappears
		// after its transition. Compare relative to the same route wrapper instead
		// so scrolling and its common Y translation cannot skew the measurement.
		const headingLayout = () => installedHeading.evaluate((el) => {
			const route = el.closest("main")?.firstElementChild;
			if (!route?.contains(el)) throw new Error("Installed heading is outside its settings route");
			return {
				top: el.getBoundingClientRect().top - route.getBoundingClientRect().top,
				offsetTop: el.offsetTop,
				offsetParent: el.offsetParent === route ? "route" : el.offsetParent?.tagName,
			};
		});
		const beforeCheck = await headingLayout();
		await page.getByRole("button", { name: "Check for updates", exact: true }).click();
		const feedback = page.getByRole("status").filter({ hasText: /Update check complete|Checked the backup catalog|Updates available/ });
		await feedback.waitFor({ state: "visible", timeout: 28000 });
		assert.equal(await feedback.evaluate((el) => getComputedStyle(el.parentElement).position), "fixed");
		const afterCheck = await headingLayout();
		log.push(`LAYOUT plugin-update-feedback ${JSON.stringify({ beforeCheck, afterCheck })}`);
		assert.ok(Math.abs(afterCheck.top - beforeCheck.top) < 0.25, "The update toast changed the installed plugin layout");
		await page.getByRole("button", { name: "Dismiss", exact: true }).click();
		for (const option of ["always", "bar", "launcher", "always"]) {
			await placement.selectOption(option);
			await until(async () => {
				const settings = await invoke(page, "get_settings", {});
				return (settings["island.pinnedAlways"] ?? []).includes(id) === (option === "always") &&
					(settings["island.pinned"] ?? []).includes(id) === (option === "bar");
			}, "Placement choice was not stored");
		}
		const backgroundRunning = () => island.evaluate(() => document.documentElement.dataset.qaPluginRunning === "yes");
		await until(backgroundRunning, "Plugin background did not start on install");
		await row.getByRole("switch").click();
		await until(() => placement.isDisabled(), "A disabled community plugin still allowed moving its tab");
		await until(async () => !(await backgroundRunning()), "Plugin background did not stop when disabled");
		await row.getByRole("switch").click();
		await until(() => placement.isEnabled(), "Re-enabled community plugin did not restore its placement");
		assert.equal(await placement.inputValue(), "always");
		await screenshot(page, "plugins-community");

		await page.getByRole("link", { name: "Reorder display" }).click();
		await page.getByRole("button", { name: "Move Plugin settings fixture up" }).click();
		await until(async () => (await invoke(page, "get_settings", {}))["island.order"]?.includes(id), "Mixed order was not stored");
		await page.getByRole("link", { name: "Community plugins" }).last().click();
		await until(backgroundRunning, "Plugin background did not restart after re-enabling");
		await openPinnedTab(island, "Plugin settings fixture");
		await island.getByText(marker, { exact: true }).waitFor({ state: "visible", timeout: 7000 });

		async function restart(text, restricted) {
			const previousBrowser = browser;
			await page.getByRole("button", { name: text, exact: true }).click().catch((error) => {
				if (!page.isClosed() && previousBrowser.isConnected()) throw error;
			});
			await until(() => !previousBrowser.isConnected(), "Changing restricted mode did not close the previous WebView", 30000);
			browser = await until(
				() => chromium.connectOverCDP("http://127.0.0.1:" + port, { timeout: 2000 }).catch(() => null),
				"WebView2 did not reconnect after changing restricted mode", 60000,
			);
			const restored = await byLabel("island");
			assert.equal((await invoke(restored, "get_settings", {}))["plugins.restricted"], restricted);
			await invoke(restored, "open_settings", {});
			page = await byLabel("settings");
			await page.getByRole("link", { name: "Community plugins" }).click();
			return restored;
		}

		const stopped = await restart("Restart and enable", true);
		await stopped.locator("[data-island-surface]").waitFor({ state: "visible" });
		await page.getByText("Restricted mode is on. Community plugins are paused.", { exact: true }).waitFor();
		assert.equal(await stopped.evaluate(() => document.documentElement.dataset.qaPluginRunning), undefined);
		assert.equal(await stopped.locator('script[data-plugin="com.qa.plugin-settings"]').count(), 0);
		await assert.rejects(invoke(stopped, "plugin_load", { id }), /communityPluginsRestricted/);
		assert.equal(await page.getByRole("switch", { name: "Plugin settings fixture" }).isChecked(), true);
		assert.equal(await page.getByRole("switch", { name: "Plugin settings fixture" }).isDisabled(), true);
		await page.getByRole("link", { name: "Core plugins" }).click();
		assert.equal(await page.getByRole("switch", { name: "Music", exact: true }).isEnabled(), true);
		await page.getByRole("link", { name: "Community plugins" }).click();

		const resumed = await restart("Restart and disable", false);
		await until(() => resumed.evaluate(() => document.documentElement.dataset.qaPluginRunning === "yes"), "Plugin did not resume after leaving restricted mode");
		const settings = await invoke(resumed, "get_settings", {});
		assert.ok(settings["island.pinnedAlways"].includes(id));
		assert.ok(settings["island.order"].includes(id));
		return { searchableLists: true, placements: 3, mixedOrder: true, restrictedStartup: true, pluginsResumed: true };
	}, island);

	await check("xia94-installed-pomodoro-layout-a", async () => {
		const current = await byLabel("island");
		const id = "com.island.pomodoro";
		const content = await readFile(`plugins/dist/${id}.island-plugin.json`, "utf8");
		await invoke(current, "open_settings", {});
		const settings = await byLabel("settings");
		const previous = (await invoke(settings, "get_settings", {}))["plugins.installed"];
		const loaded = await invoke(settings, "plugin_import", { content });
		assert.equal(loaded.manifest.version, manifest.version);
		await invoke(settings, "plugin_save_settings", {
			expected: previous,
			plugins: [
				...previous.filter((plugin) => plugin.manifest.id !== id),
				{ manifest: loaded.manifest, packageSha256: loaded.sha256, source: "local", installedAt: Date.now(),
					enabled: true, customSettings: { soundEnabled: false, notificationEnabled: false } },
			],
		});
		const pinned = (await invoke(settings, "get_settings", {}))["island.pinnedAlways"] ?? [];
		await settingsValue(settings, "island.pinnedAlways", [...new Set([...pinned, id])]);
		await caption(settings, "Close").click();
		await openPinnedTab(current, "Pomodoro");
		const panel = current.locator("[data-pomodoro-panel]");
		const clock = panel.locator("[data-pomodoro-clock]");
		const start = panel.locator("[data-pomodoro-start]");
		const picker = panel.getByRole("combobox");
		const phaseCaption = panel.locator("div:has(> select) > span[aria-hidden=true]");
		const options = panel.locator("header button");
		await panel.getByText("25:00", { exact: true }).waitFor({ state: "visible", timeout: 7000 });
		const fontSize = await clock.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
		assert.ok(fontSize >= 30 && fontSize <= 64, `Expected responsive clock, got ${fontSize}px`);
		assert.equal(await start.evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(255, 107, 100)");
		const centered = async () => {
			const p = await panel.boundingBox(), c = await clock.boundingBox();
			return p && c && Math.abs((p.x + p.width / 2) - (c.x + c.width / 2)) <= 2;
		};
		assert.ok(await centered(), "Idle clock must stay geometrically centered");
		await screenshot(current, "xia94-pomodoro-layout-a");
		const toolbar = current.locator("[data-island-toolbar]");
		const groups = await toolbar.evaluate((el) => {
			const tools = el.querySelector("[data-island-toolbar-tools]");
			const actions = el.querySelector("[data-island-toolbar-actions]");
			const right = (node) => node.getBoundingClientRect().right;
			return {
				anchors: actions.childElementCount === 2 && Math.abs(right(el) - right(actions)) < 1 &&
					tools.getBoundingClientRect().left === el.getBoundingClientRect().left && right(tools) <= actions.getBoundingClientRect().left,
				toolCount: tools.querySelectorAll("button").length,
			};
		});
		assert.ok(groups.anchors && groups.toolCount, JSON.stringify(groups));
		assert.equal(await toolbar.getByRole("button", { name: /collapse/i }).count(), 0);
		await screenshot(current, "toolbar-left-tools-right-actions");
		await picker.selectOption("longBreak");
		assert.ok(await phaseCaption.evaluate((el) => {
			const icon = el.parentElement.querySelector("svg");
			return icon && el.getBoundingClientRect().right <= icon.getBoundingClientRect().left + 1;
		}), "Full phase text overlaps the dropdown chevron");
		await picker.selectOption("break");
		await panel.getByText("05:00", { exact: true }).waitFor({ state: "visible", timeout: 7000 });
		await options.click();
		await panel.getByRole("button", { name: /^\+1 / }).click();
		await panel.getByText("06:00", { exact: true }).waitFor({ state: "visible", timeout: 7000 });
		await current.keyboard.press("Escape");
		assert.equal(await options.getAttribute("aria-expanded"), "false");
		await picker.selectOption("work");
		await start.click();
		await panel.getByText(/^24:/).waitFor({ state: "visible", timeout: 7000 });
		assert.ok(await centered(), "Running clock must stay geometrically centered");
		assert.equal(await picker.count(), 0);
		await start.click();
		await panel.getByRole("button", { name: "Resume", exact: true }).waitFor({ state: "visible", timeout: 7000 });
		await options.click();
		await panel.getByRole("button", { name: "Reset", exact: true }).click();
		await panel.getByText("25:00", { exact: true }).waitFor({ state: "visible", timeout: 7000 });
		await until(async () => {
			const timer = (await invoke(current, "get_settings", {}))["pomodoro.state"];
			return timer?.mode === "work" && timer?.hasStarted === false && timer?.isRunning === false && timer?.timeLeft === 1500;
		}, "Reset timer did not persist before the cold-start test");
		return { pluginVersion: loaded.manifest.version, idle: "25:00", fontSize, centered: true, focusAccent: "#ff6b64", cycle: true, countsDown: true, pauseAndReset: true, overflowQuickAdjust: true };
	});

	await check("xia95-installed-app-icon", async () => {
		const expected = createHash("sha256").update(await readFile("src-tauri/icons/128x128.png")).digest("hex");
		const current = await byLabel("island");
		await invoke(current, "open_settings", {});
		const page = await byLabel("settings");
		const icon = page.locator("svg image").first();
		await icon.waitFor({ state: "visible", timeout: 7000 });
		const actual = await icon.evaluate(async (node) => {
			const response = await fetch(node.getAttribute("href"));
			if (!response.ok) throw Error("Cannot read rendered settings icon");
			const hash = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
			return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
		});
		assert.equal(actual, expected, "Settings must render the approved icon asset");
		const native = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
			'$ErrorActionPreference = "Stop"; Add-Type -AssemblyName System.Drawing.Common; ' +
			'$icon = [System.Drawing.Icon]::ExtractAssociatedIcon($env:ISLAND_QA_EXE); ' +
			'if (!$icon) { throw "Installed EXE has no icon" }; $bmp = $icon.ToBitmap(); ' +
			'$middle = $bmp.GetPixel([int]($bmp.Width / 2), [int]($bmp.Height / 2)); ' +
			'$corner = $bmp.GetPixel(2, 2); ' +
			'$bmp.Save((Join-Path (Resolve-Path island-qa-evidence) "xia95-exe-icon.png"), [System.Drawing.Imaging.ImageFormat]::Png); ' +
			'if ($middle.R -gt 65 -or $middle.G -gt 65 -or $middle.B -gt 65 -or ' +
			'$corner.A -gt 32) { throw "Installed executable icon must have a black pill on a transparent canvas" }; ' +
			'$bmp.Dispose(); $icon.Dispose();'
		], { encoding: "utf8", timeout: 10000 });
		assert.equal(native.status, 0, native.error?.message || native.stderr);
		await screenshot(page, "xia95-settings-icon");
		await caption(page, "Close").click();
		return { settingsAssetMatches: true, exeIconExtracted: true };
	});

	await check("xia34-cold-start-with-legacy-pending-route", async () => {
		const current = await byLabel("island");
		// Close.click() can resolve before the Settings webview is destroyed.
		// Otherwise its storage listener can consume the fixture before boot.
		await until(async () => {
			for (const context of browser.contexts()) {
				for (const page of context.pages()) {
					const label = await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null);
					if (label === "settings" && !page.isClosed()) return false;
				}
			}
			return true;
		}, "Previous Settings webview did not close before cold-start setup", 10000);
		const pending = () => localStorage.setItem("settings_navigate", "/plugins/com.island.pomodoro");
		await current.evaluate(() => localStorage.setItem("qa_cold_start_profile", "retained"));
		await current.evaluate(pending);
		assert.equal(await current.evaluate(() => localStorage.getItem("settings_navigate")), "/plugins/com.island.pomodoro", "Old route must exist before restart");
		// Fully terminate the installed executable, retaining the WebView2 profile.
		const existingBrowser = browser;
		const stop = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
			'$ErrorActionPreference = "Stop"; $copies = @(Get-Process | Where-Object { $_.Path -eq $env:ISLAND_QA_EXE }); foreach ($copy in $copies) { Stop-Process -InputObject $copy -Force; if (!$copy.WaitForExit(5000)) { throw "Installed process did not exit" } }'
		], { encoding: "utf8", timeout: 12000 });
		assert.equal(stop.status, 0, stop.error?.message || stop.stderr);
		await until(() => !existingBrowser.isConnected(), "Prior WebView2 connection did not close", 15000);
		app = spawn(exe, [], { env, cwd: path.dirname(exe), stdio: ["ignore", "pipe", "pipe"] });
		app.on("error", (err) => failures.push(String(err)));
		browser = await until(
			() => chromium.connectOverCDP("http://127.0.0.1:" + port, { timeout: 2000 }).catch(() => null),
			"Could not connect after cold start", 60000,
		);
		const fresh = await byLabel("island");
		await fresh.locator("[data-island-surface]").waitFor({ state: "visible", timeout: 7000 });
		assert.equal(await fresh.evaluate(() => localStorage.getItem("qa_cold_start_profile")), "retained", "Reopened app must use the same persisted WebView profile");
		await fresh.evaluate(() => localStorage.removeItem("qa_cold_start_profile"));
		assert.equal(await fresh.evaluate(() => localStorage.getItem("settings_navigate")), null);
		const peeked = await fresh.evaluate(() => new Promise((resolve) => {
			const seen = () => !!document.querySelector("[data-pomodoro-panel]");
			if (seen()) return resolve(true);
			const timer = setTimeout(() => {
				observer.disconnect();
				resolve(seen());
			}, 4200);
			const observer = new MutationObserver((records) => {
				if (!seen() && !records.some((record) => Array.from(record.addedNodes).some((node) =>
					node instanceof Element && (node.matches("[data-pomodoro-panel]") || !!node.querySelector("[data-pomodoro-panel]"))
				))) return;
				clearTimeout(timer);
				observer.disconnect();
				resolve(true);
			});
			observer.observe(document.documentElement, { childList: true, subtree: true });
		}));
		assert.equal(peeked, false, "A restored idle Pomodoro must never open the panel on cold start");
		for (const context of browser.contexts()) {
			for (const page of context.pages()) {
				const label = await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null);
				assert.notEqual(label, "settings", "A cold start must not show Settings on its own");
			}
		}

		// Starting the already-running app with no Settings window creates a
		// new one; that webview must ignore even a pending route in this session.
		await fresh.evaluate(pending);
		const second = spawn(exe, [], { env, stdio: "ignore" });
		await until(() => second.exitCode !== null, "Second process did not exit as a single instance");
		const home = await byLabel("settings");
		await home.getByRole("heading", { name: "General", exact: true }).first().waitFor({ state: "visible", timeout: 7000 });
		assert.equal(await home.evaluate(() => localStorage.getItem("settings_navigate")), null);
		await screenshot(home, "xia34-cold-start-general");
		return { coldStartupNoSettings: true, noPomodoroPanel: true, newSettingsWindowOpensGeneral: true };
	});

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
