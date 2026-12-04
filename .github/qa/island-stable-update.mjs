import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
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
 "app.language":"en","app.automaticUpdates":false,"island.hideInFullscreen":false,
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
 await settings.getByRole("link",{name:"About",exact:true}).click();
 await settings.getByText(/v?0\.8\.18/).waitFor({state:"visible"});
 await settings.getByRole("button",{name:"Check",exact:true}).click();
 const ready=settings.getByRole("button",{name:"Restart and update · v0.8.19",exact:true});
 await ready.waitFor({state:"visible",timeout:90000});
 assert.equal(await ready.isEnabled(),true);
 await settings.screenshot({path:path.join(proof,"installed-v0818-detects-v0819.png")});
 console.log("PASS: Released v0.8.18 Settings → About → Check downloaded and verified v0.8.19 and offered Restart and update.");
}catch(e){
 await settings?.screenshot({path:path.join(proof,"update-detection-failure.png")}).catch(()=>{});
 throw e;
}finally{
 await browser?.close();
 app.kill();
}
