import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(path.join(process.env.ISLAND_QA_PLAYWRIGHT, "package.json"))("playwright-core");
const exe = process.env.ISLAND_QA_EXE, evidence = path.resolve("island-popup-proof");
const config = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
const cdp = "http://127.0.0.1:9229", api = "http://127.0.0.1:5199";
const ps = (source) => {
	const result = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command", source], { encoding: "utf8" });
	assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
};
const move = (x, y) => ps("Add-Type -Namespace IslandQA -Name Cursor -MemberDefinition '[System.Runtime.InteropServices.DllImport(\"user32.dll\")] public static extern bool SetCursorPos(int x,int y);'; if (![IslandQA.Cursor]::SetCursorPos(" + x + "," + y + ")) { exit 1 }");
async function until(fn, message, ms = 15000) {
	const expiry = Date.now() + ms;
	while (Date.now() < expiry) {
		try {
			const value = await fn();
			if (value) return value;
		} catch {}
		await sleep(120);
	}
	throw Error(message);
}
await mkdir(evidence, { recursive: true });
await mkdir(config, { recursive: true });
await writeFile(path.join(config, "settings.json"), JSON.stringify({
	"app.language": "en",
	"app.automaticUpdates": false,
	"appearance.style": "dynamic",
	"island.swipeToHide": false,
	"island.hideInFullscreen": false,
	"island.expandOnHover": true,
	"island.switchPanelsOnHover": false,
	"music.autoExpand.label": false,
	"activities.api": true,
}));
ps('$ErrorActionPreference = "Stop"; Get-Process | Where-Object { $_.Path -eq $env:ISLAND_QA_EXE } | ForEach-Object { Stop-Process -InputObject $_ -Force; if (!$_.WaitForExit(5000)) { throw "Installer process did not exit" } }');
move(0, 500);
let browser, island;
let output = "";
const app = spawn(exe, [], { cwd: path.dirname(exe), env: {
	...process.env,
	WEBVIEW2_USER_DATA_FOLDER: path.join(process.env.RUNNER_TEMP, "island-popup-webview2"),
	WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9229 --remote-debugging-address=127.0.0.1 --enable-logging",
	CHROME_LOG_FILE: path.join(evidence, "webview2.log"),
}, stdio: ["ignore", "pipe", "pipe"] });
app.stdout.on("data", (x) => { output += x; });
app.stderr.on("data", (x) => { output += x; });
app.on("exit", (code) => { output += "\nProcess exit: " + code + "\n"; });
app.on("error", (err) => { output += "\nProcess error: " + err + "\n"; });
const proof = [];
try {
	await until(async () => (await fetch(cdp + "/json/version",{signal:AbortSignal.timeout(1500)})).ok, "Installed Windows WebView2 CDP did not start", 75000);
	browser = await chromium.connectOverCDP(cdp, { timeout: 20000 });
	island = await until(async () => {
		for (const context of browser.contexts()) for (const page of context.pages()) {
			if ((await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null)) === "island") return page;
		}
	}, "Installed native island webview missing");
	const invoke = (cmd, payload = {}) => island.evaluate(({ cmd, payload }) => window.__TAURI_INTERNALS__.invoke(cmd, payload), { cmd, payload });
	const mode = async () => (await invoke("diagnostics_snapshot")).island?.mode;
	const bar = island.locator("[data-island-toolbar]");
	const surface = island.locator("[data-island-surface]").first();
	await surface.waitFor({state:"visible",timeout:20000});
	await until(async () => (await fetch(api + "/status",{signal:AbortSignal.timeout(1200)})).ok, "Native activities HTTP provider did not start");
	for (const style of ["dynamic", "windows"]) {
		await invoke("set_setting",{key:"appearance.style",value:style});
		await until(async () => (await invoke("get_settings"))["appearance.style"] === style, "Style did not persist");
		move(0,500);
		await until(async () => ["idle","compact"].includes(await mode()) && !(await bar.count()), style + " did not settle before notification");
		const title = "Installed popup QA: " + style;
		const result = await fetch(api + "/notify", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({title,subtitle:"Native local activities provider",icon:"bell",duration:5,expand:true}), signal:AbortSignal.timeout(2000) });
		assert.ok(result.ok, "Native notify API failed: " + result.status + " " + await result.text());
		await island.locator(".island-panel").getByText(title,{exact:true}).waitFor({state:"visible", timeout:3100});
		await until(async () => (await mode()) === "peek", "Native diagnostics did not report peek");
		assert.equal(await bar.count(),0,"Navigation leaked into automatic notification DOM");
		await island.screenshot({path:path.join(evidence,style + "-automatic-no-toolbar.png"),timeout:2500});
		await until(async () => ["idle","compact"].includes(await mode()) && !(await bar.count()), style + " notification did not expire",7500);
		const box = await surface.boundingBox();
		assert.ok(box);
		const origin = await invoke("plugin:window|inner_position",{label:"island"});
		const dpr = await island.evaluate(() => window.devicePixelRatio);
		move(Math.round(origin.x + (box.x+box.width/2)*dpr),Math.round(origin.y + (box.y+box.height/2)*dpr));
		await bar.waitFor({state:"visible",timeout:6000});
		await until(async () => (await mode()) === "expanded", "Native diagnostics did not report expanded");
		await island.screenshot({path:path.join(evidence,style + "-native-hover-toolbar.png"),timeout:2500});
		proof.push({style,installedWindows:true,activityProvider:"localhost /notify",automaticMode:"peek",toolbarDuringPopup:0,restoredBy:"native pointer hover after notification expiry"});
	}
	console.log(JSON.stringify(proof));
} catch(err) {
	if (island) await island.screenshot({path:path.join(evidence,"failure.png"),timeout:2500}).catch(()=>{});
	throw err;
} finally {
	await writeFile(path.join(evidence,"result.json"),JSON.stringify(proof,null,2));
	await writeFile(path.join(evidence,"startup-output.txt"),output);
	if(browser) await Promise.race([browser.close().catch(()=>{}),sleep(2500)]);
	if(app.exitCode===null) app.kill();
	app.stdout.destroy();
	app.stderr.destroy();
	app.unref();
}
