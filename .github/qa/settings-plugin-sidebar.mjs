import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const { chromium } = createRequire(path.join(process.env.RUNNER_TEMP, "pw", "package.json"))("playwright");
const browser = await chromium.launch();
const base = "http://127.0.0.1:1455/#settings";
const fixture = (name, enabled, settings, titleKey, id) => ({
	enabled,
	customSettings: { workDuration: 32 },
	installedAt: 1,
	source: "marketplace",
	packageSha256: id === "com.island.pomodoro" ? "84dfef0ecb98b98b0b326087047ae10e1278c8f3753f49a86273a96597fe78ea" : undefined,
	manifest: {
		id,
		name,
		titleKey,
		version: "1.1.7",
		description: name,
		author: { name: "Island" },
		category: "productivity",
		icon: "Timer",
		settings,
	},
});
const value = { key: "workDuration", label: "专注时长", labelKey: "marketplace.pluginSettings.pomodoro.workDuration", type: "number", default: 25 };
const plugins = [
	fixture("番茄钟", true, [value], "marketplace.plugins.pomodoro.name", "com.island.pomodoro"),
	fixture("Disabled timer", false, [value], undefined, "org.fixture.disabled"),
	fixture("Settings-free plugin", true, [], undefined, "org.fixture.no-settings"),
];
const output = "settings-sidebar-previews";
await mkdir(output, { recursive: true });
const host = async (language, target, width = 900, config = {}) => {
	const context = await browser.newContext({ viewport: { width, height: 560 }, locale: language, reducedMotion: "reduce" });
	await context.addInitScript(({ language, target, plugins, config }) => {
		localStorage.setItem("island-settings", JSON.stringify({ "app.language": language, ...config }));
		localStorage.setItem("island_installed_plugins", JSON.stringify(plugins));
		if (target) localStorage.setItem("settings_navigate", target);
	}, { language, target, plugins, config });
	const page = await context.newPage();
	await page.goto(base);
	await page.locator("[data-settings]").waitFor();
	return { page, context };
};
const shot = async (page, file) => {
	await page.evaluate(() => document.fonts.ready);
	await page.waitForTimeout(250);
	await page.locator("[data-settings]").screenshot({
		path: path.join(output, file),
		style: "#root > div.fixed { visibility: hidden !important; }",
	});
};
try {
	const { page, context } = await host("zh-CN");
	const nav = page.getByRole("navigation");
	const disclosure = nav.getByRole("button", { name: "插件设置", exact: true });
	await disclosure.waitFor();
	assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
	assert.equal(await nav.getByRole("link", { name: "番茄钟", exact: true }).count(), 0);
	assert.deepEqual(
		(await nav.getByRole("link").allTextContents()).slice(0, 6).map((name) => name.trim()),
		["常规", "外观", "快捷键", "诊断", "核心插件", "社区插件"],
	);
	await shot(page, "01-settings-collapsed.png");
	for (const name of ["快捷键", "诊断", "常规"]) {
		await nav.getByRole("link", { name, exact: true }).click();
		await page.getByRole("heading", { name, exact: true }).first().waitFor();
	}
	await disclosure.focus();
	await page.keyboard.press("Enter");
	const pomodoro = nav.getByRole("link", { name: "番茄钟", exact: true });
	await pomodoro.waitFor();
	assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
	assert.equal(await nav.getByRole("link", { name: /Disabled timer|Settings-free plugin/ }).count(), 0);
	await pomodoro.click();
	await page.getByRole("heading", { name: "番茄钟", exact: true }).waitFor();
	assert.equal(await pomodoro.getAttribute("aria-current"), "page");
	assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
	await shot(page, "02-settings-pomodoro.png");
	await nav.getByRole("link", { name: "社区插件", exact: true }).click();
	await page.getByRole("heading", { name: "社区插件", exact: true }).waitFor();
	await page.getByRole("button", { name: "检查更新", exact: true }).waitFor();
	await nav.getByRole("link", { name: "核心插件", exact: true }).click();
	await page.getByRole("heading", { name: "核心插件", exact: true }).waitFor();
	await context.close();

	const direct = await host("en", "/plugins/com.island.pomodoro", 680);
	const directNav = direct.page.getByRole("navigation");
	const directItem = directNav.getByRole("link", { name: "Pomodoro Timer", exact: true });
	await directItem.waitFor();
	assert.equal(await directItem.getAttribute("aria-current"), "page");
	assert.equal(await directNav.getByRole("button", { name: "Plugin settings", exact: true }).getAttribute("aria-expanded"), "true");
	const metrics = await direct.page.locator("nav").evaluate((el) => ({ width: el.clientWidth, scrollWidth: el.scrollWidth }));
	assert.ok(metrics.scrollWidth <= metrics.width + 1, JSON.stringify(metrics));
	const activeVisible = await directItem.evaluate((el) => {
		const sidebar = el.closest("nav").getBoundingClientRect();
		const active = el.getBoundingClientRect();
		return active.top >= sidebar.top - 1 && active.bottom <= sidebar.bottom + 1;
	});
	assert.ok(activeVisible, "Direct-link highlight must be visible without manual sidebar scrolling");
	await shot(direct.page, "03-settings-narrow-direct.png");
	await direct.context.close();
	console.log("Settings sidebar passed collapse, keyboard disclosure, enabled config only, both management pages, upper app navigation order, direct-link visibility and horizontal overflow.");
} finally {
	await browser.close();
}
