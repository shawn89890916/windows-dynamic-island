// Native body, not an image. The capsule is a drop target, not a static stand-in.
const clamp=(v,min,max)=>Math.max(min,Math.min(v,Math.max(min,max)));
export function parkedPoint(rect, screen, l) {
  const b=l.box;
  return {
    x:clamp(rect.x+rect.width/2-screen.x,Math.max(6,l.x-b.x+6),screen.width-Math.max(6,b.x+b.w-l.x+6)),
    y:clamp(rect.y+rect.height-screen.y,Math.min(screen.height-6,b.h+8),screen.height-6),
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
