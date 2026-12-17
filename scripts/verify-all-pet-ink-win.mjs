// GitHub-hosted Windows only. Capture the approved disposable pet WebContents,
// never the Windows desktop, independent pet instance, Settings data or user profile.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

assert.equal(process.platform, "win32");
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
const work = await mkdtemp(join(process.env.RUNNER_TEMP, "pet-ink-"));
const exe = join(work, "verified-copy");
const privatePacks = join(work, "synthetic-private-packs");
await cp(join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland/coopanion/portable"), exe, { recursive: true });
const project = join(exe, "resources", "app");
const outer = join(project, "app", "main.cjs");
const host = join(project, "node_modules", "cortico-world-desktop-pet", "host", "electron-main.cjs");
const report = join(work, "report.json");
async function port() {
	const listener = createServer();
	listener.listen(0, "127.0.0.1");
	await once(listener, "listening");
	const { port } = listener.address();
	await new Promise((resolve) => listener.close(resolve));
	return String(port);
}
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
	`${await readFile(outer, "utf8")}\nif(!process.argv.includes("--pet-host")&&process.env.INK_REPORT) {
  const t=setInterval(()=>{try{ if(JSON.parse(require("node:fs").readFileSync(process.env.INK_REPORT,"utf8")).done) {clearInterval(t);require("electron").app.quit();} }catch{}},200);
}`,
);
await writeFile(host, `void (${observer.toString()})();\n${await readFile(host, "utf8")}`);
for (const dpr of [1, 2]) {
	await writeFile(report, "{}");
	const callback = await port();
	let control;
	do {
		control = await port();
	} while (callback === control);
	const child = spawn(join(exe, "Coopanion.exe"), [`--force-device-scale-factor=${dpr}`], {
		cwd: exe,
		windowsHide: true,
		stdio: "ignore",
		env: {
			...process.env,
			ISLAND_BRIDGE_TOKEN: randomBytes(32).toString("hex"),
			ISLAND_BRIDGE_PORT: callback,
			COOPANION_ISLAND_PORT: control,
			CORTICO_COMPANION_DATA: join(work, `private-${dpr}`),
			COOPANION_PACK_ROOTS: privatePacks,
			INK_REPORT: report,
			INK_DPR: String(dpr),
			INK_OUTPUT: process.cwd(),
		},
	});
	const watchdog = setTimeout(() => child.kill(), 150000);
	try {
		const [status] = await once(child, "exit");
		const data = JSON.parse(await readFile(report, "utf8"));
		console.log("Actual native alpha witness", JSON.stringify(data));
		assert.equal(data.samples?.length, 6);
		assert.equal(data.error, undefined);
		assert.equal(status, 0);
	} finally {
		clearTimeout(watchdog);
	}
}
async function observer() {
	const env = process.env;
	if (
		env.GITHUB_ACTIONS !== "true" ||
		env.RUNNER_ENVIRONMENT !== "github-hosted" ||
		!env.INK_REPORT ||
		!env.ISLAND_BRIDGE_TOKEN
	)
		return;
	const { BrowserWindow } = require("electron"),
		fs = require("node:fs"),
		http = require("node:http"),
		assert = require("node:assert/strict"),
		{ join } = require("node:path");
	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const proof = { dpr: Number(env.INK_DPR), samples: [] };
	const save = () => fs.writeFileSync(env.INK_REPORT, JSON.stringify(proof));
	let state;
	const back = http.createServer((req, res) => {
		if (req.headers["x-island-token"] !== env.ISLAND_BRIDGE_TOKEN) return res.writeHead(403).end();
		let body = "";
		req.on("data", (d) => {
			body += d;
		});
		req.on("end", () => {
			if (req.url === "/pet/state") state = JSON.parse(body);
			res.writeHead(204).end();
		});
	});
	back.listen(Number(env.ISLAND_BRIDGE_PORT), "127.0.0.1");
	const wait = async (fn, desc) => {
		for (let until = Date.now() + 23000; Date.now() < until; ) {
			const k = await fn();
			if (k) return k;
			await sleep(55);
		}
		throw Error(desc);
	};
	const post = async (route, data) => {
		const r = await fetch(`http://127.0.0.1:${env.COOPANION_ISLAND_PORT}/island/${route}`, {
			method: "POST",
			headers: { "Content-Type": "application/json", "X-Island-Token": env.ISLAND_BRIDGE_TOKEN },
			body: JSON.stringify(data),
		});
		assert.equal(r.status, 204, route);
	};
	try {
		await wait(() => state?.nativeDock, "bridge readiness");
		const win = await wait(
			() =>
				BrowserWindow.getAllWindows().find((w) =>
					/^http:\/\/127\.0\.0\.1:\d+\/pet(?:[#?/]|$)/.test(w.webContents.getURL()),
				),
			"native pet",
		);
		const wc = win.webContents;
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
				let minx = w,
					maxx = 0,
					miny = h,
					maxy = 0;
				for (let y = 0; y < h; y++)
					for (let x = 0; x < w; x++) {
						const ix = (y * w + x) * 4;
						if (bmp[ix + 3] < 180 || (bmp[ix] < 20 && bmp[ix + 1] < 20 && bmp[ix + 2] < 20)) continue;
						minx = Math.min(minx, x);
						maxx = Math.max(maxx, x + 1);
						miny = Math.min(miny, y);
						maxy = Math.max(maxy, y + 1);
					}
				assert(maxx - minx > 3 && maxy - miny > 3, `real silhouette ${id}`);
				return {
					left: (minx * clip.width) / w - 9,
					right: (maxx * clip.width) / w - 9,
					top: (miny * clip.height) / h - 10,
					bottom: (maxy * clip.height) / h - 10,
					x: target.x,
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
				fs.writeFileSync(join(env.INK_OUTPUT, `pet-ink-${proof.dpr}-${id}-${i}.png`), sample.png);
				delete sample.png;
			}
			proof.samples.push({ id, rect: [rect.width, rect.height], before: a, expanded: b, returned: c });
			save();
			for (const q of [a, b, c]) {
				assert(q.top <= -0.4 && q.top >= -8, `head peeks without clipping: ${id}, ${q.top}`);
				assert(Math.abs(q.bottom - rect.height) < 2.3, `feet meet small island bottom: ${id}, ${q.bottom}`);
				assert(q.left >= -2 && q.right <= rect.width + 2, `full width fits: ${id}`);
			}
			assert(Math.abs(a.top - b.top) < 2 && Math.abs(c.bottom - b.bottom) < 2);
			save();
		}
	} catch (error) {
		proof.error = String(error.message).slice(0, 300);
	} finally {
		proof.done = true;
		save();
		back.close();
	}
}
