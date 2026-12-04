import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
await mkdir("plugin-regression-previews",{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PREVIEW_CHROMIUM_PATH});
try {
 for(const lang of ["zh-CN","en"]) for(const width of [320,580]){
   const page=await browser.newPage({viewport:{width,height:620}});
   page.on("dialog",d=>d.accept());
   page.on("pageerror",e=>console.error(e));
   await page.goto(`http://localhost:1455/review5/?lang=${lang}&style=${width===320?"windows":"notch"}`);
   const panel=page.locator("[data-pomodoro-panel]"), combo=panel.getByRole("combobox");
   await combo.waitFor();
   for(const stage of ["work","break","longBreak"]){
     await combo.selectOption(stage);
     const fits=await combo.evaluate(sel=>{
       const wrapper=sel.parentElement, text=wrapper.querySelector("span"), icon=wrapper.querySelector("svg");
       const r=el=>el.getBoundingClientRect();
       const start=document.querySelector("[data-pomodoro-start]"), clock=document.querySelector("[data-pomodoro-clock]"),dial=document.querySelector("[data-pomodoro-dial]");
       return {fits:r(text).right<=r(icon).left+1 && r(wrapper).right<=r(start).left, centered:Math.abs(r(clock).left+r(clock).width/2-r(dial).left-r(dial).width/2)<2, height:r(dial).height, caption:text.textContent};
     }).catch(async e=>{throw e});
     assert.ok(fits.fits&&fits.centered,JSON.stringify(fits));
   }
   const hydration=page.locator("svg:has(.hydration-hint)");
   await hydration.waitFor();
   const pos=()=>hydration.evaluate(el=>[el.getBoundingClientRect().width,el.querySelector("clipPath path").getAttribute("d"),el.querySelector(".hydration-hint").getAttribute("x"),...Array.from({length:5},(_,i)=>el.querySelector("text").getStartPositionOfChar(i).x)]);
   const before=await pos();
   for(const time of ["08:11","08:10","08:09"]){
     await page.evaluate(t=>window.tick(t),time);
     await hydration.getByText(time,{exact:true}).waitFor();
     assert.deepEqual(await pos(),before);
   }
   const search=page.getByRole("searchbox");
   assert.ok(await search.evaluate(el=>el.getBoundingClientRect().left-el.parentElement.querySelector("svg").getBoundingClientRect().right>=6));
   const keys=page.locator("[data-shortcut-recorder]");await keys.first().waitFor();
   const boxes=()=>keys.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return [r.left,r.right]}));
   const original=await boxes();assert.equal(new Set(original.map(x=>JSON.stringify(x))).size,1);
   await keys.nth(1).click();assert.deepEqual(await boxes(),original);await page.keyboard.press("Escape");
   const toolbar=page.locator("[data-island-toolbar]");
   const tools=toolbar.locator("[data-island-toolbar-tools]");
   const actions=toolbar.locator("[data-island-toolbar-actions]");
   assert.equal(await toolbar.getByRole("button").count(),12);
   assert.deepEqual((await tools.getByRole("button").allTextContents()).slice(0,9),["1","2","3","4","5","6","7","8","Volume"]);
   assert.equal(await actions.getByRole("button").count(),2);
   const beforeToolbar=await toolbar.boundingBox(), beforeTools=await tools.boundingBox(), right=await actions.boundingBox();
   assert.ok(beforeToolbar&&beforeTools&&right);
   assert.ok(Math.abs(beforeToolbar.x-beforeTools.x)<1 && Math.abs(beforeToolbar.x+beforeToolbar.width-right.x-right.width)<1);
   assert.ok(beforeTools.x+beforeTools.width<=right.x);
   await tools.evaluate(el=>{el.scrollLeft=el.scrollWidth});
   assert.deepEqual(await actions.boundingBox(),right);
   await tools.evaluate(el=>{el.scrollLeft=0});
   await page.screenshot({path:`plugin-regression-previews/${lang}-${width}.png`});
   console.log(`${lang} ${width}: full phase labels; center unchanged; digits, cutout and hint stable; separate search icon; shortcut slots align`);
   await page.close();
 }
}finally{await browser.close()}
