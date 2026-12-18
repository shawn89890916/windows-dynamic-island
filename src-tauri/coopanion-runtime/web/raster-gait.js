// Shared, opt-in footing for our shipped raster figures. Measurements are in the kit's
// 256-unit plane, from the visible alpha band at the shoes, not from the art canvas.
export const WALKING = mode => mode === 'walk' || mode === 'run';
export const FOOT_CONTACT = Object.freeze({
  wolf: Object.freeze({ x: 128, width: 74, depth: 8 }),
  lxk: Object.freeze({ x: 128, width: 60, depth: 6.5 }),
  yyq: Object.freeze({ x: 128, width: 39, depth: 4.5 }),
});

const movingPose = Object.freeze({
  wolf: {
    idle:[117,246.5], blink:[117,246.5],
    'step-a':[117,246.5], 'step-b':[117,246.5],
    'run-a':[101,247], 'run-b':[101,247],
  },
  lxk: { idle:[124.5,251.5], 'walk-a':[136,252], 'walk-b':[136,251.5] },
  yyq: { idle:[129,237.5], run:[142.5,237.5] },
});

// The wolf's painted steps face left; kit's neutral drawing axis faces right.
// Don't invert other actions or the separate native island docking layer.
export function footingTransform(skin, pose, docked = false) {
  const m = docked ? undefined : movingPose[skin]?.[pose];
  if (!m) return '';
  const mirror = skin === 'wolf';
  const [x,bottom] = m;
  return `translate(${mirror ? 128 + x : 128 - x} ${255 - bottom})${mirror ? ' scale(-1 1)' : ''}`;
}

export function setFooting(image, skin, pose, docked) {
  const t=footingTransform(skin,pose,docked);
  if (t) {
    if (image.getAttribute('transform') !== t) image.setAttribute('transform',t);
  } else if (image.hasAttribute('transform')) image.removeAttribute('transform');
}

export function chooseGaitPose(frame, reduced, rest, walk, run = walk) {
  if (!WALKING(frame?.mode) || !frame.gait) return null;  // older kits have the old fallback
  if (reduced || !(frame.gait.speed >= 6) || !Number.isFinite(frame.gait.phase)) return rest;
  const pair = frame.mode === 'run' ? run : walk;
  return pair[Math.floor(frame.gait.phase / Math.PI) & 1];
}

/** The native physics owns position and turning; don't rotate a painted pair of
 * feet off its contact line a second time. Other poses still use the kit tilt. */
export const groundedTilt = (mode, tilt, lean, docked) =>
  !docked && (WALKING(mode) || mode === 'idle') ? 0 : tilt + lean;

// YYQ ships a single running photograph. Use two actual shoe/leg regions of the
// existing standing image, articulated like the native rig; don't recolour, mirror
// the portrait separately, add images, or simulate gait by swapping in a jump.
const SVG = 'http://www.w3.org/2000/svg';
const PIVOTS = [[119,195,118.5],[139,195,139.5]];
export function yyqFootMotion(phase, running, speed) {
  const power = Math.max(.25, Math.min(1, speed / (running ? 160 : 65)));
  return PIVOTS.map(([x,y,shoeX],i) => {
    const a=phase + i*Math.PI;
    const deg=Math.sin(a)*(running ? 23 : 17)*power;
    const radians=deg*Math.PI/180;
    const lift=Math.max(0,Math.cos(a))*(running ? 8 : 5)*power;
    const shoeY=y+(shoeX-x)*Math.sin(radians)+(237.5-y)*Math.cos(radians);
    return { x,y,deg, lift, rise:237.5-shoeY-lift };
  });
}

export function createYyqGait(document, imageUrl) {
  const make=(name,props={}) => {
    const x=document.createElementNS(SVG,name);
    for (const [k,v] of Object.entries(props)) x.setAttribute(k,String(v));
    return x;
  };
  const node=make('g',{'data-yyq-gait':'active'});
  node.style.display='none';
  const defs=make('defs'); node.appendChild(defs);
  const regions=[
    ['leg-near','109,193 129,193 129,240 109,240'],
    ['leg-far','127,193 148,193 148,240 127,240'],
    ['upper','0,0 256,0 256,198.5 0,198.5'],
  ];
  // There is one active figure per sandbox, and options never reuse a detached rig.
  const parts=regions.map(([role,points])=>{
    const id='navo-yyq-gait-'+role;
    const clip=make('clipPath',{id,clipPathUnits:'userSpaceOnUse'});
    clip.appendChild(make('polygon',{points})); defs.appendChild(clip);
    const part=make('g',{'data-gait-part':role});
    part.appendChild(make('image',{width:256,height:256,href:imageUrl,'clip-path':`url(#${id})`,preserveAspectRatio:'xMidYMax meet'}));
    node.appendChild(part);
    return part;
  });
  node.setAttribute('transform',footingTransform('yyq','idle'));
  return {
    draw(group,frame) {
      if (node.parentNode!==group) group.appendChild(node);
      if (node.style.display) node.style.display='';
      const g=frame.gait;
      const running=frame.mode==='run';
      const limbs=yyqFootMotion(g.phase,running,g.speed);
      const rounded=v=>Math.round(v*100)/100;
      for (let i=0;i<2;i++) {
        const {x,y,deg,rise}=limbs[i];
        parts[i].setAttribute('transform',`translate(0 ${rounded(rise)}) rotate(${rounded(deg)} ${x} ${y})`);
      }
      const upperLean=(running ? 4 : 2)*(limbs[0].deg/23);
      parts[2].setAttribute('transform',`rotate(${rounded(upperLean)} 128 194)`);
    },
    hide() { if (node.style.display!=='none') node.style.display='none'; },
  };
}
