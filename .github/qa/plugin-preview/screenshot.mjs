import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";

// Run from the isolated release checkout with this directory copied to plugin-preview-local.
await writeFile(new URL("./index.html", import.meta.url),
	'<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="./fixture.tsx"></script>');
const output = "plugin-ui-previews";
await mkdir(output, { recursive: true });
const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 15184, open: false } });
await server.listen();
const browser = await chromium.launch();
try {
	const page = await browser.newPage({ timezoneId: "Asia/Shanghai", reducedMotion: "reduce" });
	page.setDefaultTimeout(8000);
	const errors = [];
	page.on("pageerror", e => { errors.push(e.message); console.error(e); });
	page.on("response", r => { if (r.status() >= 400) errors.push(r.url()); });
	const shell = page.locator(".island-panel-shell");
	const key = k => page.keyboard.press(k);
	async function tabTo(target) {
		for (let i = 0; i < 10; i++) {
			await key("Tab");
			if (await target.evaluate(el => el.matches(":focus-visible"))) return;
		}
		throw Error("Tab did not reach " + target);
	}
	async function check(name, width) {
		await page.evaluate(() => document.fonts.ready);
		// Host measurement debounces updates by 90ms, lap rows animate for 140ms.
		await page.waitForTimeout(220);
		await shell.screenshot({ path: `${output}/${name}.png` });
		assert.equal((await shell.boundingBox()).width, width);
		const issues = await shell.evaluate(root => {
			const problems = [];
			const panel = root.querySelector(".island-panel").getBoundingClientRect();
			for (const el of root.querySelectorAll(".island-panel, .island-panel *")) {
				if (!(el instanceof HTMLElement) || !el.clientWidth) continue;
				const rect = el.getBoundingClientRect();
				const style = getComputedStyle(el);
				if (rect.left < panel.left - 1 || rect.right > panel.right + 1 || el.scrollWidth > el.clientWidth + 1)
					problems.push("horizontal: " + el.outerHTML.slice(0, 120));
				if (["hidden", "clip"].includes(style.overflowY) && el.scrollHeight > el.clientHeight + 1)
					problems.push("vertical: " + el.outerHTML.slice(0, 120));
				if (style.overflowY === "auto" && !el.clientHeight && el.textContent) problems.push("collapsed list");
			}
			return problems;
		});
		assert.deepEqual(issues, [], name + JSON.stringify(issues));
		assert.deepEqual(errors, []);
	}
	for (const lang of ["zh-CN", "en"]) {
		const zh = lang === "zh-CN";
		for (const widget of ["memo", "countdown", "starter", "lap"]) {
			const modes = { narrow: 320, custom: 448, default: 600, adaptive: ["memo", "countdown"].includes(widget) ? 480 : 560 };
			if (widget === "memo") modes.detail = 640;
			for (const [mode, width] of Object.entries(modes)) {
				const name = `${widget}-${lang}-${mode}-${width}`;
				console.log(name);
				await page.clock.setFixedTime(new Date("2026-06-08T14:37:24+08:00"));
				await page.goto(`http://127.0.0.1:15184/plugin-preview-local/?widget=${widget}&lang=${lang}&mode=${mode}`);
				await shell.waitFor();
				const input = page.getByRole("textbox");
				const note = (zh ? "测试备注" : "Note ") + "ContinuousIdentifierWithoutSpacesForNarrowPanels";
				if (widget === "memo") {
					assert.equal(/\p{Script=Han}/u.test(await input.getAttribute("placeholder")), zh);
					const emptyWidth = mode === "detail" ? 480 : width;
					await check(`memo-${lang}-${mode}-${emptyWidth}-empty`, emptyWidth);
					await tabTo(input);
					await page.keyboard.insertText(note);
					await key("Enter");
					const box = page.getByRole("checkbox", { name: note });
					await tabTo(box);
					await key("Space");
					assert.ok(await box.isChecked());
					if (mode === "detail") {
						await tabTo(page.locator("header button").last());
						await key("Enter");
						await page.getByRole("searchbox").waitFor();
					}
				} else if (widget === "countdown") {
					await page.getByText("03:22:36", { exact: true }).waitFor();
					assert.equal(/\p{Script=Han}/u.test(await page.locator("h2").innerText()), zh);
					assert.equal(await page.locator("dd").count(), 3);
					await key("Tab");
					assert.ok(await page.evaluate(() => document.activeElement === document.body), "Read-only panel trapped Tab");
				} else if (widget === "starter") {
					await tabTo(page.getByRole("button", { name: zh ? "加一" : "Add one" }));
					await key("Enter");
					assert.equal(await page.locator("output").innerText(), "1");
					await key("Shift+Tab");
					await key("Space");
					assert.equal(await page.locator("output").innerText(), "0");
				} else {
					await page.getByText(zh ? "暂无记圈" : "No laps yet").waitFor();
					await check(name + "-empty", width);
					await tabTo(page.locator(".example-lap-timer-primary"));
					await key("Enter");
					await page.getByText(zh ? "暂停" : "Pause").waitFor();
					await page.clock.setFixedTime(new Date("2026-06-08T14:37:36+08:00"));
					await page.getByText("00:12.0", { exact: true }).waitFor();
					await tabTo(input);
					await page.keyboard.insertText(note);
					await key("Enter");
					await page.getByText(note).waitFor();
					await check(name + "-long", width);
					const remove = page.getByRole("button", { name: zh ? "删除第 1 圈" : "Remove lap 1" });
					await tabTo(remove);
					await key("Space");
					await remove.waitFor({ state: "detached" });
					await tabTo(input);
					await page.keyboard.insertText(zh ? "第二圈" : "Second lap");
					await key("Enter");
					await page.getByText("#2", { exact: true }).waitFor();
				}
				await check(name, width);
				if (mode === "custom") assert.equal((await shell.boundingBox()).height, 196);
			}
		}
	}
} finally {
	await browser.close();
	await server.close();
}
