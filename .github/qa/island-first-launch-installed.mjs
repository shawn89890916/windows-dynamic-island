import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(path.join(process.env.ISLAND_QA_PLAYWRIGHT, "package.json"))("playwright-core");
const exe = process.env.ISLAND_QA_EXE, phase = process.env.ISLAND_QA_PHASE;
const evidence = path.resolve("island-popup-proof");
const config = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
const cdp = "http://127.0.0.1:9229";
const marker = path.join(config, "update-notice.pending");
const seen = path.join(config, "update-notice-seen-0.9.25");
const last = path.join(config, "update-last-launched");
const pass = [];
let browser, app, output = "";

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
const readable = (file) => readFile(file,"utf8").catch(() => null);
function stopInstalledCopies() {
	const p = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
		'$ErrorActionPreference = "Stop"; Get-Process | Where-Object { $_.Path -eq $env:ISLAND_QA_EXE } | ForEach-Object { Stop-Process -InputObject $_ -Force; if (!$_.WaitForExit(5000)) { throw "Island did not stop" } }',
	],{encoding:"utf8"});
	assert.equal(p.status,0,p.error?.message || p.stderr || p.stdout || "Stop installed process");
}
async function openApp(suffix) {
	stopInstalledCopies();
	output = "";
	app = spawn(exe,[],{cwd:path.dirname(exe),env:{
		...process.env,
		WEBVIEW2_USER_DATA_FOLDER:path.join(process.env.RUNNER_TEMP,"island-update-webview2-"+phase+"-"+suffix),
		WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:"--remote-debugging-port=9229 --remote-debugging-address=127.0.0.1 --enable-logging",
		CHROME_LOG_FILE:path.join(evidence,"webview2-"+phase+"-"+suffix+".log"),
	},stdio:["ignore","pipe","pipe"]});
	app.stdout.on("data",x=>{output+=x;});
	app.stderr.on("data",x=>{output+=x;});
	app.on("error",x=>{output+=String(x);});
	await until(async()=> (await fetch(cdp+"/json/version",{signal:AbortSignal.timeout(1200)})).ok,"Installed Windows WebView2 debugging endpoint unavailable",75000);
	browser=await chromium.connectOverCDP(cdp,{timeout:15000});
	const page=await until(async()=>{
		for(const c of browser.contexts()) for(const page of c.pages()){
			const label=await page.evaluate(()=>window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(()=>null);
			if(label==="island") return page;
		}
	},"Installed Island renderer not found");
	await page.locator("[data-island-surface]").first().waitFor({state:"visible",timeout:20000});
	return page;
}
async function closeApp() {
	if(browser) await Promise.race([browser.close().catch(()=>{}),sleep(2000)]);
	browser=undefined;
	if(app?.exitCode===null) app.kill();
	app?.stdout.destroy();
	app?.stderr.destroy();
	app?.unref();
	stopInstalledCopies();
	app=undefined;
	await until(async()=>!(await fetch(cdp+"/json/version",{signal:AbortSignal.timeout(800)}).then(r=>r.ok).catch(()=>false)),"Previous WebView2 did not stop",12000);
}
await mkdir(evidence,{recursive:true});
await mkdir(config,{recursive:true});
await writeFile(path.join(config,"settings.json"),JSON.stringify({
	"app.language":"en",
	"app.automaticUpdates":false,
	"appearance.style":"dynamic",
	"island.hideInFullscreen":false,
	"island.expandOnHover":false,
	"island.swipeToHide":false,
}));

try{
	const expected = phase === "upgrade" ? "0.9.24|0.9.25" : null;
	assert.equal(await readable(marker),expected,"NSIS marker before launch did not match install history");
	const page=await openApp("first");
	const notice=page.locator("[data-post-update-notice]");
	const bar=page.locator("[data-island-toolbar]");
	await until(async()=> (await readable(last)) === "0.9.25","First launch did not persist its version");
	if(phase==="clean"){
		await sleep(1800);
		assert.equal(await notice.count(),0,"Clean install showed the update summary");
		assert.equal(await readable(seen),null,"Clean install claimed an upgrade notice");
		pass.push({phase,marker:"absent",notice:false,launchVersion:"0.9.25"});
	}else{
		await notice.waitFor({state:"visible",timeout:2200});
		const seenAt=Date.now();
		assert.match(await notice.locator("h2").innerText(),/Updated · v0\.9\.25/);
		assert.equal(await notice.locator("li").count(),2);
		assert.equal(await bar.count(),0,"No toolbar should occupy the update summary");
		assert.equal(await readable(marker),null,"Pending marker must be consumed");
		assert.notEqual(await readable(seen),null,"Upgrade notice wasn't claimed durably");
		const close=notice.getByRole("button",{name:"Close update summary",exact:true});
		assert.equal(await close.evaluate(el=>el.tabIndex),0,"Close is not in the tab order");
		// The native shell intentionally has WS_EX_NOACTIVATE. Challenge
		// keyboard behavior only after deliberately activating the real window.
		await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke("focus_island"));
		await page.keyboard.press("Tab");
		await close.focus();
		await until(async()=>close.evaluate(el=>document.activeElement===el && el.matches(":focus-visible")),"Keyboard focus did not reach the close control",2200);
		await page.screenshot({path:path.join(evidence,"updated-visible-keyboard-focus.png"),timeout:2800});
		await notice.waitFor({state:"detached",timeout:11000});
		const remainingObserved=Date.now()-seenAt;
		assert.ok(remainingObserved>=6000&&remainingObserved<=11000,"Unexpected update summary duration after discovery: "+remainingObserved);
		pass.push({phase,marker:expected,notice:true,notes:2,toolbarHidden:true,keyboardCloseVisible:true,automaticDismissMsAfterDiscovery:remainingObserved,markerConsumed:true});
		await closeApp();
		const again=await openApp("restart");
		await sleep(1800);
		assert.equal(await again.locator("[data-post-update-notice]").count(),0,"Restart repeated the same-version summary");
		pass.push({phase:"repeat-launch",notice:false});
		await closeApp();
		// Separate UI-only fixture for the manual action; the real installer
		// and real one-shot state were verified above without seeding either.
		await rm(seen);
		await writeFile(marker,"0.9.24|0.9.25");
		const manual=await openApp("manual-close");
		const manualNotice=manual.locator("[data-post-update-notice]");
		await manualNotice.waitFor({state:"visible",timeout:2200});
		const start=Date.now();
		await manual.evaluate(()=>window.__TAURI_INTERNALS__.invoke("focus_island"));
		await manualNotice.getByRole("button",{name:"Close update summary",exact:true}).press("Enter");
		await manualNotice.waitFor({state:"detached",timeout:2200});
		pass.push({phase:"manual-close-ui-fixture",dismissedWith:"Enter",elapsedMs:Date.now()-start});
	}
} finally {
	await writeFile(path.join(evidence,"result-"+phase+".json"),JSON.stringify(pass,null,2));
	await writeFile(path.join(evidence,"startup-"+phase+".txt"),output);
	console.log(JSON.stringify(pass));
	if(app) await closeApp().catch(e=>console.error(e));
}
