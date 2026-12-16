import {readFile} from "node:fs/promises";
import path from "node:path";
import {spawn,execFileSync} from "node:child_process";
import {once} from "node:events";
import assert from "node:assert/strict";
const [mode] = process.argv.slice(2);
assert(["seed","upgrade","fresh","old-sidecar","wolf-sidecar"].includes(mode));
const exe=process.env.ISLAND_QA_EXE;
assert(exe && /^[A-Za-z]:[\\/]/.test(exe));
const port=47861, root=`http://127.0.0.1:${port}`;
try {await fetch(root+"/json/list",{signal:AbortSignal.timeout(500)});throw Error("QA port occupied");}
catch(e){if(e.message==="QA port occupied")throw e;}
const child=spawn(exe,[],{windowsHide:true,stdio:"ignore",env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port}`}});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function attach(inSettings=false) {
  for(let end=Date.now()+45000;Date.now()<end;){
    try{
      for(const p of await (await fetch(root+"/json/list",{signal:AbortSignal.timeout(1500)})).json()){
        if(p.type!=="page")continue;
        const ws=new WebSocket(p.webSocketDebuggerUrl);
        await Promise.race([once(ws,"open"),sleep(1000).then(()=>{if(ws.readyState!==1)throw Error("CDP connect")})]);
        let seq=0;
        async function evalCode(expression){
          const id=++seq;
          const result=await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>{ws.removeEventListener("message",listener);reject(Error("CDP timeout"));},4000);
            function listener(e){const r=JSON.parse(e.data);if(r.id!==id)return;clearTimeout(timer);ws.removeEventListener("message",listener);resolve(r);}
            ws.addEventListener("message",listener);
            ws.send(JSON.stringify({id,method:"Runtime.evaluate",params:{expression,awaitPromise:true,returnByValue:true}}));
          });
          if(result.error||result.result.exceptionDetails) throw Error("CDP evaluate");
          return result.result.result.value;
        }
        if(await evalCode((inSettings?"!":"!!")+'document.querySelector("[data-island-surface]") && !!window.__TAURI_INTERNALS__')) return {ws,evalCode};
        ws.close();
      }
    }catch{}
    await sleep(500);
  }
  throw Error("Installed signed host did not render the island");
}
let channel;
try{
  channel=await attach();
  const invoke=(cmd,args={})=>channel.evalCode(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)},${JSON.stringify(args)})`);
  if(mode.endsWith("-sidecar")){
    const plugin = JSON.parse(await readFile(process.env.ISLAND_QA_PLUGIN, "utf8"));
    await invoke("open_settings");
    const settings = await attach(true);
    try {
      const send=(cmd,args)=>settings.evalCode(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)},${JSON.stringify(args)})`);
      const info = await send("plugin_import",{content:JSON.stringify(plugin)});
      await send("set_setting",{key:"plugins.installed",value:[{manifest:info.manifest,packageSha256:info.sha256,enabled:true,customSettings:{allowSidecar:true},installedAt:Date.now(),source:"local"}]});
    } finally { settings.ws.close(); }
    try {
      const portrait=()=>channel.evalCode(`document.querySelector("[data-coopanion] button img")?.src || null`);
      async function wait(check,label) {
        const end=Date.now()+90000;
        while(Date.now()<end){const a=await check();if(a)return a;await sleep(750)}
        throw Error("Timeout: "+label);
      }
      const portable=path.join(process.env.LOCALAPPDATA,"com.heyyczer.dynamicisland","coopanion","portable","Coopanion.exe");
      const crop=await wait(portrait,"dock default portrait");
      assert(crop.startsWith("data:image/png;base64,"));
      if(mode==="wolf-sidecar"){
        const api=await wait(async ()=>{
          const full=portable.replace(/'/g,"''");
          const ids=execFileSync('powershell.exe',['-NoProfile','-Command',"Get-Process Coopanion -ErrorAction SilentlyContinue | Where-Object Path -eq '"+full+"' | Select-Object -ExpandProperty Id; exit 0"],{windowsHide:true,encoding:'utf8'}).split(/\s+/);
          const rows=execFileSync('netstat.exe',['-ano','-p','tcp'],{windowsHide:true,encoding:'utf8'});
          for(const line of rows.split(/\r?\n/)){
            const c=line.trim().split(/\s+/);
            if(!c[1]?.startsWith('127.0.0.1:')||c[2]!=='0.0.0.0:0'||!ids.includes(c[4]))continue;
            const uri="http://"+c[1];
            try{const r=await fetch(uri+"/api/figures",{signal:AbortSignal.timeout(750)});if(r.ok&&(await r.json()).some(p=>p.id==="ruian-wolf"&&p.thumb==="pet_idle.png"))return uri;}catch{}
          }
        },"bundled wolf API");
        const select=async (figure,scheme)=>{
          const r=await fetch(api+"/api/skin",{method:"POST",headers:{"Origin":api,"Content-Type":"application/json"},body:JSON.stringify({skin:{figure,scheme}})});
          assert(r.ok);
        };
        await select("ruian-wolf","default");
        const wolf=await wait(async()=>{const p=await portrait();return p&&p!==crop&&p},"wolf portrait");
        for(const action of ["release","dock"]){
          await channel.evalCode(`window.dispatchEvent(new CustomEvent("coopanion:action",{detail:${JSON.stringify(action)}}))`);
          await wait(async()=>action==="release"?!await portrait():!!await portrait(),action);
        }
        await select("coo","mint");
        await wait(async()=>{const p=await portrait();return p&&p!==wolf},"return to Coo");
      }
      console.log("PASS: real signed host with "+mode);
    } finally {
      await invoke("coopanion_control",{action:"stop",data:{}});
      await invoke("set_setting",{key:"plugins.installed",value:[]});
    }
  }else{
  if(mode==="seed"){
    await invoke("set_setting",{key:"candidate.qa.historical-sentinel",value:"should-survive"});
    await invoke("set_setting",{key:"appearance.scale",value:92});
    await sleep(200);
  }
  const config=await invoke("get_settings");
  assert.equal(config["candidate.qa.historical-sentinel"],mode==="fresh"?undefined:"should-survive");
  if(mode!=="fresh")assert.equal(config["appearance.scale"],92);
  assert(!(config["plugins.installed"]??[]).some(p=>p.manifest?.id==="com.island.coopanion"));
  if(mode!=="seed"){
    assert.equal(await channel.evalCode('window.__TAURI_INTERNALS__.invoke("coopanion_control",{action:"start",data:{}}).then(()=>true,()=>false)'),false);
    assert.equal(await channel.evalCode('!!document.querySelector("[data-coopanion]")'),false);
  }
  console.log(`PASS: installed real Windows Island ${mode}, existing preferences/default opt-in verified`);
  }
}finally{
  channel?.ws.close();
  if(child.exitCode===null) child.kill();
}
