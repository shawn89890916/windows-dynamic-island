import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const exe = process.env.ISLAND_QA_EXE;
const mode = process.argv[2];
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.ok(exe && ["fresh", "again", "predecessor", "restricted", "invalid", "disabled"].includes(mode));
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
					if (response.error || response.result?.exceptionDetails) reject(Error("WebView evaluation failed"));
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

const child = spawn(exe, [], {
	windowsHide: true,
	stdio: "ignore",
	env: {
		...process.env,
		WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-address=127.0.0.1 --remote-debugging-port=48357",
	},
});
try {
	const view = await waitFor(() => getView("island"), "installed signed Island");
	try {
		if (mode === "disabled") {
			await sleep(5000);
			const pet = (await invoke(view, "get_settings"))["plugins.installed"][0];
			assert.equal(pet.enabled, false);
			assert.equal(pet.customSettings.allowSidecar, false);
			assert.equal(await view.evalCode('Boolean(document.querySelector("[data-pet-native-target]"))'), false);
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
			const upgraded = process.env.ISLAND_QA_LXK_UPGRADE === "true" && mode === "again";
			const expectedFigure = upgraded ? "coo" : mode === "again" ? "lxk" : "ruian-wolf";
			if (upgraded) {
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
					await settings.evalCode(`(() => {
						const seen = window.__qaUpdateMessages = new Set();
						const signals = [/Desktop pet updated|桌宠已更新/, /couldn.t be installed|Free up space|桌宠未安装|请腾出/, /Existing files|Could not download|关闭正在运行|close.*desktop pet|doesn.t match|restricted/i, /Updating desktop pet|正在更新桌宠/];
						const observer = new MutationObserver(() => {
							for (let i=0; i<signals.length; i++) if (signals[i].test(document.body.innerText)) seen.add(i);
						});
						observer.observe(document.body,{subtree:true,childList:true,characterData:true});
						${offer}.click();
						return true;
					})()`);
					try {
						await waitFor(
							async () => (await invoke(settings, "coopanion_provision", { action: "status" })) === "present",
							"verified LXK asset update through real settings",
							90000,
						);
					} catch (error) {
						const signals = await settings.evalCode("Array.from(window.__qaUpdateMessages ?? [])").catch(() => []);
						console.log(
							"UI observed [success,disk-or-install-failure,existing-network-lock,activity] indices:",
							signals,
						);
						const current = await invoke(settings, "coopanion_provision", { action: "status" }).catch(
							() => "unavailable",
						);
						const native = await invoke(view, "coopanion_control", { action: "state", data: {} }).catch(() => null);
						console.log("Actual runtime status after click", current, { native: native?.nativeDock ?? false });
						const stop = await invoke(view, "coopanion_control", { action: "stop", data: {} }).then(
							() => true,
							() => false,
						);
						console.log(
							"Diagnostic only: explicitly stop the existing managed pet without modifying permission:",
							stop,
						);
						const second = await settings
							.evalCode(`window.__TAURI_INTERNALS__.invoke("coopanion_provision",{action:"update"}).then(
							value => ["updated","present","installed"].includes(value) ? value : "other-success",
							error => {
								const code=String(error);
								return ["checksum","busy","disk","disk-space","existing-invalid","unsupported-local","network","unavailable"].includes(code) ? code : "other-error";
							})`)
							.catch(() => "ipc-unavailable");
						console.log("Diagnostic only: exact rejection/result after stopping the managed pet", second);
						throw error;
					}
					await waitFor(async () => {
						const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
						return state?.nativeDock && !state.hidden && state.figure === expectedFigure;
					}, "settings update restarts the prior authorized pet with its existing figure");
					console.log("Verified real settings update installed LXK and restarted original selection", expectedFigure);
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
			const { verifyLxk } = await import("./verify-pet-lxk.mjs");
			await verifyLxk({ view, invoke, waitFor, mode });
			await invoke(view, "coopanion_control", { action: "stop", data: {} });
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
	if (child.pid && child.exitCode === null)
		try {
			execFileSync(join(process.env.SystemRoot, "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], {
				stdio: "ignore",
			});
		} catch {}
}
