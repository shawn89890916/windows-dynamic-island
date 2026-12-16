// This is real drag/flight state from the pet, not a click detector or a cursor shortcut.
const WINDOW_MS = 850, REACH = 330, MAX_STEP = 220;
const padRect = (r,p) => ({x:r.x-p,y:r.y-p,width:r.width+2*p,height:r.height+2*p});
export function intersects(r,a,b=a) {
  let lo=0,hi=1;
  for (const [key,size] of [['x',r.width],['y',r.height]]) {
    const d=b[key]-a[key], start=r[key]-a[key];
    if(!d){if(start>0||start+size<0)return false;continue;}
    const u=start/d,v=(start+size)/d;
    lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));
  }
  return lo<=hi;
}
const distance=(r,p)=>Math.hypot(Math.max(r.x-p.x,0,p.x-r.x-r.width),Math.max(r.y-p.y,0,p.y-r.y-r.height));
const approaching=(r,a,b)=>((r.x+r.width/2-a.x)*(b.x-a.x)+(r.y+r.height/2-a.y)*(b.y-a.y))>0;
export function magnet(send) {
  let rect,active=false,held=false,free=false,last,heldBody,flight=0,sawAir=false;
  const hint=(next)=>{if(active!==next){active=next;send(next);}};
  const reset=()=>{held=false;last=null;heldBody=null;flight=0;sawAir=false;hint(false);};
  const dock=()=>{free=false;reset();send('dock');};
  return {
    update(m) {
      if(m.rect)rect=m.rect;
      if(m.type==='bounds'||m.type==='event')return;
      reset();free=m.type==='release'||m.type==='connected'||m.type==='drag-left';
    },
    press() { if (free) reset(); },
    release(p, now, cancelled=false) {
      if(!free||!held||!rect){reset();return;}
      const position = heldBody;
      reset();
      if(cancelled)return;
      if(intersects(padRect(rect,7),p)){dock();return;}
      if(distance(rect,p)<=REACH){flight=now+WINDOW_MS;last=position;}
    },
    step(mode,p,now,pointer=p) {
      if(!free||!rect)return;
      if(mode==='drag'){
        // The iframe reports the pointer-up on a later frame. A stale drag frame must not cancel the new flight.
        if(flight && now<=flight)return;
        held=true;heldBody=p;hint(intersects(padRect(rect,7),pointer));return;
      }
      if(held){return;} // real pointerup provides the release position, before the frame reports air
      if(!flight||now>flight){reset();return;}
      if(mode!=='air'){if(sawAir)reset();return;}
      sawAir=true;
      const prev=last;last=p;
      // Use the visible figure’s leading edges, not only its torso center.
      const rx=Math.max(9,Math.min(22,(p.rx||0)*.65)), ry=Math.max(11,Math.min(28,(p.ry||0)*.72));
      const zone={x:rect.x-rx,y:rect.y-ry,width:rect.width+2*rx,height:rect.height+2*ry};
      const speed=prev?Math.hypot(p.x-prev.x,p.y-prev.y):0;
      const catches=!!prev&&speed>=0.75&&speed<=MAX_STEP&&approaching(rect,prev,p)&&intersects(zone,prev,p);
      hint(distance(rect,p)<=24);
      if(catches)dock();
    }
  };
}

