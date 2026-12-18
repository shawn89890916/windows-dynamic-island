import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const exe = process.env.ISLAND_QA_EXE;
const mode = process.argv[2];
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.ok(
	exe && ["fresh", "again", "predecessor", "restricted", "invalid", "disabled", "hidden-restart"].includes(mode),
);
const debug = "http://127.0.0.1:48357";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(fn, desc, timeoutMs = 75_000) {
	for (const end = Date.now() + timeoutMs; Date.now() < end; ) {
		try {
			const value = await fn();
			if (value) return value;
		} catch {}
		await sleep(350);
	}
	throw Error(`Timed out: ${desc}`);
}
async function connect(page) {
	const ws = new WebSocket(page.webSocketDebuggerUrl);
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
	});
	let seq = 0;
	const pending = new Map();
	ws.onmessage = ({ data }) => {
		const message = JSON.parse(data);
		pending.get(message.id)?.(message);
		pending.delete(message.id);
	};
	return {
		close: () => ws.close(),
		evalCode: (expression) =>
			new Promise((resolve, reject) => {
				const id = ++seq;
				pending.set(id, (response) => {
					if (response.error || response.result?.exceptionDetails)
						reject(
							Error(
								response.result?.exceptionDetails?.exception?.description ??
									response.error?.message ??
									"WebView evaluation failed",
							),
						);
					else resolve(response.result.result.value);
				});
				ws.send(
					JSON.stringify({
						id,
						method: "Runtime.evaluate",
						params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
					}),
				);
			}),
	};
}
async function getView(label) {
	for (const page of await (await fetch(`${debug}/json/list`)).json()) {
		if (page.type !== "page") continue;
		const view = await connect(page);
		if (await view.evalCode(`window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label === ${JSON.stringify(label)}`))
			return view;
		view.close();
	}
}
const invoke = (view, command, args = {}) =>
	view.evalCode(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`);

const timer = {
	id: "com.island.timer",
	version: "1.1.10",
	sha256: "d957024aa3f94fbe3cc18b523bea8eda9d39214cf05fa9a7e4c5673fabc77f36",
	packageUrl:
		"https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/com.island.timer-1.1.10.island-plugin.json",
};
const updatedTimer = {
	version: "1.2.0",
	sha256: "11ca8e7406fd2bc436a86c7bb669aff4709475d71cd44caead94c1b10b0b5a4d",
};
const timerSettings = { defaultDurationMinutes: 23, soundEnabled: false, completionAlertEnabled: false };
async function seedOfficialOldTimer(view) {
	await invoke(view, "open_settings");
	const settings = await waitFor(() => getView("settings"), "official predecessor Settings");
	try {
		const loaded = await invoke(settings, "plugin_download", { descriptor: timer });
		assert.equal(loaded.sha256, timer.sha256);
		assert.equal(loaded.manifest.version, timer.version);
		const plugins = (await invoke(settings, "get_settings"))["plugins.installed"];
		assert(!plugins.some((plugin) => plugin.manifest.id === timer.id), "test profile did not already contain Timer");
		await invoke(settings, "set_setting", {
			key: "plugins.installed",
			value: [
				...plugins,
				{
					source: "marketplace",
					enabled: false,
					installedAt: 1735600000000,
					manifest: loaded.manifest,
					packageSha256: loaded.sha256,
					customSettings: timerSettings,
				},
			],
		});
		await settings.evalCode(
			'setTimeout(()=>document.querySelector(".settings-titlebar button:last-child").click(),100);true',
		);
	} finally {
		settings.close();
	}
}
async function verifyOfficialTimer(view, automaticallyUpdated) {
	const expected = automaticallyUpdated ? updatedTimer : timer;
	const record = await waitFor(
		async () => {
			const plugins = (await invoke(view, "get_settings"))["plugins.installed"];
			const plugin = plugins.find((entry) => entry.manifest.id === timer.id);
			return plugin?.packageSha256 === expected.sha256 && plugin;
		},
		`actual native Timer resolved to ${expected.version}`,
		210000,
	);
	assert.equal(record.manifest.version, expected.version);
	assert.equal(record.enabled, false, "disabled marketplace Timer stays disabled");
	assert.equal(record.source, "marketplace");
	assert.equal(record.installedAt, 1735600000000);
	assert.deepEqual(record.customSettings, timerSettings);
	const nativePackage = await view.evalCode(
		`window.__TAURI_INTERNALS__.invoke("plugin_load", { id: ${JSON.stringify(timer.id)}, sha256: ${JSON.stringify(expected.sha256)} }).then(p => ({version:p.manifest.version,sha:p.sha256}))`,
	);
	assert.deepEqual(nativePackage, { version: expected.version, sha: expected.sha256 });
	console.log(`Verified real marketplace Timer ${expected.version}; disabled and settings preserved`);
}

let oldHostExitedWithoutStoppingPet = false;
const child = spawn(exe, [], {
	windowsHide: true,
	stdio: "ignore",
	env: {
		...process.env,
		WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-address=127.0.0.1 --remote-debugging-port=48357",
	},
});
async function runFixture() {
	try {
		const view = await waitFor(() => getView("island"), "installed signed Island");
		try {
			if (mode === "disabled") {
				await sleep(5000);
				const pet = (await invoke(view, "get_settings"))["plugins.installed"][0];
				assert.equal(pet.enabled, false);
				assert.equal(pet.customSettings.allowSidecar, false);
				assert.equal(await view.evalCode('Boolean(document.querySelector("[data-pet-native-target]"))'), false);
			} else if (mode === "hidden-restart") {
				const control = (action, data = {}) => invoke(view, "coopanion_control", { action, data });
				await waitFor(async () => {
					const state = await control("state");
					return state?.hidden && state.dormant;
				}, "manually hidden preference survives a full Island process restart");
				execFileSync(
					"powershell.exe",
					["-NoProfile", "-NonInteractive", "-File", "scripts/verify-pet-process.ps1", "-ExpectNone"],
					{
						windowsHide: true,
					},
				);
				await control("visibility", { mode: "show" });
				await waitFor(async () => {
					const state = await control("state");
					return state?.visibilityMemoryV1 && state.figure === "lxk" && !state.hidden;
				}, "explicit show launches exactly the saved LXK pet after restart");
				await control("stop");
			} else if (mode === "invalid") {
				const setup = await waitFor(() => getView("settings"), "failed Pet install");
				try {
					await waitFor(
						() => setup.evalCode('document.querySelector("[role=alert]")?.innerText.includes("Existing files")'),
						"invalid runtime kept",
					);
					assert.deepEqual((await invoke(view, "get_settings"))["plugins.installed"], []);
				} finally {
					setup.close();
				}
			} else if (mode === "restricted") {
				const setup = await waitFor(() => getView("settings"), "restricted Pet window");
				try {
					await waitFor(
						() => setup.evalCode('document.querySelector("[role=alert]")?.innerText.includes("restricted")'),
						"restricted mode respected",
					);
					assert.deepEqual((await invoke(view, "get_settings"))["plugins.installed"], []);
				} finally {
					setup.close();
				}
			} else {
				await waitFor(
					async () => {
						const p = (await invoke(view, "get_settings"))["plugins.installed"]?.find(
							(p) => p.manifest.id === "com.island.coopanion",
						);
						return (
							p?.enabled &&
							p.customSettings.allowSidecar === true &&
							p.packageSha256 === "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669"
						);
					},
					"automatic trusted plugin installation without settings clicks",
					300000,
				);
				const badge = process.env.ISLAND_QA_BADGE_RELEASE === "true" ? await import("./verify-ruian-badge.mjs") : null;
				const crest =
					process.env.ISLAND_QA_OFFICIAL_CREST === "true" ? await import("./verify-ruian-official-crest.mjs") : null;
				const upgraded = process.env.ISLAND_QA_LXK_UPGRADE === "true" && mode === "again";
				const yyq = process.env.ISLAND_QA_YYQ === "true" ? await import("./verify-pet-yyq.mjs") : null;
				const reconnect = process.env.ISLAND_QA_RECONNECT === "true";
				const automatic = upgraded && process.env.ISLAND_QA_AUTOMATIC_UPDATE === "true";
				const expectedFigure = upgraded || mode === "again" ? (upgraded && !yyq ? "coo" : "lxk") : "ruian-wolf";
				if (automatic && process.env.ISLAND_QA_EXPECT_LEGACY_HOLD === "true") {
					const root = join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion");
					const beforeRuntime = join(root, "portable/resources/app/app/main.cjs");
					const savedProfile = join(root, "profile", "qa-ruian-existing-profile");
					let lastOutcome;
					const held = await waitFor(async () => {
						const outcome = await view.evalCode(
							`window.__TAURI_INTERNALS__.invoke("coopanion_control", {action:"start",data:{}}).then(value => ({ok: true, dormant: value?.dormant === true}), error => ({ok: false, reason: String(error)}))`,
						);
						const diagnostic = outcome?.ok ? (outcome.dormant ? "dormant" : "unexpected-start") : outcome?.reason;
						if (diagnostic !== lastOutcome) {
							console.log("Legacy exact fixture native outcome:", diagnostic);
							lastOutcome = diagnostic;
						}
						return outcome?.ok === false && outcome.reason === "legacy-managed-in-use";
					}, "persistent old runtime safely reports its required one-time quit");
					assert.ok(held);
					const fingerprint = () =>
						execFileSync(
							"powershell.exe",
							["-NoProfile", "-NonInteractive", "-File", "scripts/verify-pet-process.ps1"],
							{ encoding: "utf8", windowsHide: true },
						).trim();
					const originalPid = fingerprint();
					const originalRuntime = await readFile(beforeRuntime);
					const originalProfile = await readFile(savedProfile);
					await sleep(8_000);
					assert.equal(fingerprint(), originalPid, "the exact old pet was neither restarted nor forcibly closed");
					assert.deepEqual(await readFile(beforeRuntime), originalRuntime, "a held package was not overwritten");
					assert.deepEqual(await readFile(savedProfile), originalProfile, "a held profile was not rewritten");
					console.log(
						"Verified legacy-held guidance and safe deferral: pinned managed PID, bytes and profile preserved",
					);
					if (process.env.ISLAND_QA_LEGACY_GUI_QUIT !== "true") return;
					const knownOwned = (
						await readFile(join(process.env.RUNNER_TEMP, "island-legacy-owned-pet.txt"), "utf8")
					).trim();
					assert.equal(originalPid, knownOwned, "same managed pet proven under v0.9.72");
					execFileSync(
						"powershell.exe",
						[
							"-NoProfile",
							"-NonInteractive",
							"-File",
							"scripts/verify-pet-legacy-quit-ui.ps1",
							"-Expected",
							knownOwned,
							"-AnchorPath",
							join(process.env.RUNNER_TEMP, "island-legacy-owned-target.json"),
						],
						{ stdio: "inherit", windowsHide: true, timeout: 75_000 },
					);
					assert.deepEqual(
						await readFile(savedProfile),
						originalProfile,
						"confirmed legacy Quit did not disturb the profile",
					);
				}
				if (automatic) {
					const module = join(
						process.env.LOCALAPPDATA,
						"com.heyyczer.dynamicisland/coopanion/portable/resources/app/app",
						"main.cjs",
					);
					const digest = async (path) =>
						createHash("sha256")
							.update(await readFile(path))
							.digest("hex");
					const wanted = await digest("src-tauri/coopanion-runtime/host/managed-main.cjs");
					let previous = "";
					const profile = join(process.env.APPDATA, "com.heyyczer.dynamicisland");
					const versions = [
						"update-last-launched",
						"update-notice.pending",
						"plugin-host-upgrade.pending",
						"plugin-host-upgrade.complete",
					];
					const lastSeen = async () => {
						const marks = Object.fromEntries(
							await Promise.all(
								versions.map(async (name) => [
									name,
									(await readFile(join(profile, name), "utf8").catch(() => "")).trim().slice(0, 20),
								]),
							),
						);
						const status = await invoke(view, "coopanion_control", { action: "state", data: {} });
						const settings = await invoke(view, "get_settings");
						const info = JSON.stringify({
							marks,
							automaticChecks: settings["plugins.automaticChecks"],
							deferred: settings["plugins.hostUpgradeDeferred"],
							managedMain: await digest(module).catch(() => null),
							wanted,
							pet: status && {
								figure: status.figure,
								hidden: status.hidden,
								dormant: status.dormant,
								visibilityMemoryV1: status.visibilityMemoryV1,
							},
						});
						if (info !== previous) {
							console.log("Native upgrade public state and pinned module:", info);
							previous = info;
						}
					};
					await waitFor(
						async () => {
							await lastSeen();
							if ((await digest(module)) !== wanted) return false;
							const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
							return state?.visibilityMemoryV1 && !state.hidden && state.figure === expectedFigure;
						},
						"signed host upgrade auto-applies the verified pet component and reconnects without clicks",
						210000,
					);
					console.log("Automatic native component version and active LXK confirmed without Settings or Reconnect");
				} else if (upgraded) {
					if (crest) {
						await crest.verifyCrest("before");
						await crest.testExistingProfile(false);
					}
					if (badge) {
						await badge.verifyBadge(yyq ? "after" : "before");
						await badge.testExistingProfile(false);
					}
					await waitFor(async () => {
						const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
						return state?.nativeDock && !state.hidden && state.figure === expectedFigure;
					}, "old authorized native pet is already running before the update button");
					console.log("Previous Pet skin was active before clicking update", expectedFigure);
					await invoke(view, "open_settings");
					const settings = await waitFor(() => getView("settings"), "ordinary update opens real settings window");
					try {
						assert.equal(await invoke(settings, "coopanion_provision", { action: "status" }), "update");
						await settings.evalCode(
							'localStorage.setItem("settings_navigate","/plugins/com.island.coopanion");window.dispatchEvent(new StorageEvent("storage",{key:"settings_navigate"}));true',
						);
						const offer =
							'[...document.querySelectorAll("button")].find(e=>/^(Update desktop pet|更新桌宠)$/.test(e.textContent.trim())&&!e.disabled)';
						await waitFor(() => settings.evalCode(`Boolean(${offer})`), "localized desktop pet runtime update button");
						await settings.evalCode(`${offer}.click();true`);
						await waitFor(
							async () => (await invoke(settings, "coopanion_provision", { action: "status" })) === "present",
							"verified LXK asset update through real settings",
							210000,
						);
						await waitFor(async () => {
							const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
							return state?.nativeDock && !state.hidden && state.figure === expectedFigure;
						}, "settings update auto-reconnects the prior authorized pet with its existing figure and visibility");
						console.log("Verified automatic pet reconnect and original selection", expectedFigure);
						await settings.evalCode(
							'setTimeout(()=>document.querySelector(".settings-titlebar button:last-child").click(),100);true',
						);
					} finally {
						settings.close();
					}
					await waitFor(async () => {
						const open = await getView("settings");
						open?.close();
						return !open;
					}, "close the real settings after update");
				}
				if (upgraded && reconnect) {
					await invoke(view, "coopanion_control", { action: "visibility", data: { mode: "hide" } });
					await waitFor(async () => {
						const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
						return state?.hidden;
					}, "manually hidden pet remains connected");
					const fingerprint = () =>
						execFileSync(
							"powershell.exe",
							["-NoProfile", "-NonInteractive", "-File", "scripts/verify-pet-process.ps1"],
							{
								encoding: "utf8",
								windowsHide: true,
							},
						).trim();
					const beforeReload = fingerprint();
					await view.evalCode("setTimeout(() => location.reload(), 75); true");
					await sleep(1800);
					await waitFor(async () => {
						const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
						return state?.hidden && state.figure === expectedFigure;
					}, "native connection survives an Island WebView reload");
					assert.equal(fingerprint(), beforeReload, "same original managed pet keeps running during Island reload");
					const state = await invoke(view, "coopanion_control", { action: "start", data: {} });
					assert.equal(state?.hidden, true, "explicit reconnect reuses its authenticated native snapshot");
					assert.equal(fingerprint(), beforeReload, "explicit reconnect neither restarts nor duplicates the pet");
					await invoke(view, "coopanion_control", { action: "visibility", data: { mode: "show" } });
				}
				await waitFor(async () => {
					const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
					if (!state?.nativeDock || state.hidden || state.figure !== expectedFigure) return false;
					console.log("Verified native Starry Wolf", mode, state.figure);
					return true;
				}, "automatic native pet with expected current figure").catch(async (e) => {
					const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
					console.log("Actual native state", state?.figure, state?.nativeDock, state?.hidden);
					throw e;
				});
				await waitFor(
					() =>
						execFileSync("powershell.exe", ["-NoProfile", "-File", "scripts/verify-pet-hwnd.ps1"], {
							encoding: "utf8",
							windowsHide: true,
						}).trim(),
					"automatic native pet window",
				);
				console.log("Verified native pet HWND before any clicks", mode);
				await sleep(3000);
				const inspect = () =>
					view.evalCode(
						'({target:!!document.querySelector("[data-pet-native-target]"),surface:document.querySelector("[data-island-surface]")?.getBoundingClientRect().toJSON(),hit:!!document.querySelector("[data-pet-native-target] button"),hidden:document.hidden})',
					);
				console.log("Pet UI", mode, await inspect());
				await waitFor(async () => (await inspect()).target, "automatic drop target", 25000);
				assert.ok((await inspect()).hit, "automatic desktop pet can return to the island");
				await view.evalCode('document.querySelector("[data-pet-native-target] button").click();true');
				await waitFor(async () => {
					const target = await view.evalCode('Boolean(document.querySelector("[data-pet-native-target]"))');
					const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
					return target && state?.docked && !state.hidden;
				}, "live native companion target");
				assert.equal((await getView("settings"))?.close, undefined, "no settings page left open");
				if (process.env.ISLAND_QA_PET_GEOMETRY === "true" && mode === "fresh") {
					await invoke(view, "set_setting", { key: "appearance.style", value: "windows" });
					const { verifyNativeGeometry } = await import("./verify-pet-geometry-0972.mjs");
					await verifyNativeGeometry({ view, invoke, waitFor, sleep, mode });
				}
				const { verifyLxk } = await import("./verify-pet-lxk.mjs");
				await verifyLxk({ view, invoke, waitFor, mode });
				if (badge) {
					await badge.verifyBadge(mode === "predecessor" && !yyq ? "before" : "after");
					if (mode === "predecessor" || upgraded) await badge.testExistingProfile(mode === "predecessor");
				}
				if (crest) {
					await crest.verifyCrest(mode === "predecessor" && process.env.VERSION !== "0.9.73" ? "before" : "after");
					if (mode === "predecessor" || upgraded) await crest.testExistingProfile(mode === "predecessor");
				}
				if (yyq) {
					// Unlike .69, the .70 predecessor genuinely already contains YYQ.
					await yyq.verifyYYQ({
						view,
						invoke,
						waitFor,
						mode: reconnect && mode === "predecessor" ? "already-bundled" : mode,
						baseline: mode === "predecessor" && process.env.VERSION === "0.9.73" ? "0.9.72" : undefined,
					});
					if (reconnect || mode !== "predecessor") await verifyLxk({ view, invoke, waitFor, mode });
				}
				if (reconnect && mode === "predecessor") await seedOfficialOldTimer(view);
				if (reconnect && upgraded) await verifyOfficialTimer(view, automatic);
				if (automatic) {
					await invoke(view, "coopanion_control", { action: "visibility", data: { mode: "hide" } });
					const file = join(process.env.APPDATA, "com.heyyczer.dynamicisland", "settings.json");
					await waitFor(
						async () => JSON.parse(await readFile(file, "utf8"))["coopanion.manualHidden"] === true,
						"manual hide is saved for the next real native start",
					);
				}
				if (mode === "predecessor" && process.env.ISLAND_QA_KEEP_PREDECESSOR_PET === "true") {
					const snapshot = await invoke(view, "coopanion_control", { action: "state", data: {} });
					assert.equal(
						snapshot?.figure,
						"lxk",
						"old managed pet still live and authenticated before updater-equivalent exit",
					);
					const fingerprint = () =>
						execFileSync(
							"powershell.exe",
							["-NoProfile", "-NonInteractive", "-File", "scripts/verify-pet-process.ps1"],
							{
								encoding: "utf8",
								windowsHide: true,
							},
						).trim();
					const before = fingerprint();
					if (process.env.ISLAND_QA_LEGACY_GUI_QUIT === "true") {
						const anchor = await view.evalCode(`(() => {
							const r = document.querySelector("[data-pet-native-target]").getBoundingClientRect();
							return {x:screenX+r.x,y:screenY+r.y,w:r.width,h:r.height,dpr:devicePixelRatio};
						})()`);
						await writeFile(join(process.env.RUNNER_TEMP, "island-legacy-owned-pet.txt"), before, { flag: "wx" });
						await writeFile(
							join(process.env.RUNNER_TEMP, "island-legacy-owned-target.json"),
							JSON.stringify({ ...anchor, oldIslandPid: child.pid }),
							{
								flag: "wx",
							},
						);
					}
					const exited = once(child, "exit");
					// ONLY the disposable Island GUI. Its already-running pet and Core
					// are not terminated, matching the old updater's skipped Rust hook.
					assert(child.kill(), "legacy Island host exited without its Rust shutdown hook");
					await exited;
					oldHostExitedWithoutStoppingPet = true;
					console.log("Legacy managed pet active immediately before abrupt host exit:", before);
					try {
						console.log("Legacy managed pet remains after Island exits:", fingerprint());
					} catch {
						console.log("Legacy managed pet left on its own after Island exited");
					}
				} else {
					await invoke(view, "coopanion_control", { action: "stop", data: {} });
				}
				if (process.env.VERSION === "0.9.73" && mode !== "predecessor") {
					execFileSync(
						"powershell.exe",
						["-NoProfile", "-NonInteractive", "-File", "scripts/verify-pet-process.ps1", "-ExpectNone"],
						{ windowsHide: true },
					);
					console.log("Verified owned launcher stopped without leaving the renderer behind");
				}
			}
			assert.equal(
				await readFile(join(process.env.APPDATA, "com.heyyczer.dynamicisland", "pet-setup.pending")).then(
					() => true,
					() => false,
				),
				false,
			);
			console.log("Pet edition Windows acceptance passed:", mode);
		} finally {
			view.close();
		}
	} finally {
		if (!oldHostExitedWithoutStoppingPet && child.pid && child.exitCode === null)
			try {
				execFileSync(
					join(process.env.SystemRoot, "System32", "taskkill.exe"),
					["/PID", String(child.pid), "/T", "/F"],
					{
						stdio: "ignore",
					},
				);
			} catch {}
	}
}
await runFixture();
