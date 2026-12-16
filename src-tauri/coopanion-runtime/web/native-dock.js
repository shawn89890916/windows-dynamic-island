// Native body, not an image. The capsule is a drop target, not a static stand-in.
const clamp=(v,min,max)=>Math.max(min,Math.min(v,Math.max(min,max)));
export function dockFit(rect,screen,height,width) {
  const ear=Math.min(7, Math.max(0, rect.height*.12));
  const availableHeight=Math.max(1,Math.min(rect.height+ear-1,rect.y+rect.height-screen.y-2));
  const availableWidth=Math.max(1,rect.width-4);
  return Math.max(.10, Math.min(1, availableHeight/Math.max(1,height), availableWidth/Math.max(1,width)));
}
export function parkedPoint(rect, screen, l) {
  const b=l.box;
  const bodyCenter = b.x + b.w / 2 - l.x;
  const floor = l.y ?? (b.y + b.h);
  const foot = clamp(b.y + b.h - floor,-4,4);
  return {
    x:clamp(rect.x+rect.width/2-screen.x-bodyCenter,Math.max(6,l.x-b.x+2),screen.width-Math.max(6,b.x+b.w-l.x+2)),
    y:clamp(rect.y+rect.height-screen.y-1-foot,0,screen.height-2),
  };
}
export function parkMotion(a,b,t) {
  t=clamp(t,0,1);const s=t*t*(3-2*t);
  return {x:a.x+(b.x-a.x)*s,y:a.y+(b.y-a.y)*s};
}

export function startsNativeDockDrag(mode, pressing, captured) {
  // The iframe's last held frame can arrive after pointer-up and its dock acknowledgement.
  return mode === 'drag' && pressing && captured !== null;
}
export function completesNativeDockGrab(pressing, captured, pointer) {
  // Native button state can already be zero as the captured up event is delivered.
  return pressing || (captured !== null && captured === pointer);
}
