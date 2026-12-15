import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const { chromium } = createRequire(path.join(process.env.ISLAND_QA_PLAYWRIGHT, "package.json"))("playwright-core");
const evidence = path.resolve("island-qa-evidence");
const exe = process.env.ISLAND_QA_EXE;
const port = 9229;
assert.ok(exe);
await mkdir(evidence, { recursive: true });
const config = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
await mkdir(config, { recursive: true });
assert.equal(process.env.VERSION, "0.9.56");
assert.ok(process.env.ISLAND_QA_TIMER_PACKAGE, "Timer 1.2.7 acceptance package is missing");
await writeFile(path.join(config, "update-last-launched"), "0.9.55");
await writeFile(
	path.join(config, "settings.json"),
	JSON.stringify({
		"app.language": "en",
		"app.automaticUpdates": false,
		"appearance.style": "windows",
		"appearance.idleClock": false,
		"appearance.tabsPosition": "bottom",
		"appearance.border": "none",
		"appearance.glow": true,
		"module.music.enabled": true,
		"island.taskCount": 3,
		"island.mainTaskCount": 1,
		"island.topMargin": -4,
		"island.heightPercent": 16,
		"island.size.windows.idle.heightPercent": 25,
		"island.size.windows.collapsed.heightPercent": 22,
		"island.swipeToHide": false,
		"island.hideInFullscreen": false,
		"island.expandOnHover": false,
		"island.switchPanelsOnHover": false,
		"island.pinnedAlways": ["music", "clock", "monitor", "clipboard", "hydration", "ai-agents", "com.island.timer"],
		"module.monitor.enabled": true,
		"module.clipboard.enabled": true,
		"module.hydration.enabled": true,
		"hydration.autoStart": false,
		"hydration.showBubble": true,
		"hydration.limitHours": true,
		"hydration.reminderStart": "07:30",
		"hydration.reminderEnd": "19:30",
		"hydration.intervalMinutes": 1,
		"clock.windowsTimer": true,
		"music.autoExpand.label": false,
		"plugins.installed": [],
	}),
);
const env = {
	...process.env,
	WEBVIEW2_USER_DATA_FOLDER: path.join(process.env.RUNNER_TEMP, "island-qa-webview2-data"),
	WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1 --enable-logging`,
	CHROME_LOG_FILE: path.join(evidence, "webview2.log"),
	RUST_BACKTRACE: "1",
};
const log = [];
const failures = [];
async function until(probe, message, ms = 20000) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		try {
			const v = await probe();
			if (v) return v;
		} catch {
			// The window or render process can be between navigations.
		}
		await sleep(180);
	}
	throw new Error(message);
}
let app;
let appOutput = "";
let browser;
async function byLabel(label) {
	return until(async () => {
		for (const context of browser.contexts()) {
			for (const page of context.pages()) {
				const current = await page
					.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label)
					.catch(() => null);
				if (current === label) return page;
			}
		}
		return undefined;
	}, `No packaged Tauri window labeled ${label}`);
}
const invoke = (page, cmd, payload) =>
	page.evaluate(({ cmd, payload }) => window.__TAURI_INTERNALS__.invoke(cmd, payload), { cmd, payload });
const settingsValue = (page, key, value) => invoke(page, "set_setting", { key, value });
const emit = (page, event, payload) => invoke(page, "plugin:event|emit", { event, payload });
async function screenshot(page, name) {
	try {
		if (page) await page.screenshot({ path: path.join(evidence, `${name}.png`), timeout: 5000 });
	} catch (error) {
		log.push(`Screenshot unavailable (${name}): ${String(error)}`);
	}
}
async function check(name, operation, page) {
	try {
		const details = await operation();
		log.push(`PASS ${name}: ${JSON.stringify(details)}`);
	} catch (error) {
		failures.push(`${name}: ${String(error)}`);
		if (page) {
			const state = await invoke(page, "diagnostics_snapshot", {}).then(({ island }) => island).catch(String);
			const viewport = await page.evaluate(() => {
				const box = document.querySelector("[data-island-surface]")?.getBoundingClientRect();
				return { width: window.innerWidth, height: window.innerHeight, rect: box?.toJSON() };
			}).catch(String);
			log.push(`STATE ${name}: ${JSON.stringify({ state, viewport })}`);
			await screenshot(page, `failure-${name}`);
		}
	}
}
try {
	const prelaunch = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command",
		'$ErrorActionPreference = "Stop"; $copies = @(Get-Process | Where-Object { $_.Path -eq $env:ISLAND_QA_EXE }); foreach ($copy in $copies) { Stop-Process -InputObject $copy -Force; if (!$copy.WaitForExit(5000)) { throw "Installed process did not exit" } }; exit 0'
	], { encoding: "utf8" });
	assert.equal(prelaunch.status, 0, prelaunch.error?.message || prelaunch.stderr || "Cannot stop an installer-started copy");
	app = spawn(exe, [], { env, cwd: path.dirname(exe), stdio: ["ignore", "pipe", "pipe"] });
	app.stdout.on("data", (chunk) => { appOutput += chunk; });
	app.stderr.on("data", (chunk) => { appOutput += chunk; });
	app.on("exit", (code, signal) => { appOutput += `\nApp exit: ${code} ${signal ?? ""}\n`; });
	app.on("error", (err) => failures.push(String(err)));
	await until(() => new Promise((resolve) => {
		if (app.exitCode !== null || app.signalCode !== null) return resolve(false);
		const request = http.get({ hostname: "127.0.0.1", port, path: "/json/version", timeout: 1000 }, (response) => {
			response.resume();
			resolve(response.statusCode === 200);
		});
		request.on("error", () => resolve(false));
		request.on("timeout", () => { request.destroy(); resolve(false); });
	}), "WebView2 CDP endpoint unavailable after isolated startup", 75000);
	browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 20000 });
	const island = await byLabel("island");
	const updateNotice = island.locator("[data-post-update-notice]");
	await updateNotice.getByRole("heading", { name: "Updated · v0.9.56" }).waitFor();
	assert.match(await updateNotice.innerText(), /New NavoPath connections use the new cloud/);
 await settingsValue(island,"app.language","zh-CN");
	await updateNotice.getByRole("heading",{name:"更新完成 · v0.9.56"}).waitFor();
	assert.match(await updateNotice.innerText(),/NavoPath 新连接默认使用新云端/);
 await settingsValue(island,"app.language","en");
	await updateNotice.getByRole("button", { name: "Close update summary" }).evaluate((button) => button.click());
	await updateNotice.waitFor({ state: "hidden" });
	log.push("PASS installed 0.9.56 shows the embedded bilingual release note offline");

	await check("native NavoPath read", async () => {
		const fixture = "nvp_" + "f".repeat(64);
		const observed = [];
		const server = http.createServer(async (req, res) => {
			try {
				const chunks = [];
				for await (const chunk of req) chunks.push(chunk);
				const rpc = JSON.parse(Buffer.concat(chunks).toString());
				observed.push([req.headers.authorization === "Bearer " + fixture, rpc.params?.name]);
				res.setHeader("Content-Type", "application/json");
				const result = rpc.params?.name === "get_workspace_summary"
					? {projects:1,openTasks:1,completedTasks:0}
					: [{id:"fixture",title:"Disposable acceptance task",completed:false}];
				res.end(JSON.stringify({jsonrpc:"2.0",id:rpc.id,result:{content:[{type:"text",text:JSON.stringify(result)}]}}));
			} catch {
				res.statusCode = 400;
				res.end();
			}
		});
		await new Promise((resolve) => server.listen(0,"127.0.0.1",resolve));
		try {
			const endpoint = "http://127.0.0.1:" + server.address().port + "/mcp";
			for (const [name,args] of [["get_workspace_summary",{}],["list_tasks",{completed:false}]]) {
				const response = await invoke(island,"navopath_mcp_request",{endpoint,token:fixture,body:{jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}}});
				assert.equal(response.status,200);
				const output = JSON.parse(JSON.parse(response.body).result.content[0].text);
				if (name === "list_tasks") assert.equal(output[0].title,"Disposable acceptance task");
				else assert.equal(output.openTasks,1);
			}
			assert.deepEqual(observed,[[true,"get_workspace_summary"],[true,"list_tasks"]]);
			return { readTools: observed.length };
		} finally {
			await new Promise((resolve) => server.close(resolve));
		}
	}, island);


	await island.locator("[data-island-surface]").waitFor({ state: "visible" });
	assert.equal((await invoke(island, "get_settings", {}))["island.hideInFullscreen"], false);
	await until(async () => {
		const { island: state } = await invoke(island, "diagnostics_snapshot", {});
		return state?.frontendGeometry?.surface?.width > 0 && state.mode !== "hidden";
	}, "Fixture island did not leave fullscreen-hidden mode");


	const surface = island.locator("[data-swipe-surface]").first();
	const box = () => surface.boundingBox();
	const dims = async (w,h) => until(async () => {
		const b = await box();
		return b && Math.abs(b.width-w)<0.8 && Math.abs(b.height-h)<0.8 ? b : null;
	}, "Expected island size " + w + " × " + h, 12000);
	const top = (a,b) => assert.ok(Math.abs(a-b)<0.8, "Top edge drift: " + a + " vs " + b);
	const moveNative = (x,y) => {
		const pos=spawnSync("pwsh",["-NoProfile","-Command","Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = [System.Drawing.Point]::new("+Math.round(x)+", "+Math.round(y)+")"],{encoding:"utf8",timeout:25000});
		assert.equal(pos.status,0,"Move the native pointer: "+(pos.error?.message||pos.stderr||"unexpected exit"));
	};
	const position = async (side,settings) => {
		const key="island.windows.position";
		const before=await box();
		if(settings){
			const button=settings.locator('[data-position-preset="'+side+'"]');
			await button.click({timeout:5000});
			assert.equal(await button.getAttribute("aria-pressed"),"true");
		}else await settingsValue(island,key,side);
		const viewport=await island.evaluate(()=>innerWidth);
		let last;
		const end=await until(async()=>{
			const b=await island.evaluate(()=>{
				const main=document.querySelector("[data-swipe-surface]").getBoundingClientRect();
				const rects=[...document.querySelectorAll("[data-swipe-surface],[data-island-secondary-bubble],[data-island-bubble-backdrop]")].map(e=>e.getBoundingClientRect());
				const x=Math.min(...rects.map(r=>r.left));
				return {x,y:main.y,width:Math.max(...rects.map(r=>r.right))-x,main:main.width,count:rects.length};
			});
			last=b;
			if(!settings && Math.abs(b.main-before.width)>1) return null;
			const expected=side==="left"?12:side==="right"?viewport-b.width-12:(viewport-b.width)/2;
			return Math.abs(b.x-expected)<0.8?b:null;
		},"Position did not reach "+side,5000).catch(async error=>{
			console.log("Preset failure", {before,last,side,viewport,stored:(await invoke(island,"get_settings",{}))[key]});
			throw error;
		});
		if(!settings || Math.abs(end.main-before.width)<1) top(before.y,end.y);
		console.log("Preset bounds",side,end);
		assert.equal((await invoke(island,"get_settings",{}))[key],side);
		return end.x;
	};
	await check("floating-position-presets",async()=>{
		await dims(44,27);
		moveNative(20,400);
		return [await position("left"),await position("right"),await position("center")];
	},island);
	const waveMark = "<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48'><rect width='48' height='48' fill='#543568'/><circle cx='32' cy='17' r='9' fill='#fab778'/></svg>";
	const seededMusic = {available:true,playing:true,title:"Windows acceptance",artist:"Test artist",album:"",appId:"qa",appName:"Test player",positionMs:47000,positionAt:Date.now(),durationMs:180000,
		thumbnail:"data:image/svg+xml;base64,"+Buffer.from(waveMark).toString("base64"),canNext:true,canPrevious:true,youtubeId:null,volume:{muted:false,level:0.5},appVolume:{muted:false,level:0.6},appIcon:null,appDevice:null};
	await check("installed-webview-touch-tap", async () => {
		const idle=await dims(44,27);
		console.log("Starting touch acceptance: position the native pointer outside the island");
		moveNative(15,Math.max(300, idle.y+250));
		const cdp=await island.context().newCDPSession(island);
		const tap=async (x,y) => {
			await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
			await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
		};
		await cdp.send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
		try {
			const target=island.locator("[data-touch-target]").first();
			await target.waitFor();
			const area=await target.boundingBox();
			assert.ok(area.height>=43.5);
			const y=Math.min(area.y+area.height-2,idle.y+idle.height+5);
			assert.ok(y>idle.y+idle.height);
			await tap(idle.x+idle.width/2,y);
			const panel=island.locator("[data-island-toolbar]").first();
			await panel.waitFor();
			await emit(island,"island://hover",{inside:false,cursorMoved:true});
			await sleep(400);
			assert.ok(await panel.isVisible(),"Touch-open must outlast a mouse exit");
			assert.equal(await island.getByRole("button",{name:"Collapse island"}).count(),0);
			const expanded=await dims(416,256);
			top(expanded.y,idle.y);
			await position("left");await position("right");await position("center");
			await screenshot(island,"touch-expanded");
			const point=await surface.evaluate((el)=>{
				const r=el.getBoundingClientRect();
				for(const [dx,dy] of [[5,r.height/2],[r.width-5,r.height/2],[r.width/2,3],[r.width/2,r.height-3]]){
					const x=r.x+dx,y=r.y+dy,t=document.elementFromPoint(x,y);
					if(t&&el.contains(t)&&!t.closest("button,a,input,textarea,select,label,[contenteditable],[role],[tabindex],[data-no-drag]"))return {x,y};
				}
				throw new Error("No noninteractive island background found");
			});
			await tap(point.x,point.y);
			await dims(44,27);

			await panel.waitFor({state:"hidden"});
			await tap(idle.x+idle.width/2,y);
			await panel.waitFor();
			await sleep(420);
			const reopened = await box();
			const start = {x:reopened.x+12,y:reopened.y+reopened.height-40};
			await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[start]});
			for (let delta=12;delta<=84;delta+=12) {
				await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:start.x,y:start.y-delta}]});
			}
			await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
			await dims(44,27);
			await panel.waitFor({state:"hidden"});

			console.log("WebView2 tap and upward swipe passed");
			const probe = path.resolve(".github/qa/island-touch-probe.ps1");
			const args = ["-NoProfile","-NonInteractive","-File",probe,"-Evidence",evidence];
			const receiver = spawn("pwsh",[...args,"-Mode","Listen"],{stdio:"ignore"});
			try {
				const hit = await until(async () => {
					try { return JSON.parse(await readFile(path.join(evidence,"outside-point.json"),"utf8")); }
					catch { return false; }
				}, "Native background button did not appear");
				for (const [index, mode] of ["Mouse", "Touch"].entries()) {
					await tap(idle.x+idle.width/2,y);
					await panel.waitFor();
					await sleep(450);
					console.log(`Injecting native ${mode.toLowerCase()} at the lower window`);
					const input=spawnSync("pwsh",[...args,"-Mode",mode,"-X",String(hit.x),"-Y",String(hit.y)],{encoding:"utf8",timeout:25000});
					assert.equal(input.status,0,mode+" probe: "+(input.error?.message||input.stderr||"unexpected exit"));
					await until(async () => {
						const clicks=await readFile(path.join(evidence,"outside-clicks.txt"),"utf8").catch(()=>"");
						return clicks.trim().split(/\r?\n/).filter(Boolean).length === index+1;
					}, `${mode} outside must still click the native background button`);
					await dims(44,27);
					await panel.waitFor({state:"hidden"});
					console.log(`Native ${mode.toLowerCase()} passed through to the background button and collapsed the island`);
				}
			} finally {
				receiver.kill();
				// Keep unrelated acceptance checks isolated if the input fixture fails.
				if (await panel.isVisible()) {
					await emit(island,"island://outside-tap",null);
					await panel.waitFor({state:"hidden"}).catch(()=>{});
				}
			}
			return {physicalTouchNotTested:true,swipe:"WebView2 CDP",outside:"Native Windows touch and mouse injection",hitHeight:area.height};
		} finally {
			await cdp.send("Emulation.setTouchEmulationEnabled",{enabled:false}).catch(()=>{});
			await cdp.detach().catch(()=>{});
		}
	},island);
	await check("native-compact-geometry", async () => {
		const idle=await dims(44,27); await screenshot(island,"idle");
		await emit(island,"provider://update",{id:"music",data:seededMusic});
		const edges=island.locator("[data-music-edges]");
		await edges.waitFor({state:"visible"});
		const compact=await dims(101,27);
		top(idle.y,compact.y);
		await position("right");await position("left");await position("center");
		const left=await edges.locator("[data-music-leading]").boundingBox(), right=await edges.locator("[data-music-trailing]").boundingBox();
		assert.ok(left.x+left.width<compact.x+compact.width/2-10 && right.x>compact.x+compact.width/2+10,"Compact content must stay at the edges");
		await screenshot(island,"background-music");
		moveNative(compact.x+compact.width/2,compact.y+compact.height/2);
		const samples = island.evaluate(async () => {
			const surface=document.querySelector("[data-swipe-surface]");
			const rows=[], end=performance.now()+850;
			do {
				await new Promise(requestAnimationFrame);
				const { top, width, height } = surface.getBoundingClientRect();
				rows.push({ top, width, height });
			} while (performance.now() < end);
			return rows;
		});
		await surface.click();
		const expanded=await dims(416, 256);
		const openingFrames = await samples;
		for (const row of openingFrames) top(row.top, idle.y);
		assert.ok(openingFrames.some(({ width, height }) => width > compact.width + 5 && height > compact.height + 5),
			"Animation samples must cover the expansion");
		assert.ok(openingFrames.every(({ width, height }) => width >= compact.width - 2 && height >= compact.height - 2),
			"Clicking a compact island must expand directly without first shrinking it");
		top(expanded.y,idle.y);
		const toolbar = island.locator('[data-island-toolbar="top"]');
		await toolbar.waitFor();
		const track = island.locator("[data-music-track]");
		const seek = island.locator("[data-music-seek]");
		const transport = island.locator("[data-music-transport]");
		const [nav, meta, progress, controls] = await Promise.all([toolbar, track, seek, transport].map(el => el.boundingBox()));
		assert.ok(nav.y + nav.height <= meta.y && meta.y + meta.height <= progress.y && progress.y + progress.height <= controls.y);
		const seekCenters = await seek.locator(":scope > *").evaluateAll((elements) => elements.map((el) => {
			const r = el.getBoundingClientRect();
			return r.top + r.height / 2;
		}));
		assert.equal(seekCenters.length, 3);
		assert.ok(Math.max(...seekCenters) - Math.min(...seekCenters) < 1, "Time labels must be aligned with the seek bar");
		assert.equal(await island.locator("[data-island-ambient-glow]").count(), 0);
		const edge = island.locator("[data-island-surface]").first();
		assert.doesNotMatch(await edge.evaluate(el => getComputedStyle(el).boxShadow), /inset|255, 255, 255/);
		for (const [module, width, height] of [
			["System monitor", 448, 264],
			["Hydration reminder", 384, 208],
			["AI Agents", 512, 336],
			["Clipboard", 512, 336],
			["All modules", 512, 336],
			["Music", 416, 256],
		]) {
			await island.locator("[data-island-toolbar]").getByRole("button", { name: module, exact: true }).click();
			top((await dims(width, height)).y, idle.y);
		}
		const icons = await toolbar.locator(".island-app-icon").evaluateAll(els => els.map(el => [el.offsetWidth, el.offsetHeight]));
		assert.ok(icons.length >= 4);
		for (const icon of icons) assert.deepEqual(icon, [22, 22]);
		await screenshot(island,"expanded-music");
		await writeFile(path.join(evidence,"geometry.json"),JSON.stringify({idle,compact,expanded},null,2));
		return {idle,compact,expanded};
	},island);
	await check("toolbar-icons-stay-visible-while-switching", async () => {
		const toolbar = island.locator("[data-island-toolbar]");
		await toolbar.getByRole("button", { name: "Hydration reminder", exact: true }).click();
		await island.locator('[data-island-toolbar="bottom"]').waitFor();
		await dims(384, 208);
		const frames = await island.evaluate(async () => {
			const toolbar = document.querySelector("[data-island-toolbar]");
			const button = toolbar?.querySelector('button[aria-label="Music"]');
			if (!(button instanceof HTMLButtonElement)) throw Error("Music tab is missing");
			button.click();
			const frames = [];
			const surface = document.querySelector("[data-swipe-surface]");
			const deadline = performance.now() + 300;
			do {
				await new Promise(requestAnimationFrame);
				if (toolbar.dataset.islandToolbar !== "top") continue;
				const row = toolbar.querySelector("[data-island-toolbar-tools]")?.getBoundingClientRect();
				const icon = button.querySelector(".island-app-icon")?.getBoundingClientRect();
				const bounds = surface?.getBoundingClientRect();
				const bar = toolbar.getBoundingClientRect();
				if (row && icon && bounds) frames.push({
					top: icon.top - row.top,
					bottom: row.bottom - icon.bottom,
					left: icon.left - row.left,
					right: row.right - icon.right,
					center: (bar.left + bar.right - bounds.left - bounds.right) / 2,
						height: bounds.height,
				});
			} while (performance.now() < deadline);
			return frames;
		});
		assert.ok(frames.length > 0, "The toolbar never moved above Music");
		const peakHeight = Math.max(...frames.map((frame) => frame.height));
		assert.ok(peakHeight > 257, `The expanded shell must overshoot 256 px during the spring, peak ${peakHeight}`);
		assert.ok(frames.every(({ top, bottom, left, right, center }) =>
			Math.min(top, bottom, left, right) >= -1 && Math.abs(center) < 1), JSON.stringify(frames));
		await screenshot(island, "toolbar-transition");
		return { checkedFrames: frames.length, peakHeight };
	}, island);

	await check("native-expanded-controls",async()=>{
		const card=island.locator("[data-music-full]");
		await card.waitFor({state:"visible"});
		// Tauri's production invoke is non-writable. Observe its function, without replacing it or mocking native calls.
		const cdp=await island.context().newCDPSession(island);
		const calls=[], observerErrors=[];
		await cdp.send("Debugger.enable");
		const observed=await cdp.send("Runtime.evaluate",{expression:"window.__TAURI_INTERNALS__.invoke"});
		assert.ok(observed.result.objectId,"Tauri invoke function is not visible to CDP");
		const {breakpointId}=await cdp.send("Debugger.setBreakpointOnFunctionCall",{
			objectId:observed.result.objectId,condition:'cmd === "provider_action" && payload?.id === "music"'
		});
		cdp.on("Debugger.paused", async (event) => {
			try {
				if (event.hitBreakpoints?.includes(breakpointId)) {
					const {result, exceptionDetails}=await cdp.send("Debugger.evaluateOnCallFrame",{
						callFrameId:event.callFrames[0].callFrameId,
						expression:"({action:payload.action,payload:payload.payload})",returnByValue:true,
					});
					if(exceptionDetails) throw new Error("Could not read media request metadata");
					if(result.value) calls.push(result.value);
				}
			} catch(e) { observerErrors.push(String(e)); }
			finally { await cdp.send("Debugger.resume").catch(e=>observerErrors.push(String(e))); }
		});

		const mediaButtons = card.locator("[data-music-controls] button");
		await mediaButtons.nth(0).focus();
		await mediaButtons.nth(0).press("Enter");
		await mediaButtons.nth(2).click();
		assert.equal(await card.locator(".music-skip-feedback").count(), 2);
		await mediaButtons.nth(1).click();
		const seek=card.getByRole("slider",{name:"Playback position"}), bar=await seek.boundingBox();
		await island.mouse.move(bar.x+bar.width*.30,bar.y+bar.height/2);await island.mouse.down();
		await island.mouse.move(bar.x+bar.width*.75,bar.y+bar.height/2,{steps:6});await island.mouse.up();
		await until(async()=>{
			if(observerErrors.length) throw new Error(observerErrors.join("; "));
			return ["previous", "next", "toggle"].every(action => calls.some(call => call.action === action)) && calls.some(x=>x.action==="seek"&&Math.abs(x.payload-135000)<3500);
		},"Missing native transport or drag-to-seek requests",8000).catch(err=>{
			throw new Error(err.message+"; observed "+JSON.stringify(calls)+"; debugger "+observerErrors.join("; "));
		});
		await cdp.send("Debugger.removeBreakpoint",{breakpointId});
		await cdp.detach();
		const output=card.getByRole("button",{name:"Playback output"});
		await output.focus();await output.press("Enter");
		const menu=card.getByRole("group",{name:"Playback output"});
		await menu.waitFor();
		const panel=await box(), pane=await menu.boundingBox();
		assert.ok(pane.y>=panel.y && pane.y+pane.height<=panel.y+panel.height);
		const sound=menu.getByRole("button",{name:"Windows sound settings"});
		await sound.focus();
		await screenshot(island,"volume-menu");
		await sound.click();
		await until(()=>spawnSync("pwsh",["-NoProfile","-Command","if (Get-Process SystemSettings -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"],{encoding:"utf8",timeout:3000}).status===0,"Windows sound settings did not open",15000);
		return {nativePlayAndSeekRequests:true,windowsSoundSettings:true,musicData:"seeded"};
	},island);

	await check("installed-expanded-scale",async()=>{
		const key="island.size.windows.expanded.uniformPercent";
		const baseline=await dims(416, 256);
		assert.equal((await invoke(island,"get_settings",{}))[key] ?? 100,100);
		await settingsValue(island,key,120);
		try {
			assert.equal((await invoke(island,"get_settings",{}))[key],120);
			const larger=await dims(499, 307);
			top(larger.y,baseline.y);
			await screenshot(island,"scale-120");
			return {baseline,larger};
		} finally {
			await settingsValue(island,key,100);
			await dims(416, 256);
		}
	},island);

	await check("music-automatic-and-manual-toolbar", async () => {
		const toolbar = island.locator("[data-island-toolbar]");
		const updateTrack = (title) => emit(island, "provider://update", { id: "music", data: { ...seededMusic, title } });
		await settingsValue(island, "music.autoExpand.label", true);
		try {
			await updateTrack("Manual music remains open");
			await island.getByText("Manual music remains open", { exact: true }).first().waitFor();
			await toolbar.waitFor();
			await dims(416, 256);
			await island.locator("[data-music-controls] button").nth(1).focus();
			await island.keyboard.press("Escape");
			await toolbar.waitFor({ state: "hidden" });
			await updateTrack("Automatic track preview");
			const preview = await dims(352, 166);
			assert.equal(await toolbar.count(), 0);
			await screenshot(island, "automatic-track-preview");
			await surface.click({ position: { x: 176, y: 9 } });
			await toolbar.waitFor();
			assert.equal(await toolbar.getAttribute("data-island-toolbar"), "top");
			await dims(416, 256);
			return { preview, toolbarRestored: true };
		} finally {
			await settingsValue(island, "music.autoExpand.label", false);
		}
	}, island);

	await check("installed-marketplace-with-GitHub-blocked", async () => {
		const dns = await import("node:dns/promises");
		for (const host of ["github.com", "raw.githubusercontent.com", "release-assets.githubusercontent.com"]) {
			const addresses = await dns.lookup(host, { all: true });
			assert.ok(addresses.length && addresses.every(({address}) => address === "127.0.0.1" || address === "::1"), host);
		}
		await invoke(island, "open_settings", {});
		const settings = await byLabel("settings");
		const catalogue = await invoke(settings, "plugin_catalog", {});
		assert.equal(catalogue.formatVersion, 1);
		assert.ok(catalogue.plugins.length >= 25 && catalogue.mirrorSyncedAt > Date.now() - 24 * 60 * 60 * 1000 && !catalogue.fallback);
		const choose = id => {
			const item = catalogue.plugins.find(plugin => plugin.id === id);
			assert.ok(item?.sha256, "Expected verified plugin " + id);
			return item;
		};
		const fresh = choose("com.island.quick-memo");
		const installed = await invoke(settings, "plugin_download", { descriptor: fresh });
		assert.equal(installed.sha256, fresh.sha256);
		assert.equal(installed.manifest.id, fresh.id);
		const oldContent = await readFile(process.env.ISLAND_QA_OLD_TIMER, "utf8");
		const old = await invoke(settings, "plugin_import", { content: oldContent });
		assert.equal(old.manifest.version, "1.1.10");
		const expected = choose("com.island.timer");
		assert.notEqual(old.sha256, expected.sha256);
		const timerContent = await readFile(process.env.ISLAND_QA_TIMER_PACKAGE, "utf8");
		const updated = await invoke(settings, "plugin_import", { content: timerContent });
		assert.equal(updated.manifest.version, "1.2.7");
		const reloaded = await invoke(settings, "plugin_load", { id: expected.id });
		assert.equal(reloaded.sha256, updated.sha256);
		assert.equal(reloaded.manifest.version, "1.2.7");

		const now = Date.now();
		const timerId = "timer-layout-acceptance";
		await island.evaluate(({ now, timerId }) => localStorage.setItem("island_timer_state", JSON.stringify({
			timers: [{ id: timerId, name: "Layout acceptance", mode: "countdown", durationSeconds: 600, remainingSeconds: 600,
				startedAt: now, endAt: now + 600_000, running: true, completed: false, hasStarted: true, lastCompletedAt: null,
				pausedAt: null, snoozeEndAt: null, reminderSequence: 0 }], selectedId: timerId, reminderQueue: [],
		})), { now, timerId });
		const defaults = Object.fromEntries((updated.manifest.settings ?? []).map((field) => [field.key, field.default]));
		const installRecord = { manifest: updated.manifest, installedAt: now, enabled: true, customSettings: defaults,
			source: "marketplace", packageSha256: updated.sha256 };
		const savedPlugins = await invoke(settings, "plugin_save_settings", { plugins: [installRecord], expected: [] });
		assert.equal(savedPlugins[0].packageSha256, updated.sha256);
		const timerTab = island.getByRole("button", { name: "Island Timer", exact: true });
		await timerTab.waitFor({ state: "visible" });
		await timerTab.click();
		const timerPanel = island.locator("[data-timer-running-readout]");
		await timerPanel.waitFor({ state: "visible" });
		// Windows applies its 80% width baseline before the user's uniform scale.
		const expanded = await dims(560 * 0.8, 264);
		const measureTimer = async () => island.evaluate(() => {
			const shell = document.querySelector("[data-swipe-surface]");
			const card = document.querySelector("[data-timer-running-readout]");
			const digits = card?.querySelector("[data-timer-readout]");
			const buttons = card ? [...card.querySelectorAll("button")] : [];
			const toolbar = document.querySelector("[data-island-toolbar]");
			const settings = toolbar?.querySelector('[data-island-toolbar-actions] button:last-child');
			if (!shell || !card || !digits || buttons.length !== 2 || !toolbar || !settings) throw Error("Timer/toolbar layout is incomplete");
			const box = (element) => { const r = element.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, cx:(r.left+r.right)/2, cy:(r.top+r.bottom)/2 }; };
			return { shell:box(shell), card:box(card), digits:box(digits), buttons:buttons.map(box), toolbar:box(toolbar), settings:box(settings),
				caption:card.innerText, rightButtonClass:buttons[1].className };
		});
		const assertTimerLayout = (state) => {
			assert.ok(state.card.left >= state.shell.left && state.card.right <= state.shell.right, JSON.stringify(state));
			assert.ok(state.card.top >= state.shell.top && state.card.bottom <= state.shell.bottom, JSON.stringify(state));
			assert.ok(Math.abs(state.digits.cx - state.card.cx) < 1.5, "Timer digits must remain centered between equal side zones");
			assert.ok(state.buttons.every((button) => button.left >= state.card.left && button.right <= state.card.right && button.top >= state.card.top && button.bottom <= state.card.bottom));
			assert.ok(Math.abs((state.buttons[0].cx - state.digits.cx) - (state.digits.cx - state.buttons[1].cx)) < 2);
			assert.ok(state.toolbar.top >= state.shell.top && state.toolbar.bottom <= state.shell.bottom);
			assert.ok(state.settings.left >= state.shell.left && state.settings.right <= state.shell.right && state.settings.top >= state.shell.top && state.settings.bottom <= state.shell.bottom);
		};
		const running = await measureTimer();
		assertTimerLayout(running);
		assert.match(running.rightButtonClass, /text-\[#F5AD48\]/);
		await screenshot(island, "timer-running");
		await timerPanel.locator("button").nth(1).click();
		await timerPanel.getByRole("button", { name: "Resume", exact: true }).waitFor();
		const paused = await measureTimer();
		assertTimerLayout(paused);
		assert.match(paused.caption, /^\d{2}:\d{2}$/);
		assert.match(paused.rightButtonClass, /text-\[#77CE6B\]/);
		await screenshot(island, "timer-paused");
		await settingsValue(island, "island.size.windows.expanded.uniformPercent", 90);
		const scaled = await dims(560 * 0.8 * 0.9, 264 * 0.9);
		const scaledState = await measureTimer();
		assertTimerLayout(scaledState);
		assert.equal(scaledState.caption, paused.caption);
		assert.ok(scaledState.toolbar.bottom <= scaledState.shell.bottom);
		await screenshot(island, "timer-paused-scale-90");
		await settingsValue(island, "island.size.windows.expanded.uniformPercent", 100);
		await settingsValue(island, "appearance.style", "dynamic");
		await dims(560, 264);
		const notchStart=await box();
		await settingsValue(island,"island.windows.position","right");
		await sleep(550);
		assert.ok(Math.abs((await box()).x-notchStart.x)<1,"Notch cannot follow the floating preset");
		await settingsValue(island,"island.windows.position","center");
		const notchState = await measureTimer();
		assertTimerLayout(notchState);
		assert.equal(notchState.caption, paused.caption);
		await screenshot(island, "timer-paused-notch");
		await settingsValue(island, "appearance.style", "windows");
		await settings.getByText("Appearance",{exact:true}).first().click({timeout:5000});
		await settings.locator('[data-position-preset="center"]').waitFor({timeout:5000});
		const presets=await settings.locator('[data-position-preset]').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().width));
		assert.equal(presets.length,3);
		assert.ok(Math.max(...presets)-Math.min(...presets)<1);
		await dims(448,264);
		await position("left",settings);
		await screenshot(settings,"appearance-position-presets");
		await position("right",settings);
		await position("center",settings);
		return { catalogSize: catalogue.plugins.length, installed: fresh.version, timer: old.manifest.version + " → " + updated.manifest.version,
			expanded, scaled, runningCentered: true, pausedCentered: true, toolbarAccessible: true, notchAdapted: true };
	}, island);

} catch (error) {
	failures.push(String(error));
} finally {
	const status = spawnSync("pwsh", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('dynamic-island.exe','msedgewebview2.exe') } | Select-Object Name,ProcessId,ParentProcessId,@{Name='HasExpectedPort';Expression={ $_.CommandLine -like '*--remote-debugging-port=${port}*' }} | Format-Table | Out-String`], { encoding: "utf8" });
	const diagnostics = `App PID: ${app?.pid}; exit: ${app?.exitCode}; signal: ${app?.signalCode}\n${appOutput}\n${status.stdout ?? ""}\n${status.stderr ?? ""}`;
	await writeFile(path.join(evidence, "startup-diagnostics.txt"), diagnostics);
	if (failures.length) console.log(diagnostics);
	await writeFile(path.join(evidence, "result.txt"), [...log, ...failures.map((f) => `FAIL ${f}`)].join("\n"));
	// Persist and flush real test results before attempting bounded CDP cleanup.
	await new Promise((resolve) => process.stdout.write([...log, ...failures].join("\n") + "\n", resolve));
	if (browser) await Promise.race([browser.close().catch(() => {}), sleep(3500)]);
	if (app?.exitCode === null) app.kill();
	app?.stdout?.destroy();
	app?.stderr?.destroy();
	app?.unref();
}
process.exit(failures.length ? 1 : 0);
