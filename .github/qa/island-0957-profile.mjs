import {spawn} from "node:child_process";
import {once} from "node:events";
import assert from "node:assert/strict";
const [mode] = process.argv.slice(2);
assert(["seed","upgrade","fresh"].includes(mode));
const exe=process.env.ISLAND_QA_EXE;
assert(exe && /^[A-Za-z]:[\\/]/.test(exe));
const port=47861, root=`http://127.0.0.1:${port}`;
try {await fetch(root+"/json/list",{signal:AbortSignal.timeout(500)});throw Error("QA port occupied");}
catch(e){if(e.message==="QA port occupied")throw e;}
const child=spawn(exe,[],{windowsHide:true,stdio:"ignore",env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port}`}});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function attach() {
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
        if(await evalCode('!!document.querySelector("[data-island-surface]") && !!window.__TAURI_INTERNALS__')) return {ws,evalCode};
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
}finally{
  channel?.ws.close();
  if(child.exitCode===null) child.kill();
}
