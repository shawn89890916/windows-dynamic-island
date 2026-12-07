import { mkdir, readFile, writeFile } from "node:fs/promises";
import { widgetEntries } from "../../../plugins/widget-entries";
import catalog from "../../../plugins/catalog.json";

const baseUrl = process.env.MARKET_QA_URL ?? "http://127.0.0.1:1440";
const fixture = new URL("/.github/qa/marketplace-preview/index.html", baseUrl);
const assets = ".github/qa/marketplace-preview/assets";
await mkdir(assets, { recursive: true });
const endpoint = await fetch("http://127.0.0.1:9225/json").then((r) => r.json());
const socket = new WebSocket(endpoint.find((page) => page.type === "page").webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
const waiting = new Map();
let count = 0;
socket.addEventListener("message", (message) => {
	const reply = JSON.parse(message.data);
	const task = waiting.get(reply.id);
	if (!task) return;
	waiting.delete(reply.id);
	if (reply.error) task.reject(new Error(reply.error.message));
	else task.resolve(reply.result);
});
const call = (method, params = {}) => new Promise((resolve, reject) => {
	const id = ++count;
	waiting.set(id, { resolve, reject });
	socket.send(JSON.stringify({ id, method, params }));
});
async function evaluate(expression) {
	const reply = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
	if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
	return reply.result.value;
}

async function open(params, selector, width = 860, height = 537) {
	await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
	const url = new URL(fixture);
	url.search = new URLSearchParams(params);
	await call("Page.navigate", { url: url.href });
	for (let i = 0; i < 100; i++) {
		await Bun.sleep(75);
		try {
			if (await evaluate("location.href === " + JSON.stringify(url.href) + " && Boolean(document.querySelector(" + JSON.stringify(selector) + "))")) {
				await Bun.sleep(350);
				return;
			}
		} catch {}
	}
	throw new Error("No rendered preview for " + url.search);
}

async function image(file, quality = 87, scale = 1) {
	const screenshot = await call("Page.captureScreenshot", { format: "webp", quality, ...(scale === 1 ? {} : { clip: { x: 0, y: 0, width: 860, height: 537, scale } }) });
	await writeFile(file, Buffer.from(screenshot.data, "base64"));
}
try {
	if (process.argv.includes("--capture-plugins")) {
		const index = {};
		const errors = {};
		for (const plugin of catalog.plugins) {
			if (!widgetEntries[plugin.id]) {
				errors[plugin.id] = "The catalog links to a third-party package, with no local widget source.";
				continue;
			}
			const shots = [];
			for (const state of plugin.id === "com.island.timer" ? ["default", "running", "completion"] : ["default"]) {
				const name = plugin.id + "-" + state;
				try {
					await open({ plugin: plugin.id, state }, "[data-plugin-frame] > *");
					await image(assets + "/" + name + ".webp");
					await image(assets + "/" + name + "-thumb.webp", 73, 0.52);
					shots.push({ image: name + ".webp", thumbnail: name + "-thumb.webp", ...(state !== "default" ? { caption: state === "running" ? "Countdown in progress" : "Countdown complete" } : {}) });
				} catch (error) {
					errors[name] = String(error);
				}
			}
			if (shots.length) index[plugin.id] = shots;
		}
		await writeFile(".github/qa/marketplace-preview/preview-index.json", JSON.stringify(index, null, 2) + "\n");
		console.log(JSON.stringify({ rendered: Object.keys(index).length, errors }, null, 2));
	} else {
		const output = process.env.MARKET_QA_EVIDENCE ?? "node_modules/.cache/marketplace-evidence";
		await mkdir(output, { recursive: true });
		const catalogRoute = "/marketplace";
		await open({ route: catalogRoute }, ".market-card", 1120, 840);
		await evaluate("(() => { const id = 'com.example.marketplace-upload-qa'; const list = JSON.parse(localStorage.getItem('island_installed_plugins') || '[]').filter(p => p.manifest.id !== id); localStorage.setItem('island_installed_plugins', JSON.stringify(list)); localStorage.removeItem('island_plugin_package_' + id); })()");
		await call("Page.reload");
		for (let i = 0; i < 100 && !await evaluate("Boolean(document.querySelector('.market-card'))"); i++) await Bun.sleep(75);
		let lightSearchInput;
		for (const theme of ["dark", "light"]) {
			const query = theme === "light" ? "?theme=light" : "";
			await open({ route: catalogRoute + query }, ".market-card", 1120, 840);
			if (theme === "light") lightSearchInput = await evaluate("(() => { const i = document.querySelector('input[type=search]'); const s = getComputedStyle(i); return { color: s.color, placeholder: getComputedStyle(i, '::placeholder').color, scheme: s.colorScheme }; })()");
			await image(output + "/marketplace-" + theme + ".webp");
			await open({ route: catalogRoute + "/com.island.timer" + query }, ".market-detail-tabs", 1120, 840);
			await image(output + "/timer-detail-" + theme + ".webp");
			if (theme === "light") continue;
			await evaluate("document.querySelector('.market-gallery figure button').click()");
			await Bun.sleep(400);
			if (!await evaluate("Boolean(document.querySelector('.market-dialog[open] img')?.naturalWidth)")) throw new Error("Full-size screenshot did not load");
			await image(output + "/image-viewer.webp");
			const before = await evaluate("document.querySelector('.market-gallery-controls span').textContent");
			await call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
			await Bun.sleep(100);
			if (before === await evaluate("document.querySelector('.market-gallery-controls span').textContent")) throw new Error("Arrow navigation did not switch screenshot");
			await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
			await Bun.sleep(150);
			if (await evaluate("Boolean(document.querySelector('.market-dialog[open]'))")) throw new Error("Escape did not close image viewer");
		}
		await open({ route: catalogRoute + "?q=timer" }, ".market-card", 1120, 840);
		const cards = await evaluate("Array.from(document.querySelectorAll('.market-card h2'), (node) => node.textContent)");
		if (!cards.some((label) => /timer/i.test(label)) || cards.length >= catalog.plugins.length) throw new Error("Search did not filter real catalog entries");
		await evaluate("document.querySelector('.market-card-body').click()");
		await Bun.sleep(350);
		await evaluate("document.querySelector('.market-back').click()");
		await Bun.sleep(350);
		if (await evaluate("document.querySelector('input[type=search]').value") !== "timer") throw new Error("Returning did not preserve search");
		await open({ route: catalogRoute }, ".market-card", 620, 800);
		const columns = await evaluate("getComputedStyle(document.querySelector('.market-grid')).gridTemplateColumns.trim().split(/\\s+/).length");
		if (columns !== 1) throw new Error("Warehouse grid did not reduce to a single column");
		await open({ route: catalogRoute + "?layout=classic" }, "h4", 1120, 840);
		if (await evaluate("Boolean(document.querySelector('.market-modern'))")) throw new Error("Classic uses the Modern storefront");
		await open({ route: catalogRoute + "?layout=classic" }, "h4", 1120, 840);
		const importTab = await evaluate("(() => { const b = [...document.querySelectorAll('button')].find(x => /^(import\\s*&\\s*develop|导入与开发)$/i.test(x.textContent.trim())); b?.click(); return Boolean(b); })()");
		if (!importTab) throw new Error("Classic import tab was not found");
		await Bun.sleep(100);
		const packageId = "com.example.marketplace-upload-qa";
		const packageJson = JSON.stringify({ formatVersion: 1, manifest: { id: packageId, name: "Marketplace Upload QA", version: "1.0.0", sdkVersion: 1, category: "tools", author: { name: "Local QA" }, description: "Temporary local upload test package", icon: "Puzzle" }, code: "/* Local QA only; never executed */", css: "" });
		const setPackageFile = async (contents) => evaluate(`(() => { const input = document.querySelector('input[type=file]'); if (!input) return false; const file = new File([${JSON.stringify(contents)}], 'upload-qa.island-plugin.json', { type: 'application/json' }); Object.defineProperty(input, 'files', { configurable: true, value: [file] }); input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
		await evaluate("(() => { const input = document.querySelector('input[type=file]'); const file = new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'oversized.island-plugin.json', { type: 'application/json' }); Object.defineProperty(input, 'files', { configurable: true, value: [file] }); input.dispatchEvent(new Event('change', { bubbles: true })); })()");
		for (let i = 0; i < 30 && await evaluate("Boolean(document.querySelector('input[type=file]').closest('label')?.textContent?.match(/importing/i))"); i++) await Bun.sleep(50);
		const uploadSizeGuard = await evaluate("!document.querySelector('input[type=file]').closest('label')?.textContent?.match(/importing/i)");
		if (!uploadSizeGuard || await evaluate("Boolean(document.querySelector('[role=alertdialog]'))")) throw new Error("Oversized package left the upload busy or blocked");
		if (!await setPackageFile("{")) throw new Error("Classic import file input was not rendered");
		await Bun.sleep(200);
		const recoveredAfterInvalid = await evaluate("!document.querySelector('input[type=file]').closest('label')?.textContent?.match(/importing|正在导入/i)");
		if (!recoveredAfterInvalid) throw new Error("Invalid upload left the import control busy");
		if (await evaluate("document.querySelector('[role=alertdialog]') !== null")) throw new Error("Malformed package should fail before confirmation");
		await Bun.sleep(150);
		if (!await setPackageFile(packageJson)) throw new Error("Could not select a second package after parse failure");
		for (let i = 0; i < 30 && !await evaluate("Boolean(document.querySelector('[role=alertdialog]'))"); i++) await Bun.sleep(75);
		if (!await evaluate("Boolean(document.querySelector('[role=alertdialog]'))")) throw new Error("Upload confirmation did not render");
		await evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find(b => /cancel|取消/i.test(b.textContent))?.click()");
		await Bun.sleep(100);
		if (await evaluate("Boolean(document.querySelector('[role=alertdialog]'))")) throw new Error("Cancel did not close the upload confirmation");
		if (!await setPackageFile(packageJson)) throw new Error("Could not select the same package again after cancel");
		for (let i = 0; i < 30 && !await evaluate("Boolean(document.querySelector('[role=alertdialog]'))"); i++) await Bun.sleep(75);
		await evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find(b => /import|安装|确认|confirm/i.test(b.textContent) && !/cancel|取消/i.test(b.textContent))?.click()");
		for (let i = 0; i < 40 && !await evaluate(`Boolean(JSON.parse(localStorage.getItem('island_installed_plugins') || '[]').some(p => p.manifest.id === ${JSON.stringify(packageId)}))`); i++) await Bun.sleep(75);
		const importInstalled = await evaluate(`JSON.parse(localStorage.getItem('island_installed_plugins') || '[]').some(p => p.manifest.id === ${JSON.stringify(packageId)})`);
		if (!importInstalled) throw new Error("Confirmed plugin package did not finish importing");
		await evaluate(`(() => { const id = ${JSON.stringify(packageId)}; localStorage.setItem('island_installed_plugins', JSON.stringify(JSON.parse(localStorage.getItem('island_installed_plugins') || '[]').filter(p => p.manifest.id !== id))); localStorage.removeItem('island_plugin_package_' + id); })()`);
		const results = { catalogCount: catalog.plugins.length, search: cards, restoredQuery: true, narrowColumns: columns, classic: true, themeScreenshots: 4, galleryKeyboard: true, lightSearchInput, uploadSizeGuard, uploadMalformedRecovers: true, uploadCancelRecovers: true, uploadRepeatAndConfirm: importInstalled };
		await writeFile(output + "/results.json", JSON.stringify(results, null, 2));
		console.log(JSON.stringify(results, null, 2));
	}
} finally {
	socket.close();
}
