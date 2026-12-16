// Only the Electron main process has the loopback credential. No generic RPC or text input.
const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');
const events = new Map([
  ['hydration.due', ['drinking', 'drink', 'nod']], ['hydration.completed', ['idle', 'idle', 'happy']],
  ['timer.started', ['idle', 'idle', 'determined']], ['timer.completed', ['idle', 'alert', 'wave']],
  ['ai.waiting_approval', ['waiting_approval', 'alert', 'thinking']], ['ai.completed', ['idle', 'idle', 'happy']],
  ['power.low_battery', ['low_battery', 'sleep', 'sleepy']], ['pet.sleep', ['sleepy', 'sleep', 'sleep']],
]);
const port = v => /^\d+$/.test(v) && +v > 1023 && +v <= 65535;
const finite = v => Number.isFinite(v) && Math.abs(v) <= 100000;
function config(env) {
  const { ISLAND_BRIDGE_TOKEN: token, ISLAND_BRIDGE_PORT: callback, COOPANION_ISLAND_PORT: control } = env;
  if (!/^[a-f0-9]{64}$/.test(token) || !port(callback) || !port(control) || +control === +callback) return null;
  return { token, callback: +callback, control: +control };
}
function parse(path, msg) {
  if (!msg || Array.isArray(msg) || typeof msg !== 'object') return;
  if (path === '/island/dress' && Object.keys(msg).length === 0) return { type: 'dress' };
  if (path === '/island/settings' && Object.keys(msg).length === 0) return { type: 'settings' };
  if (path === '/island/dock') return { type: 'dock' };
  if (path === '/island/event') {
    const a = events.get(msg.event);
    if (msg.source !== 'dynamic-island' || !a || !['low', 'medium', 'high'].includes(msg.motion)) return;
    return { type: 'event', state: a[0], word: a[1], fallback: a[2], motion: msg.motion };
  }
  const { x, y, width, height } = msg.islandRect ?? {};
  if (![x, y, width, height].every(finite) || width <= 0 || height <= 0 || width > 9000 || height > 9000) return;
  const rect = { x, y, width, height };
  if (path === '/island/bounds') return { type: 'bounds', rect };
  const { vx, vy } = msg.impulse ?? {};
  if (path === '/island/release' && [vx, vy].every(v => finite(v) && Math.abs(v) <= 1800)) return { type: 'release', rect, vx, vy };
}
function listen({ token, callback, control }, dispatch) {
  const host = '127.0.0.1';
  const server = http.createServer({ requestTimeout: 3000, headersTimeout: 2000, maxHeaderSize: 4096 }, (req, res) => {
    const end = code => { res.writeHead(code, { Connection: 'close' }); res.end(); };
    const key = Buffer.from(req.headers['x-island-token'] ?? '');
    if (req.method !== 'POST' || req.headers.host !== host + ':' + control || req.headers.origin ||
        key.length !== 64 || !timingSafeEqual(key, Buffer.from(token))) return end(403);
    if (!/^\d+$/.test(req.headers['content-length']) || Number(req.headers['content-length']) > 4096) return end(413);
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', s => { raw += s; });
    req.on('end', () => {
      try {
        const cmd = parse(req.url, JSON.parse(raw));
        end(!cmd ? 400 : dispatch(cmd) ? 204 : 503);
      } catch { end(400); }
    });
  });
  server.maxConnections = 8;
  server.setTimeout(3000);
  function notify(path, data, done = () => {}) {
    const body = JSON.stringify(data);
    let closed = false;
    const finish = ok => { if (!closed) { closed = true; done(ok); } };
    const r = http.request({ host, port: callback, path: '/pet/' + path, method: 'POST', agent: false,
      headers: { 'X-Island-Token': token, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
    res => { res.resume(); finish(res.statusCode === 204); });
    r.setTimeout(1400, () => r.destroy());
    r.on('error', () => finish(false));
    r.end(body);
  }
  return { server, notify, start: () => server.listen(control, host) };
}
module.exports = { config, parse, listen };
