// Measurements describe the sprite's ordinary 256-unit figure plane, not a
// screenshot, scaled display window, hitbox or frame captured during a toss.
// Known raster envelopes were verified over all shipped poses, alpha >= 24.
const known = {
  'ruian-wolf': { neutral: [49, 22, 207, 247], limits: [20, 19.5, 236, 247] },
  lxk: { neutral: [75.5, 9.5, 175, 251.5], limits: [15, 4.5, 242.5, 252] },
  yyq: { neutral: [88.5, 52, 167.5, 237.5], limits: [67.5, 48, 185, 238] },
};
const cache = new Map();
const tile = 128;
const checkedInk = (v) => {
  if (!v || !Array.isArray(v.neutral) || !Array.isArray(v.limits)) return null;
  const [left, top, right, bottom] = v.neutral, [l, t, r, b] = v.limits;
  if (![left,top,right,bottom,l,t,r,b].every(n=>Number.isFinite(n)&&n>=0&&n<=256)
      || right-left<12 || bottom-top<16 || l>left || t>top || r<right || b<bottom) return null;
  return {
    width:r-l, height:bottom-top, fullHeight:b-t,
    center:(left+right)/2-128, foot:256-bottom,
  };
};
export function bundledInk(pack) {
  // A user may import a different pack with a built-in ID. Do not guess that
  // their imported renderer uses the shipped image coordinates.
  return pack?.base === '/web/'+pack?.id+'/' ? checkedInk(known[pack.id]) : null;
}
export function alphaBounds(data, width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<1 || height<1 ||
      width>tile || height>tile || data?.length!==width*height*4) return null;
  const rows=new Uint16Array(height), cols=new Uint16Array(width);
  let count=0;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    if (data[(y*width+x)*4+3]<24) continue;
    rows[y]++; cols[x]++; count++;
  }
  const left=cols.findIndex(n=>n>=2), top=rows.findIndex(n=>n>=2);
  const right=cols.findLastIndex(n=>n>=2)+1, bottom=rows.findLastIndex(n=>n>=2)+1;
  if (count<width*height*.015 || left<0 || top<0 || right-left<6 || bottom-top<8) return null;
  return [left,top,right,bottom];
}
export function verifiedInkAspect(ink) {
  if (!ink) return null;
  // Keep a little breathing room around a posed model; reserve more width
  // only for visibly wide skins and keep the same width across its actions.
  return Math.max(1.18,Math.min(2.65,(ink.width/ink.height)*1.14));
}
export function boundedRasterHeader(bytes) {
  if (bytes.length<30) return false;
  const same=(i,s)=>[...s].every((c,n)=>bytes[i+n]===c.charCodeAt(0));
  const le24=i=>bytes[i]+bytes[i+1]*256+bytes[i+2]*65536;
  let w,h;
  if (bytes[0]===137 && same(1,'PNG') && same(12,'IHDR')) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    w=view.getUint32(16); h=view.getUint32(20);
  } else if (same(0,'RIFF')&&same(8,'WEBP')) {
    if (same(12,'VP8X')) { w=le24(24)+1; h=le24(27)+1; }
    else if (same(12,'VP8L')&&bytes[20]===47) {
      w=1+bytes[21]+(bytes[22]&63)*256;
      h=1+(bytes[22]>>6)+bytes[23]*4+(bytes[24]&15)*1024;
    } else if (same(12,'VP8 ')&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42) {
      w=bytes[26]+(bytes[27]&63)*256;
      h=bytes[28]+(bytes[29]&63)*256;
    }
  }
  return w>=16&&w<=2048&&h>=16&&h<=2048;
}
export async function importedInk(pack, location, doc, get=fetch) {
  // Existing raster packs often use their actual neutral figure as the
  // conventional idle thumbnail. Decorative artwork remains excluded.
  const customary = typeof pack?.thumb==='string'&&/^poses\/(?:idle|standing)\.(?:png|webp)$/.test(pack.thumb)
    ? pack.thumb : null;
  const idle=pack?.dockGeometry?.idle??customary;
  if (typeof pack?.base!=='string'||!/^\/packs\/[^/]+\/$/.test(pack.base) ||
      typeof idle!=='string' || !/^poses\/[a-z0-9_-]+\.(?:png|webp)$/.test(idle)) return null;
  const url=new URL(idle,new URL(pack.base,location.href));
  if (url.origin!==location.origin||!url.pathname.startsWith(pack.base)) return null;
  const key=url.href;
  if (cache.has(key)) return cache.get(key);
  try {
    const response=await get(url,{redirect:'error',signal:AbortSignal.timeout(2500)});
    if (!response.ok || !/^image\/(?:png|webp)(?:;|$)/i.test(response.headers.get('content-type')??'') ||
        Number(response.headers.get('content-length'))>1024*1024 || !response.body) return null;
    const reader=response.body.getReader(), chunks=[];
    let total=0;
    for (;;) {
      const {value,done}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>1024*1024){await reader.cancel();return null;}
      chunks.push(value);
    }
    const blob=new Blob(chunks);
    if (!boundedRasterHeader(new Uint8Array(await blob.slice(0,30).arrayBuffer()))) return null;
    const bitmap=await createImageBitmap(blob);
    try {
      if(bitmap.width<16 || bitmap.height<16 || bitmap.width>2048 || bitmap.height>2048) return null;
      const canvas=doc.createElement('canvas'); canvas.width=canvas.height=tile;
      const g=canvas.getContext('2d',{willReadFrequently:true}); if(!g)return null;
      const s=tile/Math.max(bitmap.width,bitmap.height), w=bitmap.width*s, h=bitmap.height*s;
      g.drawImage(bitmap,(tile-w)/2,tile-h,w,h);
      const visible=alphaBounds(g.getImageData(0,0,tile,tile).data,tile,tile);
      if(!visible)return null;
      const neutral=visible.map(n=>n*2);
      const [l,t,r,b]=neutral;
      // Imported packages declare their real neutral texture, but may
      // animate beyond it; a conservative safe margin protects those poses.
      const limits=[Math.max(0,l-6),Math.max(0,t-6),Math.min(256,r+6),Math.min(256,b+6)];
      const ink=checkedInk({neutral,limits});
      if (ink) {
        if(cache.size>=12)cache.delete(cache.keys().next().value);
        cache.set(key,ink);
      }
      return ink;
    } finally {bitmap.close();}
  } catch { return null; }
}
