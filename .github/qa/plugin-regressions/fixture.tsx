import "../src/styles.css";
import "../src/modules/hydration/components/hydration-panel.css";
import {Tabs} from "../src/components/island/Tabs";
import {useState} from "react";
import {createRoot} from "react-dom/client";
import {HydrationReadout} from "../src/modules/hydration/components/HydrationReadout";
import {PluginSearch} from "../src/settings/components/PluginList";
import {ShortcutRow} from "../src/settings/components/ShortcutRow";
import {startSettings} from "../src/core/settings";
import {installLocalPlugin,useInstalledPlugins} from "../src/core/plugins/registry";
import {ExternalPluginPanel,PluginBackgrounds} from "../src/core/plugins/runtime";
const p = new URLSearchParams(location.search);
const lang=p.get("lang")??"zh-CN";
document.documentElement.lang=lang;
localStorage.setItem("island-settings",JSON.stringify({"app.language":lang}));
await startSettings();
const pkg=await (await fetch("./pomodoro.json")).text();
await installLocalPlugin(pkg);
const toolbarEntries = Array.from({length:8},(_,i)=>{
 const view={active:false,priority:0,icon:String(i+1),expanded:null};
 return {module:{id:`fixture-${i}`,title:"island.settings" as const,useView:()=>view},view};
});
function Fixture(){
 const [q,Q]=useState("");
 const [time,T]=useState("08:12");
 const [selected,select]=useState<string|null>(null);
 const plugins=useInstalledPlugins();
 Object.assign(window,{tick:T});
 return <main style={{padding:20,color:"white",background:"black"}}>
 <section style={{height:132}}><PluginBackgrounds plugins={plugins}/><ExternalPluginPanel plugin={plugins[0]}/></section>
 <section><HydrationReadout value={time} hint={lang==="en"?"Next reminder":"下次提醒"}/></section>
 <section className="flex"><PluginSearch label={lang==="en"?"Search installed plugins":"搜索已安装插件"} value={q} onChange={Q}/></section>
 <section><ShortcutRow id="module:clock" values={{}} actionLabel="无快捷键 / No shortcut"/><ShortcutRow id="module:music" values={{"shortcut.module.music":"Ctrl+Shift+Alt+F12"}} actionLabel="已设置 / Configured"/><ShortcutRow id="module:hydration" values={{"shortcut.module.hydration":""}} actionLabel="停用 / Disabled"/></section>
 <section><Tabs entries={toolbarEntries} current={selected} onSelect={select} iconsOnly={p.get("style")!=="notch"} bottom={p.get("style")!=="notch"} transition={{duration:0}} navigation={null} extra={<button type="button">Volume</button>} restoreHidden={()=>{}} backdropBlurred={false}/></section>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
