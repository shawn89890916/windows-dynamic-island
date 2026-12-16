import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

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
					if (response.error || response.result?.exceptionDetails) reject(Error(response.error?.message || response.result?.result?.description || response.result?.exceptionDetails?.text || "WebView evaluation failed"));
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
			const readPair = () =>
				view.evalCode(
					'(()=>{const m=document.querySelector("[data-swipe-surface]");const p=document.querySelector("[data-pet-native-target]");if(!m||!p)return null;return {y:Math.abs(m.getBoundingClientRect().bottom-p.getBoundingClientRect().bottom),away:!!p.querySelector("button"),portrait:!!p.querySelector("img")};})()',
				);
			await waitFor(async () => (await readPair())?.away === true, "real native drop target after startup permission");
			await view.evalCode('document.querySelector("[data-pet-native-target] button").click(); true');
			const pair = await waitFor(async () => {
				const value = await readPair();
				return value && value.away === false && value.y < 0.5 && value;
			}, "original pet docks in a bottom-aligned split island");
			assert.equal(pair.portrait, false);
			await view.evalCode('window.dispatchEvent(new CustomEvent("island-coopanion-host",{detail:"release"})); true');
			await waitFor(async () => (await readPair())?.away === true, "original pet releases to desktop");
			await invoke(view, "coopanion_control", { action: "stop", data: {} });
			await invoke(settings, "plugin_save_settings", {
				plugins: [entry],
				expected: [{ ...entry, customSettings: { allowSidecar: true } }],
			});
			await rename(tree, archived);
			assert.equal(await invoke(settings, "coopanion_provision", { action: "status" }), "missing");
			assert.equal(await invoke(settings, "coopanion_provision", { action: "install" }), "installed");
			assert.equal(await invoke(settings, "coopanion_provision", { action: "status" }), "present");
			assert.ok((await lstat(join(tree, "Coopanion.exe"))).isFile());
			assert.equal(await readFile(note, "utf8"), stub);
			assert.equal(await view.evalCode('Boolean(document.querySelector("[data-pet-native-target]"))'), false);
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
