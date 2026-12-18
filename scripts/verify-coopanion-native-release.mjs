import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkVisibility } from "./verify-wolf-signed-flow.mjs";

const exe = process.env.ISLAND_QA_EXE;
const plugin = process.env.ISLAND_QA_PLUGIN;
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.ok(exe && plugin);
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

const fullPath = join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion");
const tree = join(fullPath, "portable");
const archived = join(fullPath, "qa-migrated-portable");
const note = join(fullPath, "profile", "upgrade-proof.txt");
const stub = "kept-original-desktop-pet-profile";
await mkdir(join(fullPath, "profile"), { recursive: true });
await writeFile(note, stub);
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
		const state = await invoke(view, "get_settings");
		assert.equal(state["test.upgrade.sentinel"], "keep");
		assert.equal(await view.evalCode('Boolean(document.querySelector("[data-pet-side-island]"))'), false);
		await invoke(view, "open_settings");
		const settings = await waitFor(() => getView("settings"), "installed settings");
		try {
			const loaded = await invoke(settings, "plugin_import", { content: await readFile(plugin, "utf8") });
			const entry = {
				manifest: loaded.manifest,
				packageSha256: loaded.sha256,
				installedAt: Date.now(),
				source: "marketplace",
				enabled: true,
				customSettings: { allowSidecar: false },
			};
			await invoke(settings, "plugin_save_settings", { plugins: [entry], expected: [] });
			assert.equal(await invoke(settings, "coopanion_provision", { action: "status" }), "update");
			const go =
				'localStorage.setItem("settings_navigate","/plugins/com.island.coopanion");window.dispatchEvent(new StorageEvent("storage",{key:"settings_navigate"}));true';
			await settings.evalCode(go);
			await waitFor(
				() =>
					settings.evalCode(
						'Boolean([...document.querySelectorAll("button")].find(e=>/Update desktop pet|更新桌宠/.test(e.textContent)))',
					),
				"localized real update action",
			);
			await settings.evalCode(`(() => {
				const outcomes={success:/Desktop pet updated|桌宠已更新/, error:/couldn.t be installed|Free up space|桌宠未安装|请腾出/};
				const observed = window.__islandQaObserved = {};
				new MutationObserver(() => {
					const body = document.body.innerText;
					if (outcomes.success.test(body)) observed.success=true;
					if (outcomes.error.test(body)) observed.error=[...body.split(String.fromCharCode(10))].find(s=>outcomes.error.test(s));
				}).observe(document.body,{subtree:true,childList:true,characterData:true});
				const button=[...document.querySelectorAll("button")].find(e=>/^(Update desktop pet|更新桌宠)$/.test(e.textContent.trim()));
				if(!button || button.disabled) throw Error("Exact update action is not available");
				button.click();
				return true;
			})()`);
			const outcome = await waitFor(
				async () => settings.evalCode("window.__islandQaObserved?.error || window.__islandQaObserved?.success"),
				"visible completion of the actual offline desktop pet update",
				210_000,
			);
			assert.equal(outcome, true, "the upgrade UI must report success rather than a handled error");
			assert.equal(await invoke(settings, "coopanion_provision", { action: "status" }), "present");
			assert.equal(await readFile(note, "utf8"), stub);
			assert.equal(await view.evalCode('Boolean(document.querySelector("[data-pet-native-target]"))'), false);
			await invoke(settings, "plugin_save_settings", {
				plugins: [{ ...entry, customSettings: { allowSidecar: true } }],
				expected: [entry],
			});
			await invoke(settings, "set_setting", { key: "module.notifications.enabled", value: false });
			await invoke(settings, "set_setting", { key: "module.monitor.enabled", value: true });
			await invoke(settings, "set_setting", { key: "appearance.style", value: "windows" });
			const readPair = () =>
				view.evalCode(
					'(() => {const m=document.querySelector("[data-island-surface]"),p=document.querySelector("[data-pet-native-target]");if(!m||!p)return null;const a=m.getBoundingClientRect(),b=p.getBoundingClientRect();return {x:b.x+screenX,top:b.y+screenY,y:Math.abs(a.bottom-b.bottom),away:!!p.querySelector("button"),portrait:!!p.querySelector("img"),paint:p.hasAttribute("data-hit-visual"),w:b.width,h:b.height,mainH:a.height,txt:m.textContent};})()',
				);
			await waitFor(async () => (await readPair())?.away === true, "real native drop target after startup permission");
			await view.evalCode('document.querySelector("[data-pet-native-target] button").click(); true');
			const pair = await waitFor(async () => {
				const value = await readPair();
				return value && value.away === false && value.y < 0.5 && value;
			}, "original pet docks in a bottom-aligned split island");
			assert.equal(pair.portrait, false);
			assert.equal(pair.paint, true);
			assert(pair.w / pair.h > 1.15 && pair.w / pair.h < 1.24, "complete reference-shaped pet island");
			const yyq = process.env.ISLAND_QA_YYQ === "true" ? await import("./verify-pet-yyq.mjs") : null;
			if (yyq) await yyq.verifyYYQ({ view, invoke, waitFor, mode: "ordinary" });
			const previous = (await invoke(view, "get_snapshot")).activities;
			const alert = {
				id: "system.monitor.memory",
				source: "monitor",
				title: "Signed candidate QA alert",
				subtitle: "Synthetic only",
				icon: "warning",
				progress: 0.93,
				priority: 75,
				color: "#FFAA57",
				style: "standard",
				expand: true,
				updatedAt: Date.now(),
				expiresAt: Date.now() + 30000,
			};
			const push = (data) =>
				invoke(view, "plugin:event|emit", { event: "provider://update", payload: { id: "activities", data } });
			await waitFor(
				async () => {
					await push({ ...previous, items: [alert] });
					await sleep(350);
					const x = await readPair();
					const anchor =
						process.env.ISLAND_QA_PET_GEOMETRY === "true"
							? x &&
								x.x > pair.x + 3 &&
								Math.abs(x.top - pair.top) < 0.5 &&
								Math.abs(x.w - pair.w) < 0.5 &&
								Math.abs(x.h - pair.h) < 0.5
							: x && x.y <= 0.5;
					return x?.mainH > pair.mainH + 16 && x.txt.includes(alert.title) && anchor && x.paint && !x.away;
				},
				"expanded alert keeps stable native pet dimensions and the intended vertical anchor",
				18000,
			);
			await push(previous);
			const originalWindows = () =>
				execFileSync(
					"powershell.exe",
					[
						"-NoProfile",
						"-Command",
						'$path = Join-Path $env:LOCALAPPDATA "com.heyyczer.dynamicisland/coopanion/portable/Coopanion.exe"; Get-Process Coopanion -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $path -and $_.MainWindowTitle -eq "Coopanion" -and $_.MainWindowHandle -ne 0 } | Select-Object -ExpandProperty MainWindowHandle; exit 0',
					],
					{ windowsHide: true, encoding: "utf8" },
				)
					.trim()
					.split(/\s+/)
					.filter(Boolean);
			const stale = new Set(originalWindows());
			await waitFor(
				() =>
					settings.evalCode(
						'Boolean([...document.querySelectorAll("button")].find(b=>/^(Open|打开)$/.test(b.textContent.trim())&&/Starry Wolf settings|星星小狼设置/.test(b.parentElement.parentElement.textContent)))',
					),
				"single full native Coopanion settings entry",
			);
			assert(
				await settings.evalCode(
					'(()=>{const b=[...document.querySelectorAll("button")].find(b=>/^(Open|打开)$/.test(b.textContent.trim())&&/Starry Wolf settings|星星小狼设置/.test(b.parentElement.parentElement.textContent));if(!b||b.disabled)return false;b.click();return true;})()',
				),
			);
			await waitFor(
				() => originalWindows().find((hwnd) => !stale.has(hwnd)),
				"new full original Coopanion settings HWND, not Dress up",
				24000,
			);
			console.log("Signed build: compact and expanded split island geometry and full original settings HWND verified.");
			execFileSync(
				"powershell.exe",
				[
					"-NoProfile",
					"-Command",
					'$path=Join-Path $env:LOCALAPPDATA "com.heyyczer.dynamicisland/coopanion/portable/Coopanion.exe"; Get-Process Coopanion -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $path -and $_.MainWindowTitle -eq "Coopanion" -and $_.MainWindowHandle -ne 0} | ForEach-Object {[void]$_.CloseMainWindow()}; exit 0',
				],
				{ windowsHide: true },
			);
			await waitFor(() => originalWindows().length === 0, "explicitly close the verified native settings dialog");
			await waitFor(
				async () => {
					const value = await readPair();
					return value && !value.away && !value.txt.includes(alert.title) && value.y < 0.5;
				},
				"normal dock after dismissing the synthetic alert",
				15000,
			);
			const display = await view.evalCode(
				'(()=>{const r=document.querySelector("[data-pet-native-target]").getBoundingClientRect();return {x:Math.round(screenX+r.x),y:Math.round(screenY+r.y),width:Math.round(r.width),height:Math.round(r.height)}})()',
			);
			assert(display.width > 12 && display.height > 12, "valid current native target");
			await view.evalCode(
				'(()=>{const api=window.__TAURI_INTERNALS__;const id=api.transformCallback(event=>{if(typeof event.payload?.docked==="boolean")window.islandQaActualNativeState=event.payload;});return api.invoke("plugin:event|listen",{event:"coopanion://state",target:{kind:"Any"},handler:id});})()',
			);
			await invoke(view, "coopanion_control", {
				action: "release",
				data: { islandRect: display, impulse: { vx: 120, vy: 100 } },
			});
			await waitFor(
				() => view.evalCode("window.islandQaActualNativeState?.docked === false"),
				"authenticated native window released to desktop",
				14000,
			);
			await waitFor(
				async () => (await readPair())?.away === true,
				"native state restores the separate recall affordance",
				14000,
			);
			await checkVisibility({ view, settings, invoke, readPair, waitFor, sleep }, false);
			await view.evalCode('document.querySelector("[data-pet-native-target] button").click(); true');
			await waitFor(
				async () => {
					const value = await readPair();
					return value && !value.away && value.y < 0.5 && value.paint;
				},
				"native pet returns and settles on the same bottom-aligned capsule",
				15000,
			);
			await checkVisibility({ view, settings, invoke, readPair, waitFor, sleep }, true);
			console.log("Signed build native release and round-trip recall verified.");
			await invoke(view, "coopanion_control", { action: "stop", data: {} });
			await invoke(settings, "plugin_save_settings", {
				plugins: [entry],
				expected: [{ ...entry, customSettings: { allowSidecar: true } }],
			});
			// Windows may retain the runtime directory briefly after stop returns.
			for (let attempt = 0; ; attempt++) {
				try {
					await rename(tree, archived);
					break;
				} catch (error) {
					if (!["EPERM", "EBUSY"].includes(error.code) || attempt >= 20) throw error;
					await sleep(250);
				}
			}
			assert.equal(await invoke(settings, "coopanion_provision", { action: "status" }), "missing");
			assert.equal(await invoke(settings, "coopanion_provision", { action: "install" }), "installed");
			assert.equal(await invoke(settings, "coopanion_provision", { action: "status" }), "present");
			assert.ok((await lstat(join(tree, "Coopanion.exe"))).isFile());
			assert.equal(await readFile(note, "utf8"), stub);
			assert.equal(await view.evalCode('Boolean(document.querySelector("[data-pet-native-target]"))'), false);
			if (yyq) {
				await invoke(settings, "plugin_save_settings", {
					plugins: [{ ...entry, customSettings: { allowSidecar: true } }],
					expected: [entry],
				});
				await yyq.verifyYYQ({ view, invoke, waitFor, mode: "ordinary fresh runtime" });
				await invoke(view, "coopanion_control", { action: "stop", data: {} });
			}
			console.log(
				"Exact signed update; offline conversion; separate launch permission; native park/release; fresh pinned runtime install; profile unchanged.",
			);
		} finally {
			settings.close();
		}
	} finally {
		view.close();
	}
} finally {
	if (child.pid && child.exitCode === null)
		try {
			execFileSync(join(process.env.SystemRoot, "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], {
				windowsHide: true,
				stdio: "ignore",
			});
		} catch {}
}
