const origin = "https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/";
const site = "https://island.navopath.com";
const limit = 8 * 1024 * 1024;
const hashPattern = /^[a-f0-9]{64}$/;
const idPattern = /^[a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)+$/;
const headers = {
  "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*",
  "Referrer-Policy": "no-referrer",
};
const hex = async (bytes) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
const requestUpstream = (url) => fetch(url, {headers: {"User-Agent": "NavoPath-Island-Plugin-Mirror"}, signal: AbortSignal.timeout(12000)});
const bounded = async (response) => {
  if (!response.ok || !response.body) throw Error("Upstream HTTP " + response.status);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw Error("Upstream file too large"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
};
const decode = (bytes) => JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes));
function validate(index) {
  if (index?.formatVersion !== 1 || !Array.isArray(index.plugins) || !index.plugins.length || index.plugins.length > 100) throw Error("Invalid catalogue");
  const ids = new Set();
  for (const p of index.plugins) {
    if (typeof p.id !== "string" || !idPattern.test(p.id) || p.id.length > 120 || ids.has(p.id) || typeof p.sha256 !== "string" || !hashPattern.test(p.sha256) ||
      ![origin + p.id + ".island-plugin.json", origin + p.id + "-" + p.version + ".island-plugin.json"].includes(p.packageUrl) || ![1, 2].includes(p.sdkVersion) ||
      typeof p.name !== "string" || typeof p.version !== "string" || !/^[0-9][\da-z.+-]{0,47}$/i.test(p.version)) throw Error("Invalid catalogue entry: " + p.id);
    ids.add(p.id);
  }
}
export async function sync(kv) {
  // Per-trigger budget: list existing keys and download at most 5
  // missing assets, keeping even redirect-heavy requests under the free limit.
  const upstreamFile = await bounded(await requestUpstream(origin + "catalog.json?refresh=" + Math.floor(Date.now() / 1000)));
  const upstream = decode(upstreamFile);
  validate(upstream);
  const current = await kv.get("catalog", "json");
  const signature = await hex(upstreamFile);
  if (current?.signature === signature && current.missing === 0) {
    if (Date.now() - current.syncedAt >= 55 * 60 * 1000) {
      await kv.put("catalog", JSON.stringify({...current, syncedAt: Date.now()}));
    }
    return;
  }
  const found = new Set();
  let cursor;
  for (let i = 0; i < 6; i++) {
    const result = await kv.list({prefix: "asset:", limit: 300, cursor});
    for (const key of result.keys) found.add(key.name);
    if (result.list_complete) break;
    cursor = result.cursor;
  }
  const missing = upstream.plugins.filter(p => !found.has("asset:" + p.sha256));
  const results = await Promise.allSettled(missing.slice(0, 5).map(async p => {
    const bytes = await bounded(await requestUpstream(p.packageUrl + "?sha256=" + p.sha256));
    if (await hex(bytes) !== p.sha256) throw Error("Hash mismatch: " + p.id);
    const pkg = decode(bytes);
    if (pkg.formatVersion !== 1 || pkg.manifest?.id !== p.id || pkg.manifest?.version !== p.version ||
      pkg.manifest?.sdkVersion !== p.sdkVersion || typeof pkg.code !== "string" || !pkg.code.length) throw Error("Manifest mismatch: " + p.id);
    await kv.put("asset:" + p.sha256, bytes, {metadata: {id: p.id, size: bytes.length}});
  }));
  const failures = results.filter(r => r.status === "rejected").map(r => String(r.reason));
  if (failures.length) console.warn(JSON.stringify({event:"island_packages_deferred", failures}));
  // Do not advertise new keys until a later trigger can see them. Retain the last
  // usable catalogue during a wider upstream outage, but a single bad asset
  // must not block every other plugin update.
  if (missing.length > 5 || results.some(r => r.status === "fulfilled")) return;
  if (missing.length > 1 || (current?.signature === signature && current.missing === missing.length && Date.now() - current.syncedAt < 55 * 60 * 1000)) return;
  const ready = missing.length ? {...upstream, plugins: upstream.plugins.filter(p => found.has("asset:" + p.sha256))} : upstream;
  await kv.put("catalog", JSON.stringify({signature, syncedAt: Date.now(), missing: missing.length, index: ready}));
  console.log(JSON.stringify({event:"island_catalog_mirrored", plugins:ready.plugins.length, deferred:missing.length}));
}
const escape = (value) => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
const assetPath = p => "/plugins/packages/" + p.sha256 + "/" + p.id + ".island-plugin.json";
function page(index, en, pending) {
  const title = en ? "Windows Dynamic Island Plugins" : "灵动岛插件";
  const instructions = en ? "Download a plugin, then open Settings → Plugin Marketplace → Import & Dev → Choose Plugin File. Importing a newer file also updates the installed plugin." : "下载插件后，在灵动岛打开「设置 → 插件市场 → 导入与开发 → 选择插件包文件」。导入新版安装包也可以更新已有插件。";
  const notice = pending ? (en ? "One plugin is awaiting package verification." : "有 1 个插件的安装包待校验，暂不提供下载。") : "";
  const items = index.plugins.map(p => {
    const localized = [p.nameZh, p.nameCN, p.name].find(v => typeof v === "string");
    const name = en ? p.name : localized;
    return '<li><div><strong>'+escape(name)+'</strong><small>v'+escape(p.version)+'</small><details><summary>SHA-256</summary><code>'+p.sha256+'</code></details></div><a class="dl" href="'+assetPath(p)+'" download aria-label="'+escape((en ? "Download " : "下载 ") + name)+'">'+(en ? "Download" : "下载")+'</a></li>';
  }).join("");
  return '<!doctype html><html lang="'+(en?"en":"zh-CN")+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="'+escape(instructions)+'"><title>'+title+'</title><link rel="icon" href="/favicon.ico"><link rel="canonical" href="'+site+'/plugins'+(en?'?lang=en':'')+'"><style>html{color-scheme:light dark;font:16px system-ui,Segoe UI,sans-serif}body{margin:0;background:#f5f5f7;color:#1d1d1f}main{max-width:810px;margin:auto;padding:24px 20px 64px}nav{display:flex;gap:18px;flex-wrap:wrap;margin-bottom:48px}a{color:#0057b7;text-decoration:none}a:hover{text-decoration:underline}h1{font-size:clamp(36px,8vw,58px);line-height:1.06;margin:0 0 12px;letter-spacing:-.035em}p{max-width:54ch;line-height:1.6;margin:0 0 28px}ul{padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:10px}li{list-style:none;background:#fff;border-radius:17px;display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:44px;padding:13px 16px;overflow-wrap:anywhere}small{display:block;margin-top:5px;color:#57575d;font-size:.875rem}details{margin-top:4px;font-size:.875rem}summary{cursor:pointer}code{word-break:break-all}.dl{font-weight:650;flex-shrink:0;padding:10px 2px}@media(prefers-color-scheme:dark){body{background:#141415;color:#f5f5f7}li{background:#222225}a{color:#91bcff}small{color:#b6b6bc}}</style></head><body><main><nav aria-label="'+(en?'Site':'网站')+'"><a href="/">'+(en?'Home':'首页')+'</a><a href="/download">'+(en?'Get the app':'下载灵动岛')+'</a><a href="/plugins'+(en?'':'?lang=en')+'">'+(en?'简体中文':'English')+'</a></nav><h1>'+title+'</h1><p>'+instructions+'</p>'+(notice ? '<p>'+notice+'</p>' : '')+'<ul>'+items+'</ul></main></body></html>';
}
function respond(request, body, type, status = 200, extra = {}) {
  return new Response(request.method === "HEAD" ? null : body, {status, headers:{
    ...headers, "Content-Type": type, "Cache-Control": status === 200 ? "public,max-age=60" : "no-store", ...extra,
  }});
}
export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sync(env.PLUGINS).catch(error => {console.error(error.message); throw error;}));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== site) return respond(request, "Not found", "text/plain", 404);
    if (!["GET", "HEAD"].includes(request.method)) return respond(request, "Method not allowed", "text/plain", 405, {Allow:"GET, HEAD"});
    if (url.pathname === "/plugins" || url.pathname === "/plugins/" || url.pathname === "/plugins/catalog.json") {
      const out = await env.PLUGINS.get("catalog", "json");
      if (!out) return respond(request, "Plugin mirror is syncing", "text/plain; charset=utf-8", 503, {"Retry-After":"120"});
      if (url.pathname.endsWith(".json")) return respond(request, JSON.stringify({...out.index, mirrorSyncedAt:out.syncedAt, mirrorPending:out.missing}), "application/json; charset=utf-8");
      return respond(request, page(out.index, url.searchParams.get("lang") === "en", out.missing), "text/html; charset=utf-8", 200, {
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
      });
    }
    const match = /^\/plugins\/packages\/([a-f0-9]{64})\/([a-z][a-z0-9._-]{2,119})\.island-plugin\.json$/.exec(url.pathname);
    if (match && idPattern.test(match[2])) {
      const {value, metadata} = await env.PLUGINS.getWithMetadata("asset:" + match[1], "stream");
      if (value && metadata?.id === match[2]) {
        if (request.method === "HEAD") await value.cancel();
        return respond(request, value, "application/json", 200, {
        "Cache-Control":"public, max-age=31536000, immutable",
        "Content-Disposition":'attachment; filename="'+match[2]+'.island-plugin.json"',
        "Content-Length": String(metadata.size), ETag:'"'+match[1]+'"',
        });
      }
      if (value) await value.cancel();
    }
    return respond(request, "Not found", "text/plain; charset=utf-8", 404);
  },
};
