import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "../../../node_modules/playwright/index.mjs";

const browser = await chromium.launch();
await mkdir("hydration-due-previews", { recursive: true });
try {
	for (const [lang, title, confirm, snooze] of [["en", "Have some water", "I drank water", "Snooze"], ["zh-CN", "该喝水了", "已喝水", "稍后提醒"], ["pt-BR", "Beba água", "Bebi água", "Adiar"]]) {
		for (const width of [270, 320, 390, 429, 430, 512, 560, 640]) {
			const height = width < 400 ? 84 : 105;
			const page = await browser.newPage({ viewport: { width: width + 30, height: 160 }, locale: lang });
			const u = new URL("http://localhost:1455/hydration-due-test/");
			u.search = new URLSearchParams({ lang, width, height });
			await page.goto(u.href);
			const panel = page.locator(".hydration-panel[data-due]");
			const heading = panel.locator(".hydration-due");
			await heading.waitFor();
			await page.evaluate(() => document.fonts.ready);
			assert.equal(await heading.textContent(), title);
			const bounds = await panel.evaluate((el) => {
				const label = el.querySelector(".hydration-due");
				const actions = [...el.querySelectorAll(".hydration-actions > button")];
				const range = document.createRange();
				range.selectNodeContents(label);
				const shape = (e) => { const { x, y, right, bottom, width, height } = e.getBoundingClientRect(); return { x, y, right, bottom, width, height }; };
				return {
					panel: shape(el),
					title: shape(label),
					lines: [...range.getClientRects()].map(({ x, y, right, bottom }) => ({ x, y, right, bottom })),
					buttons: actions.map(shape),
					snooze: { background: getComputedStyle(actions[1]).backgroundColor, border: getComputedStyle(actions[1]).borderTopWidth, fontSize: parseFloat(getComputedStyle(actions[1]).fontSize) },
					primaryFontSize: parseFloat(getComputedStyle(actions[0]).fontSize),
				};
			});
			const tag = `${lang} ${width}px: ${JSON.stringify(bounds)}`;
			const fits = (node, outer) => node.x >= outer.x - 1 && node.y >= outer.y - 1 && node.right <= outer.right + 1 && node.bottom <= outer.bottom + 1;
			const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1;
			assert.ok(bounds.lines.length > 0 && bounds.lines.length <= 2, "due message more than 2 lines: " + tag);
			assert.ok(bounds.lines.every((line) => fits(line, bounds.panel)), "due text is clipped: " + tag);
			assert.ok(bounds.buttons.every((button) => fits(button, bounds.panel)), "actions clipped: " + tag);
			assert.ok(bounds.lines.every((line) => bounds.buttons.every((button) => !overlaps(line, button))), "due text overlaps an action: " + tag);
			assert.ok(Math.abs(bounds.title.x + bounds.title.width / 2 - bounds.panel.x - bounds.panel.width / 2) <= 2, "title not horizontally centered: " + tag);
			if ([320, 512, 560].includes(width) && lang !== "pt-BR") await panel.screenshot({ path: `hydration-due-previews/${lang}-${width}.png` });
			const buttons = panel.getByRole("button");
			assert.equal(await buttons.nth(0).textContent(), confirm);
			assert.equal(await buttons.nth(1).textContent(), snooze);
			assert.ok(bounds.buttons[1].y >= bounds.buttons[0].bottom, "Snooze must be below confirm: " + tag);
			assert.ok(Math.abs(bounds.buttons[0].x + bounds.buttons[0].width / 2 - bounds.buttons[1].x - bounds.buttons[1].width / 2) <= 2, "actions do not share a center: " + tag);
			assert.equal(bounds.snooze.background, "rgba(0, 0, 0, 0)");
			assert.equal(bounds.snooze.border, "0px");
			assert.ok(bounds.snooze.fontSize < bounds.primaryFontSize && bounds.buttons[1].height >= 24);
			await buttons.nth(1).click();
			await buttons.nth(0).focus();
			await page.keyboard.press("Enter");
			assert.deepEqual(await page.evaluate(() => window.events), ["snooze", "confirm"]);
			console.log("PASS", tag);
			await page.close();
		}
	}
} finally {
	await browser.close();
}
