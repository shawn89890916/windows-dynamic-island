import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
const { chromium } = createRequire(path.join(process.env.ISLAND_QA_PLAYWRIGHT, "package.json"))("playwright-core");
const exe = process.env.ISLAND_QA_EXE;
const profile = path.join(process.env.APPDATA, "com.heyyczer.dynamicisland");
const proof = path.resolve("island-update-proof");
const port = 9229;
const env = { ...process.env,
  WEBVIEW2_USER_DATA_FOLDER: path.join(process.env.RUNNER_TEMP, "island-018-webview"),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
};
await mkdir(profile, {recursive:true});
await mkdir(proof, {recursive:true});
const killed = spawnSync("pwsh",["-NoProfile","-NonInteractive","-Command",
 '$ErrorActionPreference="Stop"; foreach ($copy in @(Get-Process | Where-Object { $_.Path -eq $env:ISLAND_QA_EXE })) { Stop-Process -InputObject $copy -Force; if (!$copy.WaitForExit(5000)) { throw "Old process did not exit" } }'
], { encoding: "utf8" });
assert.equal(killed.status,0,killed.stderr);
await writeFile(path.join(profile,"settings.json"),JSON.stringify({
 "app.language":"zh-CN","app.automaticUpdates":false,"island.hideInFullscreen":false,
 "island.size.windows.expanded.widthPercent":70,"island.size.dynamic.expanded.widthPercent":70,
}));
const app=spawn(exe,[],{env,cwd:path.dirname(exe),stdio:"ignore"});
let browser, settings;
const wait=async (f, label)=>{
 const deadline=Date.now()+75000;
 while(Date.now()<deadline){
   try{const value=await f();if(value)return value;}catch{}
   await sleep(300);
 }
 throw Error(label);
};
try{
 await wait(async()=> (await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(1000)})).ok,"WebView2 CDP unavailable");
 browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
 const byLabel=(label)=>wait(async()=>{
   for(const context of browser.contexts()) for(const page of context.pages()){
     if(await page.evaluate(()=>window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(()=>null)===label)return page;
   }
 },`No ${label} window`);
 const island=await byLabel("island");
 await island.locator("[data-island-surface]").waitFor({state:"visible"});
 await island.evaluate(()=>window.__TAURI_INTERNALS__.invoke("open_settings",{}));
 settings=await byLabel("settings");
 const invoke=(page,cmd,payload={})=>page.evaluate(({cmd,payload})=>window.__TAURI_INTERNALS__.invoke(cmd,payload),{cmd,payload});
 const id="com.island.pomodoro";
 const readState=()=>invoke(settings,"get_settings");
 const previous=(await readState())["plugins.installed"] ?? [];
 const loaded=await invoke(settings,"plugin_import",{content:await readFile(process.env.POMO_OLD,"utf8")});
 assert.equal(loaded.manifest.version,"1.1.6");
 const customSettings={workDuration:41,soundEnabled:false,notificationEnabled:false};
 await invoke(settings,"plugin_save_settings",{expected:previous,plugins:[...previous.filter(x=>x.manifest.id!==id),{
   manifest:loaded.manifest,packageSha256:loaded.sha256,source:"marketplace",enabled:true,installedAt:Date.now(),customSettings,
 }]});
 const pins=(await readState())["island.pinnedAlways"] ?? [];
 await invoke(settings,"set_setting",{key:"island.pinnedAlways",value:[...new Set([...pins,id])]});
 await settings.getByRole("link",{name:"社区插件",exact:true}).click();
 await settings.getByRole("searchbox").fill("番茄钟");
 const row=settings.getByRole("listitem").filter({hasText:"番茄钟"});
 await row.getByText(/v1\.1\.6/).waitFor({state:"visible"});
 await settings.getByRole("button",{name:"检查更新",exact:true}).click();
 const update=row.getByRole("button",{name:"更新",exact:true});
 await update.waitFor({state:"visible",timeout:55000});
 await settings.screenshot({path:path.join(proof,"pomodoro-1.1.7-available.png")});
 await update.click();
 await row.getByText(/v1\.1\.7/).waitFor({state:"visible",timeout:75000});
 const installed=(await readState())["plugins.installed"].find(p=>p.manifest.id===id);
 assert.equal(installed.packageSha256,process.env.POMO_NEW_SHA256);
 const expectedSettings={...Object.fromEntries(installed.manifest.settings.map(field=>[field.key,field.default])),...customSettings};
 assert.deepEqual(installed.customSettings,expectedSettings);
 console.log('Verified actual 1.1.6 → 1.1.7 market download, digest and retained settings.');
 await settings.screenshot({path:path.join(proof,"pomodoro-1.1.7-updated.png")});
 await settings.getByRole("button",{name:"关闭",exact:true}).click();
 const tab=island.locator('[data-island-surface] button[title^="番茄钟"]');
 if(!(await tab.isVisible())) await island.locator("[data-island-surface]").click();
 await tab.click({timeout:12000});
 const panel=island.locator("[data-pomodoro-panel]");
 await panel.getByText("41:00",{exact:true}).waitFor({state:"visible",timeout:12000});
 await panel.getByRole("combobox").selectOption("longBreak");
 const label=panel.locator("div:has(>select)>span[aria-hidden=true]");
 assert.equal(await label.textContent(),"长休息");
 const layout=await label.evaluate(el=>{
   const range=document.createRange();
   range.selectNodeContents(el);
   const ink=range.getBoundingClientRect();
   const picker=el.parentElement.getBoundingClientRect();
   const arrow=el.parentElement.querySelector("svg").getBoundingClientRect();
   const panel=el.closest("[data-pomodoro-panel]").getBoundingClientRect();
   return {fits:ink.left>=picker.left-1 && ink.right<=arrow.left+1,width:panel.width};
 });
 assert.ok(layout.fits,JSON.stringify(layout));
 await island.screenshot({path:path.join(proof,"pomodoro-1.1.7-full-chinese-label.png")});
 console.log("PASS: v0.8.19 Settings detected and installed official Pomodoro 1.1.7, retained 41-minute setup, and rendered the full Chinese cycle label.",JSON.stringify(layout));
}catch(e){
 await settings?.screenshot({path:path.join(proof,"update-detection-failure.png")}).catch(()=>{});
 throw e;
}finally{
 await browser?.close();
 app.kill();
}
