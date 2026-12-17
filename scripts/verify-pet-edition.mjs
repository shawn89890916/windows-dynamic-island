import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const exe = process.env.ISLAND_QA_EXE;
const mode = process.argv[2];
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.ok(exe && ["fresh", "again", "restricted", "invalid", "disabled"].includes(mode));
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

 const probe=async()=>{
 const settings=await getView("settings");
 const alert=settings? await settings.evalCode('document.querySelector("[role=alert]")?.innerText ?? "working"').catch(()=>"closing") : "closed";
 settings?.close();
 const r=await invoke(view,"coopanion_control",{action:"state",data:{}}).catch(()=>null);
 const ui=await view.evalCode('({target:!!document.querySelector("[data-pet-native-target]"),surface:!!document.querySelector("[data-island-surface]"),rect:document.querySelector("[data-island-surface]")?.getBoundingClientRect()?.toJSON(),aria:document.querySelector("[data-island-surface]")?.closest("[aria-hidden=true]")?.tagName,hidden:document.hidden})');
 const pet=(await invoke(view,"get_settings"))["plugins.installed"]?.find(p=>p.manifest.id==="com.island.coopanion");
 console.log("Pet observation",JSON.stringify({mode,alert,ui,enabled:pet?.enabled,allowed:pet?.customSettings?.allowSidecar,figure:r?.figure,native:r?.nativeDock,docked:r?.docked,hidden:r?.hidden}));
 return {...ui,figure:r?.figure,native:r?.nativeDock};
 };
 await sleep(5000);
 await probe();
			await waitFor(
				() =>
					execFileSync(
						"powershell.exe",
						[
							"-NoProfile",
							"-Command",
							'$path = Join-Path $env:LOCALAPPDATA "com.heyyczer.dynamicisland/coopanion/portable/Coopanion.exe"; Get-Process Coopanion -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $path -and $_.MainWindowTitle -eq "Coopanion" -and $_.MainWindowHandle -ne 0 } | Select-Object -ExpandProperty MainWindowHandle; exit 0',
						],
						{ encoding: "utf8" },
					).trim(),
				"automatic native pet window",25000,
			).catch(async e=>{await probe();throw e});

 const initial=await probe();
 if(!initial.target){
 execFileSync("powershell.exe",["-NoProfile","-Command","(New-Object -ComObject Shell.Application).MinimizeAll()"]);
 await sleep(3000);await probe();
 }
 await waitFor(async()=>{const r=await probe();return r.target&&r.figure==="ruian-wolf"&&r.native},"native target and actual wolf",15000);
			assert.equal((await getView("settings"))?.close, undefined, "no settings page left open");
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
