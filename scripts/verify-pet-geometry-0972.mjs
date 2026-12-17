import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

// The real signed Tauri host. Instrument only its DOM measurements and exercise
// the normal click/Escape event handlers. Do not inject any app state or styles.
export async function verifyNativeGeometry({ view, invoke, waitFor, sleep, mode }) {
	assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
	assert.equal(mode, "fresh");
	const ready = () =>
		view.evalCode(`(() => {
  const p = document.querySelector('[data-pet-native-target]'), a = document.querySelector('[data-island-surface]');
  if(!p || !a || p.querySelector('button') || !p.hasAttribute('data-hit-visual')) return false;
  return a.getBoundingClientRect().height < 80 && !document.querySelector('[data-panel-preset]');
 })()`);
	await waitFor(ready, "native dock at rest", 30000);
	await sleep(950);
	const state = () => invoke(view, "coopanion_control", { action: "state", data: {} });
	async function segment(action) {
		return view.evalCode(`(async () => {
    const read = () => {
     const a=document.querySelector('[data-island-surface]'),p=document.querySelector('[data-pet-native-target]');
     if(!a||!p||p.querySelector('button')||!p.hasAttribute('data-hit-visual'))return null;
     const m=a.getBoundingClientRect(), b=p.getBoundingClientRect();
     return {x:b.x+screenX,y:b.y+screenY,width:b.width,height:b.height,panelH:m.height,panelW:m.width,gap:Math.max(b.left-m.right,m.left-b.right),edge:Math.min(b.left,innerWidth-b.right,b.top,innerHeight-b.bottom)};
    };
    const frames = [read()];
    const node = document.querySelector('[data-swipe-surface]');
    if(${JSON.stringify(action)}==='open')node.dispatchEvent(new PointerEvent('click',{pointerType:'touch',bubbles:true,cancelable:true}));
    else node.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    const start=performance.now();
    while(performance.now()-start < 1250 && frames.length<360) {
     await new Promise(r => {const id=setTimeout(r,65); requestAnimationFrame(()=>{clearTimeout(id);r()})});
     frames.push(read());
    }
    return frames;
   })()`);
	}
	const open = await segment("open");
	const expandedState = await state();
	const close = await segment("close");
	const returnedState = await state();
	const samples = [open[0], open.at(-1), close.at(-1)];
	await writeFile("pet-geometry-host.json", JSON.stringify({ samples, open, close }));
	const [rest, expanded, returned] = samples;
	console.log("Signed Pet split dock, synthetic touch + Escape, resting / open / returned", samples);
	for (const s of [expandedState, returnedState]) assert(s.docked && !s.hidden && s.nativeDock);
	for (const f of [...open, ...close]) {
		assert(f && f.width > 0 && f.height > 0, "dock disappeared");
		assert(
			Math.abs(f.y - rest.y) < 0.5 && Math.abs(f.height - rest.height) < 0.5 && Math.abs(f.width - rest.width) < 0.5,
			"dock moved vertically or resized",
		);
		assert(f.edge >= -0.5 && f.gap > 0, "dock clipped or overlapped");
	}
	assert(expanded.panelH > rest.panelH + 30 && expanded.x > rest.x + 5, "expansion moves pet outward");
	assert(
		Math.abs(rest.x - returned.x) < 2 && Math.abs(returned.panelH - rest.panelH) < 2,
		"return to initial location",
	);
}
