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
assert.equal(process.env.VERSION, "0.9.60");
await writeFile(path.join(config, "update-last-launched"),"0.9.59");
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
	await updateNotice.getByRole("heading", { name: "Updated · v0.9.60" }).waitFor();
	assert.match(await updateNotice.innerText(), /Island and Notch size/);
 await settingsValue(island,"app.language","zh-CN");
	await updateNotice.getByRole("heading",{name:"更新完成 · v0.9.60"}).waitFor();
	assert.match(await updateNotice.innerText(),/灵动岛和刘海屏的尺寸/);
 await settingsValue(island,"app.language","en");
	await updateNotice.getByRole("button", { name: "Close update summary" }).evaluate((button) => button.click());
	await updateNotice.waitFor({ state: "hidden" });
	log.push("PASS installed 0.9.60 shows the embedded bilingual release note offline");

	await invoke(island,"open_settings",{});
	const settings=await byLabel("settings");
	await settings.getByText("Appearance",{exact:true}).first().waitFor();
	const sizes=settings.locator("section[aria-labelledby^=island-size-] input");
	assert.equal(await sizes.count(),0);
	await settings.getByText("Appearance",{exact:true}).first().click();
	await settings.getByRole("button",{name:"Advanced settings"}).click();
	await sizes.first().waitFor();
	assert.equal(await sizes.count(),11);
	assert.equal(await sizes.nth(2).inputValue(),"112");
	assert.equal(await sizes.nth(5).inputValue(),"115");
	await sizes.nth(2).fill("119");await sizes.nth(2).press("Enter");
	const data=await until(async()=>{const s=await invoke(island,"get_settings",{});return s["island.size.windows.expanded.uniformPercent"]===119?s:null},"Scale did not persist");
	assert.equal(data["island.topMargin"],21);
	await settings.getByRole("button",{name:"Restore default island sizes"}).click();
	await until(async()=> (await sizes.evaluateAll(els=>els.map(e=>e.value))).every(v=>v==="100"),"Default sizes did not restore");
	log.push("PASS Windows upgrade, settings migration, edit and reset");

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
