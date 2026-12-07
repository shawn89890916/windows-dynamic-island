import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(path.join(process.env.ISLAND_AVOIDANCE_PLAYWRIGHT, "package.json"))("playwright-core");
const evidence = path.resolve("smart-avoidance-evidence");
await mkdir(evidence, { recursive: true });

const input = spawn("powershell.exe", ["-NoProfile", "-File", ".github/qa/smart-avoidance-input.ps1"], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
const lines = createInterface({ input: input.stdout })[Symbol.asyncIterator]();
assert.equal((await lines.next()).value, "READY");
async function win(op, args = {}) {
	input.stdin.write(JSON.stringify({ op, ...args }) + "\n");
	const { value } = await lines.next();
	const response = JSON.parse(value);
	assert.equal(response.error, undefined);
	return response.value;
}
const move = (...points) => win("move", { points: points.map(([x, y, ms = 45]) => ({ x: Math.round(x), y: Math.round(y), ms })) });
const key = (keys, down) => win("key", { keys, down });
const button = (down) => win("button", { down });
const click = async () => { await button(true); await button(false); };
const focus = async () => { await win("focus"); await sleep(150); };
const chord = [0x11, 0x12, 0x10, 0x4a];
const reveal = [0x11, 0x12, 0x10, 0x4b];
const screen = await win("screen");
const results = { screen, sizes: {}, performance: {}, cases: [] };
const log = [];
const port = 9229;
let running;
let driver;
let page;

async function until(probe, message, timeout = 12000) {
	const end = Date.now() + timeout;
	let last;
	while (Date.now() < end) {
		try {
			const result = await probe();
			if (result) return result;
		} catch (cause) { last = cause; }
		await sleep(60);
	}
	throw new Error(message, { cause: last });
}

function save() {
	return writeFile(path.join(evidence, "results.json"), JSON.stringify(results, null, 2));
}

async function check(name, run) {
	try {
		await run();
		results.cases.push({ name, result: "pass" });
		console.log("PASS", name);
	} catch (error) {
		results.cases.push({ name, result: "fail", error: String(error), snapshot: await snapshot().catch(() => null) });
		console.error("FAIL", name, String(error));
		await page?.screenshot({ path: path.join(evidence, name.replaceAll(/[^a-z0-9]+/gi, "-") + ".png"), timeout: 2000 }).catch(() => {});
	} finally {
		await key([...chord, 0x4b].reverse(), false).catch(() => {});
		await button(false).catch(() => {});
		await move([screen.x + screen.width / 2, screen.y + 300, 550]).catch(() => {});
		await save();
	}
}

const invoke = (cmd, payload = {}) => page.evaluate(({ cmd, payload }) => window.__TAURI_INTERNALS__.invoke(cmd, payload), { cmd, payload });
const snapshot = () => invoke("diagnostics_snapshot");
const set = (key, value) => invoke("set_setting", { key, value });
const host = async (label) => until(async () => {
	const p = await snapshot();
	return p.windows.find((window) => window.label === label);
}, "Missing native island window");
const islandWindowVisible = async () => (await host("island")).visible;
const state = async (name) => until(async () => {
	const s = (await snapshot()).avoidance;
	return s?.hidden === name && s.clickThrough === (name !== "visible") ? s : false;
}, "Expected avoidance state " + name, 3300);
const mode = async (...modes) => until(async () => modes.includes((await snapshot()).island.mode), "Island mode " + modes.join("/"));

async function bounds(selector = "[data-island-surface]") {
	const box = await page.locator(selector).first().boundingBox();
	assert.ok(box && box.width > 0 && box.height > 0);
	const win = await host("island");
	assert.ok(win.dpiScale);
	const d = win.dpiScale;
	return { left: win.x + box.x * d, right: win.x + (box.x + box.width) * d, top: win.y + box.y * d, bottom: win.y + (box.y + box.height) * d, d };
}

async function stop() {
	if (!running) return;
	driver?.disconnect?.();
	const pid = running.pid;
	if (pid) spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
	await until(() => running.exitCode !== null || running.signalCode !== null, "Island process did not exit", 4000).catch(() => {});
	running = undefined;
	driver = undefined;
	page = undefined;
}

async function start(name, exe) {
	const config = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
	await mkdir(config, { recursive: true });
	await writeFile(path.join(config, "settings.json"), JSON.stringify({
		"app.language": "en",
		"app.automaticUpdates": false,
		"appearance.style": "dynamic",
		"island.hideInFullscreen": false,
		"island.expandOnHover": false,
		"island.taskCount": 5,
		"island.avoidance.enabled": false,
		"island.avoidance.holdEnabled": true,
	}));
	running = spawn(exe, [], {
		env: {
			...process.env,
			WEBVIEW2_USER_DATA_FOLDER: path.join(process.env.RUNNER_TEMP, "avoidance-webview-" + name),
			WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port + " --remote-debugging-address=127.0.0.1",
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	running.stdout.on("data", (data) => log.push(String(data)));
	running.stderr.on("data", (data) => log.push(String(data)));
	const endpoint = "http://127.0.0.1:" + port;
	await until(async () => (await fetch(endpoint + "/json/version")).ok, "Packaged WebView CDP did not start", 28000);
	driver = await chromium.connectOverCDP(endpoint);
	page = await until(async () => {
		for (const p of driver.contexts().flatMap((context) => context.pages())) {
			if (await p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label === "island").catch(() => false)) return p;
		}
		return null;
	}, "Island WebView did not start");
	await page.locator("[data-island-surface]").waitFor({ state: "visible", timeout: 12000 });
	await focus();
}

async function performanceSample(ms, moving) {
	await move([screen.x + 140, screen.y + 240]);
	const before = await win("metrics", { pid: running.pid });
	const start = Date.now();
	if (moving) {
		const points = Array.from({ length: ms / 50 }, (_, i) => [screen.x + 140 + (i % 14) * 15, screen.y + 230 + (i % 4) * 6, 50]);
		await move(...points);
	} else {
		await sleep(ms);
	}
	const wallMs = Date.now() - start;
	const after = await win("metrics", { pid: running.pid });
	return { wallMs, cpuPercentOneCore: (after.cpu - before.cpu) * 100 / wallMs, ...after, cpu: undefined };
}

async function anchors(selector) {
	const b = await bounds(selector);
	return { ...b, center: (b.left + b.right) / 2, middle: (b.top + b.bottom) / 2 };
}

async function approach(b, sign, diagonal, slow = false) {
	const edge = sign > 0 ? b.left : b.right;
	const x = (distance) => edge - sign * distance * b.d;
	await move([x(68), diagonal ? b.bottom + 34 * b.d : b.middle, 100]);
	await move([x(54), diagonal ? b.bottom + 23 * b.d : b.middle, slow ? 120 : 42],
		[x(36), diagonal ? b.bottom + 11 * b.d : b.middle, slow ? 80 : 42],
		[x(18), diagonal ? b.bottom + 6 * b.d : b.middle, 60]);
}

const paths = {
	baseline: process.env.ISLAND_AVOIDANCE_BASELINE,
	candidate: process.env.ISLAND_AVOIDANCE_CANDIDATE,
};
try {
	for (const [name, exe] of Object.entries(paths)) {
		const installer = process.env["ISLAND_AVOIDANCE_" + name.toUpperCase() + "_INSTALLER"];
		results.sizes[name] = { executableBytes: (await stat(exe)).size, installerBytes: (await stat(installer)).size };
		await start(name, exe);
		await sleep(2200);
		results.performance[name] = { disabledIdle: await performanceSample(6000, false), disabledMoving: await performanceSample(6000, true) };
		await set("island.avoidance.enabled", true);
		await sleep(650);
		results.performance[name].enabledIdle = await performanceSample(6000, false);
		results.performance[name].enabledMoving = await performanceSample(6000, true);
		await save();
		if (name === "baseline") {
			const b = await anchors();
			await approach(b, 1, true);
			const hiddenBeforeContact = await page.locator("[data-island-surface]").evaluate((element) => Boolean(element.closest("[inert]")));
			results.baselineDiagonal = { hiddenBeforeContact };
			await stop();
		}
	}
	for (const style of ["dynamic", "windows"]) {
		for (const [name, sign, diagonal, slow] of [["left", 1, false, false], ["right", -1, false, true], ["lower-left", 1, true, false], ["lower-right", -1, true, false]]) {
			await check(style + "-" + name, async () => {
				await set("appearance.style", style);
				await set("island.avoidance.enabled", true);
				await focus();
				await mode("idle", "compact");
				const b = await anchors();
				const before = await win("clicks");
				await approach(b, sign, diagonal, slow);
				await state("automatic");
				await move([b.center, b.middle, 580]);
				await state("automatic");
				await click();
				assert.equal(await win("clicks"), before + 1);
				await move([b.center + 300 * b.d, b.middle, 550]);
				await state("automatic");
				await move([b.center + 300 * b.d, screen.y + 195, 150]);
				assert.equal((await snapshot()).avoidance.hidden, "automatic");
				await until(async () => (await snapshot()).avoidance.hidden === "visible", "No safe restore");
			});
		}
		await check(style + "-bottom-approach-clicks-main", async () => {
			await focus();
			const b = await anchors();
			const before = await win("clicks");
			await move([b.center + 19 * b.d, b.bottom + 90 * b.d],
				[b.center + 7 * b.d, b.bottom + 22 * b.d], [b.center, b.middle]);
			await state("visible").catch(async () => assert.equal((await snapshot()).avoidance.hidden, "visible"));
			await click();
			await mode("expanded");
			assert.equal(await win("clicks"), before);
		});
	}
	await check("manual-independent-and-modifier-release", async () => {
		await set("island.avoidance.enabled", false);
		await focus();
		await mode("idle", "compact");
		const b = await anchors();
		await move([b.center, b.bottom + 115 * b.d]);
		await key(chord, true);
		await state("hold");
		await move([b.center, b.middle, 300]);
		const before = await win("clicks");
		await click();
		assert.equal(await win("clicks"), before + 1);
		await key([0x10], false);
		await until(async () => !(await snapshot()).avoidance.shortcutHeld, "Released modifier not detected");
		await state("hold");
		await button(true);
		await move([b.center, b.bottom + 150 * b.d, 650]);
		await state("hold");
		await button(false);
		await until(async () => (await snapshot()).avoidance.hidden === "visible", "Did not restore after bottom drag");
	});
	await check("reveal-expands-and-hold-can-be-disabled", async () => {
		await focus();
		const b = await anchors();
		await key(chord, true);
		await state("hold");
		await key([...chord].reverse(), false);
		await move([b.center, b.middle]);
		await key(reveal, true);
		await key([...reveal].reverse(), false);
		await mode("expanded");
		assert.equal((await snapshot()).avoidance.hidden, "visible");
		await set("island.avoidance.holdEnabled", false);
		await move([b.center, b.bottom + 150 * b.d, 700]);
		await key(chord, true);
		await sleep(350);
		assert.equal((await snapshot()).avoidance.hidden, "visible");
	});
	await check("multi-island bottom click and shared avoidance", async () => {
		await set("appearance.style", "dynamic");
		await set("island.avoidance.enabled", true);
		await mode("idle", "compact");
		// The Rust provider event forwards this object as the event's `data` field.
		const publish = (id, data) => invoke("plugin:event|emit", { event: "provider://update", payload: { id, data } });
		// Give each native island a deterministic activity without an outside service.
		const positionAt = Date.now();
		await publish("music", { available: true, playing: true, title: "Fixture Track", artist: "Island QA", appId: "qa", appName: "QA", durationMs: 240000, positionAt, positionMs: 1000 });
		await publish("activities", { items: [{ id: "qa-test", title: "Fixture Activity", priority: 80, source: "api", updatedAt: positionAt }] });
		await page.locator("[data-island-secondary-bubble]").first().waitFor({ state: "visible", timeout: 5000 });
		await focus();
		const side = await anchors("[data-island-secondary-bubble]");
		const main = await anchors();
		const sign = side.center < main.center ? 1 : -1;
		await approach(side, sign, false);
		await state("automatic");
		assert.ok(await page.locator("[data-island-secondary-bubble]").first().evaluate((element) => element.closest("[inert]") !== null));
		await move([side.center + 5 * side.d, side.bottom + 91 * side.d, 650]);
		await until(async () => (await snapshot()).avoidance.hidden === "visible", "Side island did not restore");
		await move([side.center + 10 * side.d, side.bottom + 18 * side.d], [side.center, side.middle]);
		await click();
		await mode("expanded");
		await publish("activities", { items: [] });
		await publish("music", { available: false, playing: false });
		const expanded = await anchors();
		await move([expanded.center, expanded.bottom + 82 * expanded.d, 350], [expanded.center, expanded.middle]);
		await click();
		await mode("idle", "compact");
	});
	await check("fullscreen and tray visibility keep priority over reveal", async () => {
		await set("island.avoidance.holdEnabled", true);
		await set("island.hideInFullscreen", true);
		try {
			await win("fullscreen", { active: true });
			await until(async () => !(await islandWindowVisible()), "Island window stayed visible in fullscreen");
			await key(reveal, true);
			await key([...reveal].reverse(), false);
			assert.equal(await islandWindowVisible(), false, "Reveal must not override fullscreen hiding");
		} finally {
			await win("fullscreen", { active: false });
			await set("island.hideInFullscreen", false);
		}
		await until(islandWindowVisible, "Island did not return after fullscreen ended");
		await set("island.hidden", true);
		try {
			await until(async () => !(await islandWindowVisible()), "Manual tray hide did not hide the island window");
			await key(reveal, true);
			await key([...reveal].reverse(), false);
			assert.equal(await islandWindowVisible(), false, "Reveal must not override manual tray hiding");
		} finally {
			await set("island.hidden", false);
		}
		await until(islandWindowVisible, "Island did not return after manual tray hiding ended");
	});
	await check("Edge tab clicks pass through the hidden island", async () => {
		await set("appearance.style", "windows");
		await set("island.avoidance.enabled", true);
		await focus();
		if ((await snapshot()).island.mode === "expanded") {
			const expanded = await anchors();
			await move([expanded.center, expanded.bottom + 82 * expanded.d], [expanded.center, expanded.middle]);
			await click();
		}
		await mode("idle", "compact");
		const edge = await chromium.launch({ channel: "msedge", headless: false, ignoreDefaultArgs: ["--enable-automation"], args: ["--start-maximized", "--no-first-run"] });
		try {
			const context = await edge.newContext({ viewport: null });
			const tabs = [];
			for (let i = 0; i < 11; i++) {
				const tab = await context.newPage();
				await tab.setContent("<title>Island QA tab " + i + "</title>");
				tabs.push(tab);
			}
			const first = tabs[0];
			await first.bringToFront();
			const session = await context.newCDPSession(first);
			const { windowId } = await session.send("Browser.getWindowForTarget");
			await session.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "maximized" } });
			await sleep(300);
			const b = await anchors();
			const tabY = Math.max(screen.y + 16 * b.d, b.top + 5 * b.d);
			await approach({ ...b, middle: tabY }, 1, false);
			await state("automatic");
			// Click a known non-active tab toward the left side of the tab strip.
			// The previous island-center coordinate could land on the active tab,
			// making the visibility assertion independent of click-through.
			const tabX = screen.x + Math.min(screen.width * 0.28, 280 * b.d);
			await move([tabX, tabY]);
			await click();
			await until(async () => (await first.evaluate(() => document.visibilityState)) === "hidden", `Native Edge tab click did not switch tabs at ${tabX},${tabY}; bounds=${JSON.stringify(await session.send("Browser.getWindowBounds", { windowId }))}`);
		} finally {
			await edge.close();
		}
	});
	await check("steady-state-handles", async () => {
		await set("island.avoidance.enabled", true);
		const before = await win("metrics", { pid: running.pid });
		const started = Date.now();
		for (let i = 0; i < 12; i++) {
			await performanceSample(3000, true);
			await sleep(700);
		}
		const after = await win("metrics", { pid: running.pid });
		results.performance.stability = { wallMs: Date.now() - started, before, after };
		assert.ok(after.handles - before.handles < 100, "Unexpected process handle growth");
	});
} catch (error) {
	results.error = String(error);
	console.error(error);
} finally {
	await stop();
	input.stdin.end();
	await writeFile(path.join(evidence, "application.log"), log.join(""));
	await save();
	console.log(JSON.stringify(results, null, 2));
	if (results.error || results.cases.some(({ result }) => result === "fail")) process.exitCode = 1;
}
