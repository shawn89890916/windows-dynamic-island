import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

await mkdir("plugin-ui-previews", { recursive: true });
const browser = await chromium.launch(
	process.env.PREVIEW_CHROMIUM_PATH ? { executablePath: process.env.PREVIEW_CHROMIUM_PATH } : {},
);
try {
	const context = await browser.newContext({ viewport: { width: 960, height: 310 }, timezoneId: "Asia/Shanghai" });
	const page = await context.newPage();
	page.on("pageerror", (error) => console.error("render error", error));
	page.on("response", (response) => {
		if (response.status() >= 400) console.error(response.status(), response.url());
	});
	const rows = [
		{ width: 438, lang: "zh", widget: "memo", title: "灵动速记｜列表和操作", file: "01-灵动速记-前后对照.png" },
		{ width: 438, lang: "zh", widget: "countdown", title: "下班倒计时｜读数和指标", file: "02-下班倒计时-前后对照.png" },
		{ width: 320, lang: "en", widget: "countdown", title: "下班倒计时｜320 px 英文窄窗", file: "03-下班倒计时-英文窄窗.png" },
	];
	for (const row of rows) {
		const name = `widget=${row.widget}&lang=${row.lang}`;
		const height = row.widget === "memo" ? 222 : 178;
		await page.clock.setFixedTime(new Date("2026-12-03T06:37:24Z"));
		await page.setViewportSize({ width: row.width * 2 + 42, height: height + 105 });
		await page.setContent(`<!doctype html><html lang="zh"><meta charset="utf-8">
<style>
*{box-sizing:border-box}body{margin:0;padding:18px;background:#16181b;color:#f4f5f7;font:14px/1.4 system-ui,sans-serif}
h1{margin:0 0 12px;font-size:19px;font-weight:650}main{display:flex;gap:6px}
h2{margin:0 0 2px;padding-left:8px;font-size:12px;font-weight:550;color:#b7b9bd}
iframe{display:block;border:0}
</style><h1>${row.title}</h1><main>
<section><h2>当前版本</h2><iframe title="before" width="${row.width}" height="${height}" src="http://localhost:1421/plugin-preview-local/fixture.html?${name}"></iframe></section>
<section><h2>候选版本</h2><iframe title="after" width="${row.width}" height="${height}" src="http://localhost:1420/plugin-preview-local/fixture.html?${name}&candidate=true"></iframe></section>
</main></html>`);
		const checks = [];
		for (const side of ["before", "after"]) {
			const frame = page.frameLocator(`iframe[title="${side}"]`);
			const panel = frame.locator(".panel");
			await (row.widget === "memo" ? panel.getByRole("textbox") : panel.getByText("03:22:36")).waitFor();
			assert.ok(
				await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
				`${side} horizontal overflow`,
			);
			if (side === "after" && row.widget === "countdown") {
				const primary = row.lang === "zh" ? "距离下班还有" : "Clock-out in";
				assert.equal(await panel.getByText(primary, { exact: true }).count(), 1);
				assert.equal(await panel.locator("dt").count(), 3);
				assert.ok(await panel.getByText("09:00–18:00", { exact: true }).isVisible());
				const geometry = await panel.locator(":scope > section").evaluate((el) => ({
					height: el.clientHeight,
					scrollHeight: el.scrollHeight,
					lastBottom: el.lastElementChild?.getBoundingClientRect().bottom,
					panelBottom: el.getBoundingClientRect().bottom,
					children: [...el.children].map((child) => [child.tagName, child.getBoundingClientRect().height]),
				}));
				const alignment = await panel.evaluate((el) => {
					const box = (selector) => el.querySelector(selector).getBoundingClientRect();
					const labels = [...el.querySelectorAll("dt")].map((node) => node.getBoundingClientRect().top);
					const values = [...el.querySelectorAll("dd")].map((node) => node.getBoundingClientRect().top);
					return {
						heading: box("header strong").left,
						headingHeight: box("header strong").height,
						timer: box("header + div p").left,
						firstMetric: box("dt").left,
						labels,
						values,
					};
				});
				assert.ok(
					Math.abs(alignment.heading - alignment.timer) <= 1 &&
						Math.abs(alignment.timer - alignment.firstMetric) <= 1,
					"Title, timer and first metric do not share a left edge",
				);
				assert.ok(Math.max(...alignment.labels) - Math.min(...alignment.labels) <= 1);
				assert.ok(Math.max(...alignment.values) - Math.min(...alignment.values) <= 1);
				assert.ok(alignment.headingHeight < 20, "Countdown title wraps at the tested width");
				console.log(row.lang, geometry, alignment);
				checks.push(geometry.scrollHeight <= geometry.height + 1);
				assert.ok(geometry.panelBottom - geometry.lastBottom <= 12, "Too much bottom gap");
			}
		}
		await page.screenshot({ path: `plugin-ui-previews/${row.file}`, animations: "disabled" });
		assert.ok(checks.every(Boolean), `${row.lang} candidate clips countdown or metrics vertically`);
	}

	// Capture generated SDK v1 plugin (320px narrow zh & 448px normal en) via direct navigation so crypto.subtle works.
	await page.setViewportSize({ width: 320, height: 220 });
	await page.goto(
		"http://localhost:1420/plugin-preview-local/fixture.html?package=com.example.island-lap-timer.island-plugin.json&lang=zh",
	);
	await page.getByText("暂无记圈").waitFor();
	const genZhShot = (await page.screenshot({ animations: "disabled" })).toString("base64");

	await page.setViewportSize({ width: 448, height: 220 });
	await page.goto(
		"http://localhost:1420/plugin-preview-local/fixture.html?package=com.example.island-lap-timer.island-plugin.json&lang=en",
	);
	await page.getByText("No laps yet").waitFor();
	await page.getByRole("button", { name: "Start", exact: true }).click();
	await page.clock.setFixedTime(new Date("2026-12-03T06:37:25.400Z"));
	await page.waitForTimeout(150);
	await page.getByRole("textbox").fill("Sprint review & QA");
	await page.getByRole("textbox").press("Enter");
	await page.getByText("#1").waitFor();
	await page.getByRole("button", { name: "Pause", exact: true }).click();
	const genEnShot = (await page.screenshot({ animations: "disabled" })).toString("base64");

	await page.setViewportSize({ width: 320 + 448 + 42, height: 220 + 105 });
	await page.setContent(`<!doctype html><html lang="zh"><meta charset="utf-8">
<style>
*{box-sizing:border-box}body{margin:0;padding:18px;background:#16181b;color:#f4f5f7;font:14px/1.4 system-ui,sans-serif}
h1{margin:0 0 12px;font-size:19px;font-weight:650}main{display:flex;gap:6px}
h2{margin:0 0 2px;padding-left:8px;font-size:12px;font-weight:550;color:#b7b9bd}
img{display:block}
</style><h1>自生成分段计时｜320 px 中文与 448 px 英文</h1><main>
<section><h2>320 px 中文（空状态）</h2><img width="320" height="220" src="data:image/png;base64,${genZhShot}"></section>
<section><h2>448 px 英文（运行与记圈）</h2><img width="448" height="220" src="data:image/png;base64,${genEnShot}"></section>
</main></html>`);
	await page.screenshot({ path: "plugin-ui-previews/04-自生成分段计时-320与448.png", animations: "disabled" });
	await page.clock.setFixedTime(new Date("2026-12-03T06:37:24Z"));

	// Windows' top-tab shell leaves 88 px for content in the 160 px panel at default scale.
	for (const lang of ["zh", "en"]) {
		for (const width of [320, 580]) {
			await page.setViewportSize({ width, height: 180 });
			await page.goto(
				`http://localhost:1420/plugin-preview-local/fixture.html?widget=countdown&lang=${lang}&candidate=true`,
			);
			const panel = page.locator(".panel");
			await panel.getByText("03:22:36").waitFor();
			const fits = await panel.evaluate((el) => {
				el.style.height = "120px";
				const body = el.firstElementChild;
				return [body.scrollHeight, body.clientHeight, body.scrollWidth, body.clientWidth];
			});
			assert.ok(
				fits[0] <= fits[1] + 1 && fits[2] <= fits[3] + 1,
				`${lang} countdown overflows the content area at ${width}px: ${fits.join(", ")}`,
			);
		}
	}
	// Smoke-test memo at 320px: empty state, long unbroken text, and form submit.
	await page.setViewportSize({ width: 320, height: 280 });
	for (const lang of ["zh", "en"]) {
		await page.goto(`http://localhost:1420/plugin-preview-local/fixture.html?widget=memo&lang=${lang}&memo=empty`);
		await page.locator(".panel").getByText(lang === "zh" ? "暂无便签" : "No notes yet").waitFor();
		await page.goto(`http://localhost:1420/plugin-preview-local/fixture.html?widget=memo&lang=${lang}&memo=long`);
		await page.locator(".panel").getByRole("textbox").waitFor();
		assert.ok(await page.locator(".panel").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
	}
	await page.goto("http://localhost:1420/plugin-preview-local/fixture.html?widget=memo&lang=en");
	const panel = page.locator(".panel");
	const draft = panel.getByRole("textbox");
	await draft.fill("Keyboard interaction verified");
	await draft.press("Enter");
	await panel.getByText("Keyboard interaction verified").waitFor();
	assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
	console.log("Preview screenshots saved; countdown and memo form verified.");
	for (const lang of ["zh", "en"]) {
		await page.goto(`http://localhost:1420/plugin-preview-local/fixture.html?widget=starter&lang=${lang}`);
		const add = page.getByRole("button", { name: lang === "zh" ? "加一" : "Add one", exact: true });
		const reset = page.getByRole("button", { name: lang === "zh" ? "清零" : "Reset", exact: true });
		const output = page.locator(".example-island-counter output");
		await add.waitFor();
		assert.equal(
			await add.evaluate((el) => [getComputedStyle(el).boxShadow, getComputedStyle(el).borderTopWidth]).then((v) => v.join(",")),
			"none,0px",
		);
		assert.equal(await output.innerText(), "0");
		await page.keyboard.press("Tab");
		await page.keyboard.press("Enter");
		await page.keyboard.press("Space");
		assert.equal(await output.innerText(), "2");
		await reset.click();
		assert.equal(await output.innerText(), "0");
		assert.ok(await page.locator(".panel").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
	}
	console.log("Starter loaded through the real browser SDK; Chinese and English keyboard interactions verified.");
	for (const lang of ["zh", "en"]) {
		await page.setViewportSize({ width: 320, height: 260 });
		await page.goto(
			`http://localhost:1420/plugin-preview-local/fixture.html?package=com.example.island-lap-timer.island-plugin.json&lang=${lang}`,
		);
		await page.getByText(lang === "zh" ? "暂无记圈" : "No laps yet").waitFor();
		await page.keyboard.press("Tab");
		await page.keyboard.press("Enter");
		const noteInput = page.getByRole("textbox");
		await noteInput.fill("VeryLongUnbrokenLapNoteIdentifierWithoutSpacesFor320pxCheck");
		await noteInput.press("Enter");
		await page.getByText("#1", { exact: true }).waitFor();
		assert.ok(await page.locator(".panel").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
		await noteInput.fill("Second lap");
		await noteInput.press("Enter");
		await page.getByText("#2", { exact: true }).waitFor();
		await page.getByRole("button", { name: lang === "zh" ? "删除第 1 圈" : "Remove lap 1", exact: true }).click();
		await page.getByText("#1", { exact: true }).waitFor({ state: "detached" });
		await noteInput.fill("Third lap");
		await noteInput.press("Enter");
		await page.getByText("#3", { exact: true }).waitFor();
		assert.equal(await page.getByText("#2", { exact: true }).count(), 1);
		assert.ok(await page.locator(".example-lap-timer").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
	}
	console.log("Generated Lap Timer verified in zh/en at 320px and 448px with empty, long-text, and keyboard flows.");
	await page.setViewportSize({ width: 860, height: 760 });
	await page.route("https://raw.githubusercontent.com/shawn89890916/windows-dynamic-island/main/plugins/catalog.json", (route) =>
		route.fulfill({ json: { formatVersion: 1, plugins: [] } }),
	);
	await page.goto("http://localhost:1420/plugin-preview-local/fixture.html?widget=work-settings&lang=zh");
	const workStart = page.getByPlaceholder("09:00", { exact: true });
	try {
		await workStart.fill("10:00", { timeout: 6000 });
	} catch (error) {
		console.error("Work settings DOM", (await page.locator("body").innerText()).slice(0, 1000));
		console.error(
			"Work settings inputs",
			await page.locator("input").evaluateAll((inputs) => inputs.map((el) => [el.type, el.getAttribute("placeholder"), el.value])),
		);
		throw error;
	}
	await page.getByPlaceholder("18:00", { exact: true }).fill("19:30");
	await page.locator(".panel").getByText("10:00–19:30", { exact: true }).waitFor();
	await page.locator(".panel").getByText("04:52:36", { exact: true }).waitFor();
	await page.reload();
	await page.locator(".panel").getByText("10:00–19:30", { exact: true }).waitFor();
	await page.goto("http://localhost:1420/plugin-preview-local/fixture.html?widget=hydration-settings&lang=zh");
	const start = page.getByLabel("开始提醒时间");
	const end = page.getByLabel("结束提醒时间");
	await start.fill("15:00");
	await end.fill("15:05");
	await page.getByText("2026-12-04T07:00:00.000Z", { exact: true }).waitFor();
	await start.fill("16:00");
	await end.fill("17:00");
	await page.getByText("2026-12-03T08:00:00.000Z", { exact: true }).waitFor();
	await page.reload();
	assert.equal(await start.inputValue(), "16:00");
	assert.equal(await end.inputValue(), "17:00");
	console.log("Working-hour edits update the live countdown; hydration boundaries persist and reschedule the pending reminder.");
} finally {
	await browser.close();
}
