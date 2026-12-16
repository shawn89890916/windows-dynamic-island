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
		GITHUB_ACTIONS,
		RUNNER_ENVIRONMENT,
		ISLAND_BRIDGE_TOKEN: token,
		ISLAND_BRIDGE_PORT: callback,
		COOPANION_ISLAND_PORT: port,
	} = process.env;
	if (GITHUB_ACTIONS !== "true" || RUNNER_ENVIRONMENT !== "github-hosted" || !report || !token) return;
	const proof = { dpr: Number(WOLF_DPR), ok: false, poses: [], stages: [] };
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
				skin: { figure: "ruian-wolf", scheme: "default" },
			}),
		});
		assert(skin.ok);
		await wait(() => state.figure === "ruian-wolf", "real Wolf selection");
		const pose = async () => {
			for (const frame of wc.mainFrame.framesInSubtree) {
				const value = await frame
					.executeJavaScript('document.querySelector("[data-wolf-pose]")?.getAttribute("data-wolf-pose") || null')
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
			assert(
				b.top >= -0.1 &&
					Math.abs(b.bottom - target.y - target.height + 1) < 3.3 &&
					Math.abs(b.center - target.x - target.width / 2) < 3.5,
			);
			assert(b.width > 2 && b.height > 2 && b.width < target.width + 1 && b.height < target.height + 5);
			return b;
		};
		await setScale(0.5);
		proof.small = await metrics(rect);
		await setScale(1);
		proof.before = await metrics(rect);
		assert(proof.small.height < proof.before.height * 0.7);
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
		wc.debugger.attach("1.3");
		const mouse = (type, x, y, button = "none", buttons = 0) =>
			wc.debugger.sendCommand("Input.dispatchMouseEvent", {
				type,
				x,
				y,
				button,
				buttons,
				clickCount: button === "none" ? 0 : 1,
			});
		const flick = async (expectCatch) => {
			await settle();
			await evaluate('document.querySelector("#bubble .b-close")?.click();true');
			const [{ x, y }] = [...(await layout()).hit].sort((a, b) => b.r - a.r);
			const o = await evaluate("({x:screenX,y:screenY,w:innerWidth,h:innerHeight})");
			const startX = Math.max(6, Math.round(x)),
				startY = Math.max(6, Math.round(y));
			const tx = Math.round(rect.x + rect.width / 2 - o.x),
				yRelease = rect.y + rect.height + 34 - o.y;
			const yStart = Math.min(355, o.h - 18);
			assert(yStart - yRelease >= 65 && yRelease + o.y > rect.y + rect.height);
			await mouse("mouseMoved", startX, startY);
			await mouse("mousePressed", startX, startY, "left", 1);
			await wait(async () => (await layout()).pressing, "native pointer grip", 4500);
			await mouse("mouseMoved", Math.max(12, Math.min(o.w - 12, startX + 38)), Math.max(12, startY - 38), "none", 1);
			await sleep(80);
			await mouse("mouseMoved", tx, yStart, "none", 1);
			await sleep(120);
			await wait(async () => (await layout()).mode === "drag", "native drag", 5000);
			await witness("grab", "swing", "dangle");
			for (let j = 0; j < 8; ++j) {
				await mouse("mouseMoved", tx + 7 - j, Math.round(yStart + ((yRelease - yStart) * (j + 1)) / 8), "none", 1);
				await sleep(13);
			}
			await mouse("mouseReleased", tx, yRelease, "left", 0);
			if (expectCatch) await wait(() => state.docked, "real toss absorbed from below", 3500);
			else {
				await sleep(1600);
				assert(!state.docked, "masked magnet must miss");
			}
		};
		await flick(false);
		await hidden("unmask", true);
		await flick(true);
		wc.debugger.detach();
		proof.after = await metrics(rect);
		assert(Math.abs(proof.before.height - proof.after.height) < 2.5);
		assert.equal(await scale(), 1);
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
