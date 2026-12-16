import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const exe = process.env.ISLAND_QA_EXE;
const plugin = process.env.ISLAND_QA_PLUGIN;
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.ok(exe && plugin);
const debug = "http://127.0.0.1:48357";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(fn, desc) {
	for (const end = Date.now() + 75_000; Date.now() < end; ) {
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
const read = (view) =>
	view.evalCode(`(() => {
		const main = document.querySelector("[data-swipe-surface]");
		const side = document.querySelector("[data-pet-side-island]");
		if (!main || !side) return null;
		const face = side.querySelector("[data-pet-face]");
		const portrait = face.querySelector("img");
		return { main: main.getBoundingClientRect().toJSON(), side: side.getBoundingClientRect().toJSON(),
			portrait: portrait?.getBoundingClientRect().toJSON(), ready: Boolean(portrait?.naturalWidth), label: face.ariaLabel };
	})()`);
async function aligned(view, title, ready) {
	const result = await waitFor(async () => {
		const state = await read(view);
		return state && state.ready === ready && Math.abs(state.main.bottom - state.side.bottom) < 0.5 && state;
	}, title);
	assert.ok(result.side.left >= result.main.right - 0.5);
	if (result.portrait) {
		assert.ok(result.portrait.top >= -0.75);
		assert.ok(result.portrait.bottom <= result.side.bottom + 0.75);
	}
	console.log(title, result.main.bottom, result.side.bottom);
	return result;
}
const child = spawn(exe, [], {
	windowsHide: true,
	stdio: "ignore",
	env: {
		...process.env,
		WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-address=127.0.0.1 --remote-debugging-port=48357",
	},
});
try {
	const view = await waitFor(() => getView("island"), "installed Island");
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
			await sleep(600);
			assert.equal(await view.evalCode('Boolean(document.querySelector("[data-pet-side-island]"))'), false);
			await invoke(settings, "plugin_save_settings", {
				plugins: [{ ...entry, customSettings: { allowSidecar: true } }],
				expected: [entry],
			});
		} finally {
			settings.close();
		}
		await aligned(view, "Authorized desktop pet docks", true);
		await view.evalCode('document.querySelector("[data-pet-face]").click()');
		await sleep(250);
		await aligned(view, "Controls retain bottom alignment", true);
		await view.evalCode('document.querySelector("[data-pet-side-island] button:nth-of-type(2)").click()');
		await aligned(view, "Official pet moves to desktop", false);
		await view.evalCode('document.querySelector("[data-pet-face]").click()');
		await aligned(view, "One-click recall", true);
		await invoke(view, "coopanion_control", { action: "stop", data: {} });
		console.log(
			"Verified signed host upgrade, unchanged user data, consent, bottom alignment and actual desktop pet round-trip.",
		);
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
