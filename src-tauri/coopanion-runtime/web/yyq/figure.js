import { FOOT_CONTACT, chooseGaitPose, createYyqGait, groundedTilt, setFooting } from "../raster-gait.js";
// yyq v1: authorized photo-based artwork and original body sprites. No network or storage access.
const poses = "idle peace read run salute water wave crossed crouch jump toss sleep".split(" ");
const preset = Object.fromEntries(poses.map(p => ["yyq-"+p, [p]]));
const motions = {
  happy:["thumbs","laugh","cheer"], joy:["laugh","cheer"], excited:["crouch","jump","cheer"], laugh:["laugh"], neutral:["idle"],
  sad:["sad"], angry:["crossed"], surprised:["alert"], shy:["sad"], smug:["thumbs"], love:["thumbs","peace"], cry:["sad"], confused:["think"],
  salute:["salute"], alert:["alert"], wink:["peace"], wave:["wave","idle","wave"], yes:["thumbs"], no:["crossed"], read:["read"], drink:["water"], bow:["crouch","land"],
  celebrate:["crouch","jump","cheer"], jump:["crouch","jump","land"], hop:["crouch","jump","land"],
  dance:["rhythm","cheer","rhythm"], sit:["sit"], sleep:["sleep"], greet:["wave","peace"],
  "wolf-water":["water"],"wolf-read":["read"],"wolf-focus":["think"],"wolf-ai-thinking":["think"],"wolf-ai-complete":["thumbs","cheer"],
  "wolf-timer-start":["think","thumbs"],"wolf-timer-done":["cheer","jump","land"],"wolf-notification":["alert","listen"],"wolf-music":["rhythm"],
  "wolf-low-power":["sad","sleep"],"wolf-success":["thumbs"],"wolf-mail":["alert","read"]
};
const physical = new Set(["drag","air","land","dizzy","crouch"]);
export function createYyqBody(base, {kit, host, loadImage}) {
  const sprite = document.createElementNS("http://www.w3.org/2000/svg","image");
  for(const [k,v] of Object.entries({width:"256",height:"256",preserveAspectRatio:"xMidYMax meet"}))sprite.setAttribute(k,v);
  let now=0, cue=null, drawn=null, listening=false, thinking=false, active=false, reduced=false, currentMode="idle";
  const resolve=p=>({thumbs:"peace",dangle:"toss",land:"crouch",sit:"sleep","walk-a":"run","walk-b":"run",listen:"idle",speak:"wave",laugh:"peace",cheer:"jump",think:"read",alert:"crossed",sad:"crouch",rhythm:"peace"}[p]??p); const uri=p=>new URL("poses/"+resolve(p)+".webp",base).href;
  const preload=p=>{if(typeof loadImage==="function")void Promise.resolve(loadImage(uri(p))).catch(()=>{});};
  for(const p of ["idle","dangle","toss","land","walk-a","walk-b"])preload(p);
  const play=(frames,duration=1.25)=>{frames=frames.map(resolve).filter((f,i,a)=>i===0||f!==a[i-1]);cue={frames,at:now,duration};for(const p of frames)preload(p);};
  const alt=(a,b,hz)=>reduced?a:(Math.floor(now*hz)%2?b:a);
  let gaitRig;
  const figure={
    get rasterLocomotion(){return !active;},
    get groundContact(){return active?null:FOOT_CONTACT.yyq;},
    groupTilt(mode,tilt,lean){return groundedTilt(mode,tilt,lean,active);},
    draw(group,_f,frame){
    const mode = frame?.mode??"idle", age=frame?.modeT??0;
    currentMode=mode; if(mode==='drag'||mode==='land')cue=null;
    let next;
    const gait=chooseGaitPose(frame,reduced,"idle",["rig","rig"]);
    if(sprite.parentNode!==group)group.appendChild(sprite);
    if(gait==="rig" && !active){
      if(sprite.style.display!=="none")sprite.style.display="none";
      gaitRig??=createYyqGait(document,uri("idle"));
      gaitRig.draw(group,frame);
      return;
    }
    gaitRig?.hide();
    if(sprite.style.display)sprite.style.display="";
    if(gait)next=gait;
    else if(mode==="drag")next="dangle";
    else if(mode==="crouch")next="crouch";
    else if(mode==="air")next=cue?.frames.includes('jump')&&now-cue.at<cue.duration?'jump':age<.34?'toss':'dangle';
    else if(mode==="land")next=age<.15?"land":"idle";
    else if(mode==="dizzy")next=alt("alert","crossed",3);
    else if(listening)next="listen";
    else if((frame?.talk??0)>.18)next=alt("speak","idle",8);
    else if(thinking)next="think";
    else if(cue&&now-cue.at<cue.duration)next=cue.frames[reduced?0:Math.min(cue.frames.length-1,Math.floor((now-cue.at)/cue.duration*cue.frames.length))];
    else if(mode==="sleep")next="sleep";
    else if(mode==="sit"||(frame?.sit??0)>.75)next="sit";
    else if(mode==="walk"||mode==="run")next=alt("walk-a","walk-b",mode==="walk"?7:11);
    else if(mode==="dance")next=alt("rhythm","cheer",5);
    else if((frame?.drowse??0)>.7)next="sit";
    else next="idle";
    next=resolve(next);setFooting(sprite,"yyq",next,active);
    if(next===drawn)return;drawn=next;
    sprite.setAttribute("href",uri(next));sprite.setAttribute("data-yyq-pose",next);
  },poke(point){if(!physical.has(currentMode))play(point.y<145?["peace","laugh"]:["wave","thumbs"],.9);return {part:point.y<145?"head":"body"};}};
  const relay={...host,emit(type,data){if(type==="touch"&&data?.kind==="pet"&&!physical.has(currentMode))play(["thumbs","laugh"],1);return host.emit(type,data);}};
  const custom=Object.fromEntries(Object.keys(preset).concat(Object.keys(motions).filter(x=>x.startsWith("wolf-"))).map(name=>[name,{expression:{like:"neutral"}}]));
  const body=kit.createBody(relay,{figure,words:custom});
  const act=body.do.bind(body),step=body.step.bind(body),set=body.set.bind(body);
  body.step=(dt,draw)=>{if(Number.isFinite(dt)&&dt>0)now+=Math.min(.12,dt);return step(dt,draw);};
  body.set=(value)=>{if(typeof value?.listening==="boolean")listening=value.listening;if(typeof value?.thinking==="boolean")thinking=value.thinking;if(typeof value?.islandDocked==="boolean")active=value.islandDocked;if(value?.motion)reduced=value.motion==="low"||(value.motion==="system"&&document.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches===true);return set(value);};
  body.do=(word)=>{
    const frames=preset[word]??motions[word];
    if(frames&&active&&["jump","hop","dance"].includes(word)){play(frames);return true;}
    const ok=act(word);
    if(frames&&!physical.has(currentMode))play(frames,word==="sleep"?.8:1.25);
    return ok||!!frames;
  };
  return body;
}
