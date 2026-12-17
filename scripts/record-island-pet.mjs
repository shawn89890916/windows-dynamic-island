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
			await waitFor(async () => {
				const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
				if (!state?.nativeDock || state.hidden || state.figure !== "ruian-wolf") return false;
				console.log("Verified native Starry Wolf", mode, state.figure);
				return true;
			}, "automatic Starry Wolf launch").catch(async (e) => {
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
			const ctrl=(action,data={})=>invoke(view,"coopanion_control",{action,data});
			const record=(name,sec)=> new Promise((resolve,reject)=>{
				const p=spawn(process.env.ISLAND_FFMPEG,["-v","error","-f","gdigrab","-framerate","30","-i","desktop","-t",String(sec),"-an","-vf","scale=1280:-2","-c:v","libx264","-preset","ultrafast","-movflags","+faststart","capture/"+name+".mp4"],{windowsHide:true,stdio:"inherit"});
				p.once("error",reject);p.once("exit",c=>c===0?resolve():reject(Error("Capture failed: "+name)));
			});
			const mouse=(x,y,right=false)=>execFileSync("powershell.exe",["-NoProfile","-Command",`
Add-Type -Name Mouse -Namespace Demo -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void mouse_event(int f,int x,int y,int data,int ptr);
'@
[Demo.Mouse]::SetCursorPos(${x},${y})|Out-Null;[Demo.Mouse]::mouse_event(${right?8:2},0,0,0,0);[Demo.Mouse]::mouse_event(${right?16:4},0,0,0,0)
`],{windowsHide:true});
            mouse(895,247);
            await sleep(1100);
			await record("desktop",4);
			const dock=record("dock",10);
			await sleep(1500);
			const returnButton=()=>view.evalCode('document.querySelector("[data-pet-native-target] button")?.click();true');
			await waitFor(()=>view.evalCode('Boolean(document.querySelector("[data-pet-native-target] button"))'),"real return target");
			await returnButton();
			await waitFor(async()=> (await ctrl("state"))?.docked,"real docking");
			await sleep(2200);
			await ctrl("visibility",{mode:"hide"});
			await sleep(1800);
			await ctrl("visibility",{mode:"show"});
			await dock;
			const events=record("events",18);
			for(const event of ["hydration.due","timer.start","timer.finish","media.play","system.battery.low"]){
				try{await ctrl("event",{source:"dynamic-island",event,motion:"high"});console.log("Test event",event)}catch{}
				await sleep(3100);
			}
			await events;
			const settings=record("settings",13);
			await sleep(700);
			await ctrl("settings");
			await sleep(4500);
			mouse(90,221);
            await sleep(2600);
            mouse(744,678,true);
			await settings;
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
