// This is real drag/flight state from the pet, not a click detector or a cursor shortcut.
const WINDOW_MS = 850, REACH = 330;
const MIN_LAYOUT_STEP = 220, MAX_LAYOUT_GAP_MS = 120, PHYSICS_BUDGET_PER_MS = 9;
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
const radius=(a,b,key,min,max)=>Math.max(min,Math.min(max,Math.min(a?.[key]||min+8,b[key]||min+8)-8));

// One coalesced slot. Help the user's own action survive background noise without building a queue.
export function chooseIslandCue(previous, next, now) {
  return previous && previous.until > now && previous.priority > next.priority ? previous : next;
}

export function magnet(send) {
  let rect,active=false,held=false,free=false,armed=true,last,heldBody,flight=0,sawAir=false;
  const hint=(next)=>{if(active!==next){active=next;send(next);}};
  const reset=()=>{held=false;last=null;heldBody=null;flight=0;sawAir=false;hint(false);};
  const dock=()=>{free=false;reset();send('dock');};
  return {
    update(m) {
      if(m.type==='visibility'){
        reset();armed=m.armed===true;rect=armed?m.rect:null;free=armed&&!m.docked;return;
      }
      if(m.rect&&armed)rect=m.rect;
      if(['bounds','event','preview','settings'].includes(m.type))return;
      reset();free=m.type==='release'||m.type==='connected'||m.type==='drag-left';
    },
    press() { if (free) reset(); },
    release(p, now, cancelled=false) {
      if(!armed||!free||!held||!rect){reset();return;}
      const position = heldBody;
      reset();
      if(cancelled)return;
      if(intersects(padRect(rect,7),p)){dock();return;}
      if(distance(rect,p)<=REACH){flight=now+WINDOW_MS;last=position;}
    },
    step(mode,p,now,pointer=p) {
      if(!armed||!free||!rect)return;
      if(mode==='drag'){
        // The iframe reports the pointer-up on a later frame. A stale drag frame must not cancel the new flight.
        if(flight && now<=flight)return;
        held=true;heldBody={...p,time:now};hint(intersects(padRect(rect,7),pointer));return;
      }
      if(held){return;} // real pointerup provides the release position, before the frame reports air
      if(!flight||now>flight){reset();return;}
      // The final segment can be the only visible crossing when dropped frames deliver land before an air sample on the far side.
      const landing=mode==='land'&&sawAir;
      if(mode!=='air'&&!landing){if(sawAir)reset();return;}
      sawAir=true;
      const prev=last;last={...p,time:now};
      // Look for a real overlap of the visible figure, excluding a small soft/hairline margin.
      // Use both samples so a growing or rotating figure alone cannot trigger a catch.
      const rx=radius(prev,p,'rx',9,64),ry=radius(prev,p,'ry',11,80);
      const zone={x:rect.x-rx,y:rect.y-ry,width:rect.width+2*rx,height:rect.height+2*ry};
      const speed=prev?Math.hypot(p.x-prev.x,p.y-prev.y):0;
      const stepBudget=prev?Math.max(MIN_LAYOUT_STEP,PHYSICS_BUDGET_PER_MS*Math.min(MAX_LAYOUT_GAP_MS,now-prev.time)):0;
      const catches=!!prev&&speed>=0.75&&speed<=stepBudget&&approaching(rect,prev,p)&&intersects(zone,prev,p);
      hint(distance(rect,p)<=24);
      if(catches)dock();
      else if(landing)reset();
    }
  };
}

