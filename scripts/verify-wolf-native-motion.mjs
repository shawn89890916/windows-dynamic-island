// GitHub-hosted Windows runner only. This is a SECOND pass, after signed host acceptance.
// No application/profile writes: inject a single fixed observer into a disposable copy,
// never the installed runtime. No inspector port, external RPC or desktop screenshots.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";

const env = process.env;
assert.equal(env.GITHUB_ACTIONS, "true");
assert.equal(env.RUNNER_OS, "Windows");
assert.equal(env.RUNNER_ENVIRONMENT, "github-hosted");
assert.equal(process.platform, "win32");
const dir = await mkdtemp(join(env.RUNNER_TEMP, "wolf-dpi-"));
const copy = join(dir, "copy");
const source = join(env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion", "portable");
await cp(source, copy, { recursive: true, errorOnExist: true, force: false });
const pkg = join(copy, "resources", "app", "node_modules", "cortico-world-desktop-pet");
const entry = join(pkg, "host", "electron-main.cjs");
const outer = join(copy, "resources", "app", "app", "main.cjs");
await writeFile(
	outer,
	(await readFile(outer, "utf8")) +
		`
; if (!process.argv.includes("--pet-host") && process.env.WOLF_REPORT) {
	const done = setInterval(() => {
		try {
			if (!JSON.parse(require("node:fs").readFileSync(process.env.WOLF_REPORT,"utf8")).finished) return;
			clearInterval(done);
			require("electron").app.quit();
		} catch {}
	}, 250);
}
`,
);
const original = await readFile(entry, "utf8");
assert(original.includes("experienceV1: true") && original.includes("showInactive()"));
assert((await readdir(join(pkg, "web", "ruian-wolf"))).includes("island-actions.json"));
await writeFile(entry, `void (${observer.toString()})();\n${original}`);
async function port() {
	const socket = createServer();
	socket.listen(0, "127.0.0.1");
	await once(socket, "listening");
	const n = socket.address().port;
	await new Promise((resolve) => socket.close(resolve));
	return String(n);
}
for (const dpr of [1, 2]) {
	const profile = join(dir, `profile-${dpr}`);
	const report = join(dir, `report-${dpr}.json`);
	const callback = await port();
	let control;
	do {
		control = await port();
	} while (callback === control);
	const child = spawn(join(copy, "Coopanion.exe"), [`--force-device-scale-factor=${dpr}`], {
		cwd: copy,
		windowsHide: true,
		stdio: "ignore",
		env: {
			...env,
			ISLAND_BRIDGE_TOKEN: randomBytes(32).toString("hex"),
			ISLAND_BRIDGE_PORT: callback,
			COOPANION_ISLAND_PORT: control,
			CORTICO_COMPANION_DATA: profile,
			WOLF_DPR: String(dpr),
			WOLF_REPORT: report,
		},
	});
	const watchdog = setTimeout(() => child.kill(), 130000);
	try {
		const [code] = await once(child, "exit");
		const proof = JSON.parse(await readFile(report, "utf8"));
		console.log("Isolated native renderer:", JSON.stringify(proof));
		assert.equal(proof.ok, true);
		assert.equal(code, 0);
	} finally {
		clearTimeout(watchdog);
	}
}

// This self-contained function is prepended only to the disposable QA process's host module.
async function observer() {
	const { BrowserWindow } = require("electron");
	const fs = require("node:fs"),
		http = require("node:http"),
		assert = require("node:assert/strict");
	const {
		WOLF_REPORT: report,
		WOLF_DPR,
		ISLAND_QA_YYQ,
		GITHUB_ACTIONS,
		RUNNER_ENVIRONMENT,
		ISLAND_BRIDGE_TOKEN: token,
		ISLAND_BRIDGE_PORT: callback,
		COOPANION_ISLAND_PORT: port,
	} = process.env;
	if (GITHUB_ACTIONS !== "true" || RUNNER_ENVIRONMENT !== "github-hosted" || !report || !token) return;
	const yyq = ISLAND_QA_YYQ === "true";
	const figure = yyq ? "yyq" : "ruian-wolf";
	const proof = { figure, dpr: Number(WOLF_DPR), ok: false, poses: [], stages: [] };
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	let state, win;
	const server = http.createServer((req, res) => {
		if (req.headers["x-island-token"] !== token) return res.writeHead(403).end();
		let text = "";
		req.on("data", (d) => {
			text += d;
		});
		req.on("end", () => {
			try {
				const s = JSON.parse(text);
				if (req.url === "/pet/state" && s.nativeDock) state = s;
				res.writeHead(204).end();
			} catch {
				res.writeHead(400).end();
			}
		});
	});
	server.listen(Number(callback), "127.0.0.1");
	const status = () => fs.writeFileSync(report, JSON.stringify(proof));
	const wait = async (check, stage, timeout = 10000) => {
		proof.stages.push(stage);
		status();
		for (const stop = Date.now() + timeout; Date.now() < stop; ) {
			const value = await check();
			if (value) return value;
			await sleep(45);
		}
		throw Error(`Timeout: ${stage}`);
	};
	const post = async (route, payload = {}, expected = 204) => {
		const r = await fetch(`http://127.0.0.1:${port}/island/${route}`, {
			method: "POST",
			headers: { "x-island-token": token },
			body: JSON.stringify(payload),
		});
		assert.equal(r.status, expected, `${route} status ${r.status} expected ${expected}`);
	};
	const visibility = (mode) => post("visibility", { mode });
	const base = { source: "dynamic-island", motion: "high" };
	const event = (event, motion = "high") => post("event", { ...base, event, motion });
	const preview = (word, expected) => post("preview", { ...base, word }, expected);
	try {
		status();
		await wait(() => state?.experienceV1, "real bridge", 30000);
		win = await wait(
			() =>
				BrowserWindow.getAllWindows().find((w) =>
					/^http:\/\/127\.0\.0\.1:\d+\/pet(?:[#?/]|$)/.test(w.webContents.getURL()),
				),
			"pet window",
		);
		const wc = win.webContents;
		const evaluate = (code) => wc.executeJavaScript(code);
		const origin = await evaluate("location.origin");
		assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin));
		const dims = await evaluate("({dpr:devicePixelRatio,h:innerHeight,w:innerWidth,x:screenX,y:screenY})");
		proof.dims = dims;
		assert.equal(dims.dpr, proof.dpr);
		const rect = {
			x: Math.min(390, Math.floor(dims.w * 0.49)),
			y: 96,
			width: 32,
			height: 27,
		};
		const layout = () => evaluate("window.qaLayout");
		await evaluate(
			'window.addEventListener("message", e => {if(e.data?.t==="frame" && e.data.layout?.box) window.qaLayout=e.data.layout;});true',
		);
		await post("bounds", { islandRect: rect });
		await visibility("unmask");
		await post("dock");
		await wait(() => state.docked && win.isVisible(), "first dock");
		await wait(layout, "renderer frame");
		if (state.figure !== "ruian-wolf") await preview("wolf-focus", 503);
		const skin = await fetch(`${origin}/api/skin`, {
			method: "POST",
			headers: { Origin: origin, "Content-Type": "application/json" },
			body: JSON.stringify({
				skin: { figure, scheme: "default" },
			}),
		});
		assert(skin.ok);
		await wait(() => state.figure === figure, "real native wardrobe selection");
		const pose = async () => {
			for (const frame of wc.mainFrame.framesInSubtree) {
				const value = await frame
					.executeJavaScript(
						yyq
							? 'document.querySelector("[data-yyq-pose]")?.getAttribute("data-yyq-pose") || null'
							: 'document.querySelector("[data-wolf-pose]")?.getAttribute("data-wolf-pose") || null',
					)
					.catch(() => null);
				if (value) return value;
			}
			return null;
		};
		const witness = async (...names) => {
			const found = await wait(
				async () => {
					const v = await pose();
					return names.includes(v) && v;
				},
				names.join("/"),
				8500,
			);
			proof.poses.push(found);
		};
		const scale = () =>
			evaluate(
				'Number(document.querySelector(\'.head-slider[data-kind="size"] [role="slider"]\').getAttribute("aria-valuenow"))',
			);
		const setScale = async (value) => {
			await evaluate(
				'(()=>{const el=document.querySelector(\'.head-slider[data-kind="size"] [role="slider"]\');for (const key of ["Home",...Array(' +
					(value === 1 ? 10 : 0) +
					').fill("ArrowRight")])el.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true}));return true})()',
			);
			await wait(async () => (await scale()) === value, `size slider ${value}`);
			await sleep(650);
		};
		const metrics = async (target) => {
			await sleep(1200);
			const b = await evaluate(
				"(()=>{const b=window.qaLayout.box;return {top:b.y+screenY,bottom:b.y+b.h+screenY,width:b.w,height:b.h,center:b.x+b.w/2+screenX}})()",
			);
			const measureVisibleInk = yyq && process.env.ISLAND_QA_PET_GEOMETRY === "true";
			assert(
				(measureVisibleInk || b.top >= -0.1) &&
					Math.abs(b.bottom - target.y - target.height + 1) < 3.3 &&
					Math.abs(b.center - target.x - target.width / 2) < 3.5,
				`Logical footprint must be anchored to the capsule: ${JSON.stringify({ bounds: b, target })}`,
			);
			if (measureVisibleInk) {
				const pos = await evaluate("({x:screenX,y:screenY})");
				const clip = {
					x: Math.max(0, Math.floor(target.x - pos.x - 9)),
					y: Math.max(0, Math.floor(target.y - pos.y - 10)),
					width: Math.ceil(target.width + 18),
					height: Math.ceil(target.height + 20),
				};
				const snap = await wc.capturePage(clip);
				const bmp = snap.toBitmap(),
					shape = snap.getSize();
				const p = Math.sqrt(bmp.length / (4 * shape.width * shape.height));
				const w = Math.round(shape.width * p),
					h = Math.round(shape.height * p);

				// Windows/WebView occasionally composits the cursor inside capturePage.
				// Keep the raw photograph, but measure the connected opaque body
				// separately from disconnected pixels (the stock Coo eyes are
				// inside its body's detected rectangle and do not alter that box).
				const mask = new Uint8Array(w * h);
				for (let n = 0; n < mask.length; n++) {
					const q = n * 4;
					if (bmp[q + 3] >= 180 && (bmp[q] >= 20 || bmp[q + 1] >= 20 || bmp[q + 2] >= 20)) mask[n] = 1;
				}
				const components = [];
				for (let n = 0; n < mask.length; n++) {
					if (!mask[n]) continue;
					const q = [n];
					mask[n] = 0;
					let minx = w,
						miny = h,
						maxx = 0,
						maxy = 0;
					for (let k = 0; k < q.length; k++) {
						const x = q[k] % w,
							y = Math.floor(q[k] / w);
						minx = Math.min(minx, x);
						miny = Math.min(miny, y);
						maxx = Math.max(maxx, x + 1);
						maxy = Math.max(maxy, y + 1);
						for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) {
							for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) {
								const k = j * w + i;
								if (mask[k]) {
									mask[k] = 0;
									q.push(k);
								}
							}
						}
					}
					components.push({ count: q.length, minx, miny, maxx, maxy });
				}
				components.sort((a, b) => b.count - a.count);
				const { minx, miny, maxx, maxy } = components[0] ?? {};
				assert(maxx - minx > 3 && maxy - miny > 3, "actual connected pet body");
				const pixels = {
					top: clip.y + pos.y + (miny * clip.height) / h,
					bottom: clip.y + pos.y + (maxy * clip.height) / h,
					width: ((maxx - minx) * clip.width) / w,
					height: ((maxy - miny) * clip.height) / h,
					center: clip.x + pos.x + ((minx + maxx) * clip.width) / (2 * w),
				};
				assert(
					pixels.width > 2 &&
						pixels.height > 2 &&
						pixels.width <= target.width + 1 &&
						miny > 0 &&
						pixels.top >= Math.max(pos.y, target.y - 8) - 0.1 &&
						Math.abs(pixels.bottom - target.y - target.height) < 2.3 &&
						Math.abs(pixels.center - target.x - target.width / 2) < 3.5,
					`Visible native body must fully fit around the target, ${JSON.stringify({ pixels, target })}`,
				);
				return pixels;
			}
			assert(b.width > 2 && b.height > 2 && b.width < target.width + 1 && b.height < target.height + 5);
			return b;
		};
		await setScale(0.5);
		proof.small = await metrics(rect);
		await setScale(1);
		proof.before = await metrics(rect);
		assert(proof.small.height < proof.before.height * 0.7);
		if (yyq) {
			await witness("idle");
			await evaluate(
				`(() => { const f=[...document.querySelectorAll("iframe.figure-frame")].find(x=>x.getAttribute("src")?.includes("pack=yyq")); if(!f) return false; f.contentWindow.postMessage({t:"do",word:"yyq-salute"},"*");return true })()`,
			).then((v) => assert(v, "actual isolated native figure frame"));
			await witness("salute");
		} else {
			await preview("unsupported-preview", 400);
			await event("hydration.due");
			await witness("drink", "water");
			await event("timer.started");
			await witness("focus", "write");
			await event("music.playing", "low");
			await witness("music");
			await preview("wolf-approval");
			await witness("approval", "worried");
			await witness("idle", "blink", "sit");
		}
		const hidden = async (mode, shouldShow) => {
			await visibility(mode);
			await wait(() => win.isVisible() === shouldShow, `${mode} visible=${shouldShow}`);
			await sleep(160);
			assert.equal(win.isFocused(), false, "pet must not take focus");
		};
		await hidden("hide", false);
		await event("hydration.due");
		await preview("wolf-water", 503);
		await sleep(400);
		assert(state.hidden && state.docked && !win.isVisible());
		// Manual hiding invalidates the remembered magnetic target. A real host
		// must provide a new visible anchor before the docked pet can reappear.
		await hidden("show", false);
		await post("dock", {}, 503);
		await post("bounds", { islandRect: rect });
		assert(!win.isVisible(), "fresh bounds alone should not expose the body");
		await hidden("unmask", true);
		await hidden("mask", false);
		await post("dock", {}, 503);
		await hidden("unmask", true);
		assert(!state.hidden && state.docked);
		await post("release", { islandRect: rect, impulse: { vx: 130, vy: 50 } });
		const settle = () =>
			wait(
				async () => {
					const f = await layout();
					return !state.docked && f && f.mode === "idle" && f.box.w > 1;
				},
				"settle on desktop",
				18000,
			);
		await settle();
		await hidden("hide", false);
		await hidden("show", true);
		assert(!state.hidden && !state.docked);
		await hidden("mask", true);
		await post("dock", {}, 503);
		// CDP coordinates do not update the cursor that the native click-through window polls.
		// Use the disposable runner's actual Win32 pointer and its exact client pixel rectangle.
		const user32 = require("koffi").load("user32.dll");
		const getClient = user32.func("int __stdcall GetClientRect(intptr_t hwnd, void *rect)");
		const toScreen = user32.func("int __stdcall ClientToScreen(intptr_t hwnd, void *point)");
		const exStyle = user32.func("int32_t __stdcall GetWindowLongW(intptr_t hwnd, int index)");
		const openInput = user32.func("intptr_t __stdcall OpenInputDesktop(uint32_t flags, int inherit, uint32_t access)");
		const closeInput = user32.func("int __stdcall CloseDesktop(intptr_t desktop)");
		const errorCode = require("koffi").load("kernel32.dll").func("uint32_t __stdcall GetLastError()");
		const desktop = openInput(0, 0, 1);
		proof.inputDesktop = Boolean(desktop);
		if (desktop) closeInput(desktop);
		proof.zoom = wc.getZoomFactor();
		const getCursor = user32.func("int __stdcall GetCursorPos(void *point)");
		const moveCursor = user32.func("int __stdcall SetCursorPos(int x, int y)");
		const mouseButton = user32.func(
			"void __stdcall mouse_event(uint32_t mask, uint32_t x, uint32_t y, uint32_t delta, uintptr_t extra)",
		);
		const handle = win.getNativeWindowHandle();
		const hwnd = handle.length === 8 ? handle.readBigInt64LE(0) : BigInt(handle.readInt32LE(0));
		const clientPoint = (x, y, viewport) => {
			const r = Buffer.alloc(16);
			const p = Buffer.alloc(8);
			assert(getClient(hwnd, r), "read the pet window's real client area");
			const w = r.readInt32LE(8),
				h = r.readInt32LE(12);
			assert(
				x >= 0 && y >= 0 && x < viewport.w && y < viewport.h && w > 0 && h > 0,
				"native pointer must be in the visible client area",
			);
			p.writeInt32LE(Math.round((x * w) / viewport.w), 0);
			p.writeInt32LE(Math.round((y * h) / viewport.h), 4);
			assert(toScreen(hwnd, p), "map exact window coordinates to screen pixels");
			return { x: p.readInt32LE(0), y: p.readInt32LE(4), w, h };
		};
		const move = (x, y, viewport) => {
			const pixel = clientPoint(x, y, viewport);
			assert(moveCursor(pixel.x, pixel.y), "move the Windows runner's real cursor");
			return pixel;
		};
		const sendCdp = (type, x, y, held = false) =>
			wc.debugger.sendCommand("Input.dispatchMouseEvent", {
				type,
				x,
				y,
				buttons: held ? 1 : 0,
				button: type === "mouseMoved" ? "none" : "left",
				clickCount: type === "mouseMoved" ? 0 : 1,
				pointerType: "mouse",
			});
		let scaledInput = null,
			realPointer = null;
		await evaluate(`(() => {
			window.qaRealInput={};
			for (const event of ["pointermove","pointerdown","pointerup","pointercancel","gotpointercapture","lostpointercapture"])
				window.addEventListener(event,e=>{window.qaRealInput[event]={x:e.clientX,y:e.clientY,trusted:e.isTrusted,target:e.target?.id,buttons:e.buttons}},true);
			return true;
		})()`);
		proof.pointer = [];
		const dialogProbe = () =>
			evaluate(`(() => {
			const b=document.querySelector(".bubble.talk[data-island-dialog]:not([hidden])");
			const body=b?.querySelector(".d-body:not([hidden])");
			const cards=body?.querySelectorAll(".d-card")?.length;
			const close=b?.querySelector(".b-close");
			if(!b||!body||!cards||!close) return null;
			const r=b.getBoundingClientRect(), p=window.qaLayout?.box, c=close.getBoundingClientRect();
			return { top:r.top, bottom:r.bottom, h:window.innerHeight, bodyTop:p?.y, bodyBottom:p&&p.y+p.h,
				bodyContent:body.scrollHeight, bodyView:body.clientHeight, cards, closeVisible:c.left>=0&&c.right<=innerWidth&&c.top>=0&&c.bottom<=innerHeight };
		})()`);
		await wait(dialogProbe, "author's real first-run choice dialog is present");
		await sleep(360); // assess the settled original entry animation, not its overshoot
		proof.firstRunDialog = await dialogProbe();
		assert(proof.firstRunDialog, "the original dialog stays open over the desktop");
		assert(proof.firstRunDialog.closeVisible, "the real close button remains on screen");
		assert(
			proof.firstRunDialog.top >= 0 && proof.firstRunDialog.bottom <= proof.firstRunDialog.h + 0.4,
			"the real dialog fits the viewport",
		);
		assert(
			proof.firstRunDialog.bottom < proof.firstRunDialog.bodyTop ||
				proof.firstRunDialog.top > proof.firstRunDialog.bodyBottom,
			"the original interactive dialogue cannot cover the desktop pet",
		);
		if (proof.dpr === 2)
			assert(
				proof.firstRunDialog.bodyContent > proof.firstRunDialog.bodyView,
				"the 200% dialog can scroll to all the original choices",
			);
		const flick = async (expectCatch) => {
			await settle();
			await evaluate("window.qaRealInput={};true");
			const o = await evaluate("({x:screenX,y:screenY,w:innerWidth,h:innerHeight})");
			const report = { viewport: o };
			proof.pointer.push(report);
			let start = null;
			const f = await layout();
			report.body = { box: f.box, hit: f.hit };
			const offsets = [
				[0, 0],
				[0, -0.4],
				[0, 0.4],
				[-0.4, 0],
				[0.4, 0],
				[-0.35, -0.35],
				[0.35, -0.35],
			];
			const targets = [...f.hit]
				.sort((a, b) => b.r - a.r)
				.flatMap((hit) =>
					offsets.map(([dx, dy]) => ({ x: Math.round(hit.x + dx * hit.r), y: Math.round(hit.y + dy * hit.r) })),
				)
				.filter((point) => point.x > 2 && point.x < o.w - 2 && point.y > 2 && point.y < o.h - 2);
			report.targets = targets;
			report.hitTrace = [];
			for (const target of targets) {
				const info = await evaluate(`(() => {
					const describe=e=>e&&({tag:e.tagName,id:e.id,cls:typeof e.className==='string'?e.className:e.className?.baseVal,ancestor:e.parentElement?.id,rect:e.getBoundingClientRect().toJSON(),clip:getComputedStyle(e).clipPath,pointer:getComputedStyle(e).pointerEvents,visibility:getComputedStyle(e).visibility});
					const nodes=document.elementsFromPoint(${target.x},${target.y});
					const el=nodes[0];
					const stage=document.querySelector('#stage');
					return {target:el?.id,stack:nodes.slice(0,4).map(describe),parent:describe(el?.parentElement),stage:describe(stage),scale:visualViewport.scale};
				})()`);
				report.hitTrace.push({ point: target, ...info });
				if (report.hitTrace.length === 1)
					assert(info?.target === "stage", "the centre of the actual pet remains graspable");
				if (info?.target !== "stage") continue;
				report.physical = clientPoint(target.x, target.y, o);
				if (realPointer === null) {
					realPointer = Boolean(moveCursor(report.physical.x, report.physical.y));
					if (!realPointer) report.setCursorError = errorCode();
				}
				if (realPointer) {
					move(target.x, target.y, o);
					await sleep(110);
					const p = Buffer.alloc(8);
					assert(getCursor(p), "read back the same real cursor");
					report.os = { x: p.readInt32LE(0), y: p.readInt32LE(4) };
					report.clickThrough = Boolean(exStyle(hwnd, -20) & 0x20);
					if (report.clickThrough || report.os.x !== report.physical.x || report.os.y !== report.physical.y) continue;
					report.transport = "Win32 actual cursor";
				} else {
					report.transport = "Windows native Electron window, Chromium pointer delivery (not hardware input)";
					if (!wc.debugger.isAttached()) wc.debugger.attach("1.3");
					report.calibration = [];
					let calibrated = null;
					for (const factor of [...new Set([scaledInput, 1, 1 / proof.dpr, proof.dpr].filter(Boolean))]) {
						await sendCdp("mouseMoved", 2, 2).catch(() => {});
						await evaluate("delete window.qaRealInput.pointermove; true");
						await sendCdp("mouseMoved", target.x * factor, target.y * factor).catch(() => {});
						await sleep(55);
						const heard = await evaluate("window.qaRealInput.pointermove ?? null");
						report.calibration.push({ factor, heard });
						if (heard?.trusted && heard.target === "stage" && Math.hypot(heard.x - target.x, heard.y - target.y) <= 2) {
							calibrated = factor;
							break;
						}
					}
					if (!calibrated) continue;
					scaledInput = calibrated;
				}
				start = target;
				break;
			}
			assert(start, "accessible native renderer hit and calibrated pointer transport");
			const { x: startX, y: startY } = start;
			const tx = Math.round(rect.x + rect.width / 2 - o.x),
				yRelease = rect.y + rect.height + 34 - o.y;
			const yStart = Math.min(355, o.h - 18);
			assert(yStart - yRelease >= 65 && yRelease + o.y > rect.y + rect.height);
			const position = async (x, y) => {
				if (realPointer) move(x, y, o);
				else await sendCdp("mouseMoved", x * scaledInput, y * scaledInput, true);
			};
			if (realPointer) mouseButton(0x0002, 0, 0, 0, 0);
			else await sendCdp("mousePressed", startX * scaledInput, startY * scaledInput, true);
			try {
				await wait(
					async () => {
						report.down = await evaluate("window.qaRealInput.pointerdown ?? null");
						return (
							report.down?.trusted &&
							report.down.target === "stage" &&
							Math.hypot(report.down.x - startX, report.down.y - startY) <= 2 &&
							(await layout()).pressing
						);
					},
					"native pointer grip",
					4500,
				);
				await position(Math.max(12, Math.min(o.w - 12, startX + 38)), Math.max(12, startY - 38));
				await sleep(80);
				await position(tx, yStart);
				await sleep(120);
				await wait(async () => (await layout()).mode === "drag", "native drag", 5000);
				if (yyq) await witness("toss");
				else await witness("grab", "swing", "dangle");
				for (let j = 0; j < 8; ++j) {
					await position(tx + 7 - j, Math.round(yStart + ((yRelease - yStart) * (j + 1)) / 8));
					await sleep(13);
				}
				await position(tx, yRelease);
			} finally {
				if (realPointer) mouseButton(0x0004, 0, 0, 0, 0);
				else await sendCdp("mouseReleased", tx * scaledInput, yRelease * scaledInput);
			}
			await wait(
				async () => {
					report.up = await evaluate("window.qaRealInput.pointerup ?? null");
					return report.up?.trusted && Math.hypot(report.up.x - tx, report.up.y - yRelease) <= 2;
				},
				"native pointer release below the capsule",
				3000,
			);
			if (expectCatch) await wait(() => state.docked, "real toss absorbed from below", 3500);
			else {
				await sleep(1600);
				assert(!state.docked, "masked magnet must miss");
			}
		};
		await flick(false);
		await hidden("unmask", true);
		await flick(true);
		if (wc.debugger.isAttached()) wc.debugger.detach();
		proof.after = await metrics(rect);
		assert(Math.abs(proof.before.height - proof.after.height) < 2.5);
		assert.equal(await scale(), 1);
		if (yyq) {
			const expanded = { ...rect, x: rect.x + 64 };
			await post("bounds", { islandRect: expanded });
			const wider = await metrics(expanded);
			assert(Math.abs(wider.bottom - proof.after.bottom) < 2.5 && Math.abs(wider.height - proof.after.height) < 2.5);
			await post("bounds", { islandRect: rect });
			const restored = await metrics(rect);
			assert(Math.abs(restored.center - proof.after.center) < 2.5 && Math.abs(restored.bottom - wider.bottom) < 2.5);
		}
		const top = { ...rect, y: 4 };
		await post("bounds", { islandRect: top });
		proof.top = await metrics(top);
		const local = await evaluate("({x:screenX,y:screenY})");
		const crop = await wc.capturePage({
			x: top.x - local.x - 8,
			y: 0,
			width: top.width + 16,
			height: 40,
		});
		assert(!crop.isEmpty());
		const bgra = crop.toBitmap();
		let opaque = 0;
		for (let i = 3; i < bgra.length; i += 4) if (bgra[i] > 80) ++opaque;
		assert(opaque > 30 && opaque < (bgra.length / 4) * 0.9, "transparent renderer crop must show a real body");
		proof.opaque = opaque;
		fs.writeFileSync(`${report}.png`, crop.toPNG());
		proof.ok = true;
	} catch (error) {
		proof.error = String(error.message).replaceAll(token, "<redacted>").slice(0, 300);
	} finally {
		proof.finished = true;
		status();
		server.close();
	}
}
