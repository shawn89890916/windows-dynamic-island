// GitHub-hosted Windows runner only. This is a SECOND pass, after signed host acceptance.
// No application/profile writes: inject a single fixed observer into a disposable copy,
// never the installed runtime. No inspector port, external RPC or desktop screenshots.
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, cp, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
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
const privatePacks = join(dir, "synthetic-private-packs");
function png(w, h, x, y, w2, h2) {
	const uint = (n) => {
		const b = Buffer.alloc(4);
		b.writeUInt32BE(n >>> 0);
		return b;
	};
	const chunk = (name, data) => {
		const bytes = Buffer.concat([Buffer.from(name), data]);
		let crc = 0xffffffff;
		for (const b of bytes) {
			crc ^= b;
			for (let i = 0; i < 8; ++i) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
		}
		return Buffer.concat([uint(data.length), bytes, uint(~crc)]);
	};
	const rows = Buffer.alloc((1 + w * 4) * h);
	for (let yy = y; yy < y + h2; ++yy)
		for (let xx = x; xx < x + w2; ++xx) rows.writeUInt32BE(0xa030f0ff, yy * (1 + w * 4) + 1 + xx * 4);
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", Buffer.concat([uint(w), uint(h), Buffer.from([8, 6, 0, 0, 0])])),
		chunk("IDAT", deflateSync(rows)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}
for (const [id, ink] of [
	["qa-wide", [16, 142, 224, 105]],
	["qa-tall", [83, 13, 93, 228]],
]) {
	const path = join(privatePacks, id);
	await mkdir(join(path, "poses"), { recursive: true });
	await writeFile(
		join(path, "figure.json"),
		JSON.stringify({
			manifest: 2,
			api: 2,
			id,
			version: "1.0.0",
			name: { en: id, zh: id },
			about: { en: "Isolated synthetic local body", zh: "隔离测试占位图" },
			entry: "figure.js",
			export: "make",
			thumb: "poses/idle.png",
			...(id === "qa-wide" ? { dockGeometry: { idle: "poses/idle.png" } } : {}),
			axes: [],
			parts: [],
			vocab: [],
		}),
	);
	await writeFile(join(path, "poses", "idle.png"), png(256, 256, ...ink));
	await writeFile(
		join(path, "figure.js"),
		`export function make(base,{kit,host}) {
    const i=document.createElementNS("http://www.w3.org/2000/svg","image");
    for(const [k,v] of Object.entries({width:"256",height:"256",preserveAspectRatio:"xMidYMax meet",href:new URL("poses/idle.png",base).href}))i.setAttribute(k,v);
    return kit.createBody(host,{figure:{draw(g){if(i.parentNode!==g)g.append(i);},poke(){return {part:"body"};}}});
  }`,
	);
}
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
const pixelFailures = [];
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
			COOPANION_PACK_ROOTS: privatePacks,
			INK_OUTPUT: process.cwd(),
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
		assert.equal(proof.samples?.length, 6);
		assert.equal(code, 0);
		pixelFailures.push(...(proof.pixelFailures ?? []).map((x) => [dpr, ...x]));
	} finally {
		clearTimeout(watchdog);
	}
}

assert.deepEqual(pixelFailures, [], "All six skins must meet the documented visible-pixel margins at both DPIs");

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
		const { join } = require("node:path");
		const monitor = await wc.executeJavaScript(
			"({x:screenX,y:screenY,w:innerWidth,h:innerHeight,d:devicePixelRatio,o:location.origin})",
		);
		assert.equal(monitor.d, proof.dpr);
		const head = 32;
		for (const id of ["coo", "ruian-wolf", "lxk", "yyq", "qa-wide", "qa-tall"]) {
			const skin = await fetch(`${monitor.o}/api/skin`, {
				method: "POST",
				headers: { Origin: monitor.o, "Content-Type": "application/json" },
				body: JSON.stringify({ skin: { figure: id, scheme: "default" } }),
			});
			assert(skin.ok, `choose ${id}`);
			await wait(() => state?.figure === id, `native wardrobe exposes ${id}`);
			if (id.startsWith("qa-")) await wait(() => state.inkAspect, `verified local ink ${id}`);
			const rect = {
				x: Math.round(monitor.x + monitor.w / 2),
				y: monitor.y + head,
				width: Math.round(27 * (state.inkAspect ?? 1.18)),
				height: 27,
			};
			const measure = async (target) => {
				await post("bounds", { islandRect: target });
				await sleep(1100);
				const clip = {
					x: target.x - monitor.x - 9,
					y: target.y - monitor.y - 10,
					width: target.width + 18,
					height: target.height + 20,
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
				assert(maxx - minx > 3 && maxy - miny > 3, `real silhouette ${id}`);
				return {
					left: (minx * clip.width) / w - 9,
					right: (maxx * clip.width) / w - 9,
					top: (miny * clip.height) / h - 10,
					bottom: (maxy * clip.height) / h - 10,
					x: target.x,
					parts: components.slice(0, 6),
					png: snap.toPNG(),
				};
			};
			await post("bounds", { islandRect: rect });
			await post("visibility", { mode: "unmask" });
			if (!state.docked) await post("dock", {});
			await wait(() => state.docked, `dock on the native surface ${id}`);
			const a = await measure(rect),
				b = await measure({ ...rect, x: rect.x + 68 }),
				c = await measure(rect);

			for (const [i, sample] of [a, b, c].entries()) {
				fs.writeFileSync(join(process.env.INK_OUTPUT, `pet-ink-${proof.dpr}-${id}-${i}.png`), sample.png);
				delete sample.png;
			}
			(proof.samples ??= []).push({ id, rect: [rect.width, rect.height], before: a, expanded: b, returned: c });
			status();

			const failures = (proof.pixelFailures ??= []);
			for (const [i, q] of [a, b, c].entries()) {
				if (!(q.top <= -0.4 && q.top >= -8)) failures.push([id, i, "head", q.top]);
				if (!(Math.abs(q.bottom - rect.height) < 2.3)) failures.push([id, i, "feet", q.bottom]);
				if (!(q.left >= -2 && q.right <= rect.width + 2)) failures.push([id, i, "width", q.left, q.right]);
			}
			if (!(Math.abs(a.top - b.top) < 2 && Math.abs(c.bottom - b.bottom) < 2)) {
				failures.push([id, "horizontal animation changed vertical pixels", a.top, b.top, c.bottom, b.bottom]);
			}
			status();
		}
		proof.ok = true;
	} catch (error) {
		proof.error = String(error.message).replaceAll(token, "<redacted>").slice(0, 300);
	} finally {
		proof.finished = true;
		status();
		server.close();
	}
}
