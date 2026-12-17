// Native body, not an image. The capsule is a drop target, not a static stand-in.
const clamp=(v,min,max)=>Math.max(min,Math.min(v,Math.max(min,max)));
export function dockFit(rect,screen,height,width) {
  const ear=Math.min(7, Math.max(0, rect.height*.12));
  const availableHeight=Math.max(1,Math.min(rect.height+ear-1,rect.y+rect.height-screen.y-2));
  const availableWidth=Math.max(1,rect.width-4);
  return Math.min(1, availableHeight / height, availableWidth / width);
}
/**
 * The original built-in figures use the kit's stationary extent [20, 12, 236, 256].
 * Other packs advertise their footprint in 256-unit squares. Use that conservatively.
 * Never measure a moving/clipped iframe box to set size: it may be from a previous scale,
 * or be stretched, tilted or cropped by the screen during the throw.
 */
export function dockSizeLimit(rect, screen, pack, baseScale, ink = null) {
  if (ink) {
    // Fit the visible neutral ink so the head overlaps the capsule by a little,
    // while reserving room for the complete signed action envelope.
    const peek=Math.min(4,Math.max(2,rect.height*.11));
    const margin=Math.max(1,Math.min(2,rect.width*.05));
    const upwardRoom=Math.max(1,rect.y+rect.height-screen.y-2);
    const fullRoom=Math.min(upwardRoom,rect.height+Math.min(7,rect.height*.20));
    return Math.min(baseScale,(rect.height+peek-1)/ink.height,
      fullRoom/ink.fullHeight,Math.max(1,rect.width-margin*2)/ink.width);
  }
  const kitExtent = pack?.id === 'coo' || pack?.id === 'ruian-wolf';
  const intrinsic = Number.isFinite(pack?.intrinsicScale) ? Math.max(1, pack.intrinsicScale) : 1;
  return baseScale * dockFit(rect, screen, (kitExtent ? 244 : 256) * intrinsic * baseScale,
    (kitExtent ? 216 : 256) * intrinsic * baseScale);
}

// Keep the original guide and chat choices usable without putting a full-height
// card on the body. The selected side depends on the available room, never on
// the current (potentially already scroll-capped) DOM height.
export function fitIslandDialog(viewportHeight, box, preferredBottom) {
  if (!box || ![viewportHeight, box.y, box.h, preferredBottom].every(Number.isFinite) ||
      viewportHeight <= 24 || box.h <= 0) return null;
  const margin = 8, limit = viewportHeight - margin;
  const aboveEdge = clamp(Math.min(preferredBottom, box.y - 10), margin, limit);
  const belowEdge = clamp(box.y + box.h + 14, margin, limit);
  const above = aboveEdge - margin, below = limit - belowEdge;
  const under = below > above && above < 140;
  return { under, edge: under ? belowEdge : aboveEdge, maxHeight: Math.max(1, Math.floor(under ? below : above)) };
}

// Island is a compact version of the same desktop preference: 50% remains visibly
// smaller, and 100%+ fills (but cannot overflow) the capsule. The saved value is never changed.
export function nativeDockScale(baseScale, preferredScale, limit) {
  return limit === null ? baseScale * preferredScale : limit * Math.min(1, preferredScale);
}

export function parkedPoint(rect, screen, l, ink = null, scale = 0) {
  const b=l.box;
  const bodyCenter = ink ? ink.center*scale*(l.facing === -1 ? -1 : 1) : b.x + b.w / 2 - l.x;
  const floor = l.y ?? (b.y + b.h);
  const foot = ink ? -ink.foot*scale : clamp(b.y + b.h - floor,-4,4);
  return {
    x:clamp(rect.x+rect.width/2-screen.x-bodyCenter,Math.max(6,l.x-b.x+2),screen.width-Math.max(6,b.x+b.w-l.x+2)),
    y:clamp(rect.y+rect.height-screen.y-1-foot,0,screen.height-2),
  };
}
// The native kit ignores place() while it is in the air. A cached floor
// update is therefore not proof that the body reached that anchor.
export function needsNativeParkPlacement(layout, target) {
  return layout.mode !== 'air' && layout.mode !== 'drag' && (
    Math.abs(layout.x - target.x) > .6 ||
    (Number.isFinite(layout.y) && Math.abs(layout.y - target.y) > .6)
  );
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
