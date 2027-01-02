const http = require('http');
const { WebSocketServer } = require('ws');

const server = http.createServer((req, res) => res.end('Mini Open City server is running'));
const wss = new WebSocketServer({ server, maxPayload: 32768 });
let nextId = 1;

const num = v => (Number.isFinite(v) ? Math.max(-10000, Math.min(10000, v)) : 0);

wss.on('connection', ws => {
  ws.id = nextId++;
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  ws.on('error', () => {});
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m) return;
    if (m.t === 'join') {
      ws.name = String(m.name || '').trim().slice(0, 16);
      if (ws.name) ws.send(JSON.stringify({ t: 'welcome', id: ws.id }));
    } else if (m.t === 'state' && ws.name) {
      const c = m.car || {};
      ws.state = {
        mode: m.mode === 'driving' ? 'driving' : 'walking',
        x: num(m.x), y: num(m.y), z: num(m.z), r: num(m.r),
        car: { x: num(c.x), z: num(c.z), r: num(c.r), s: num(c.s), used: !!c.used, color: (c.color >>> 0) & 0xffffff,
               type: [1, 2].includes(c.type) ? c.type : 0, // 0 Ostara, 1 GT, 2 SV
               seat: [1, 2, 3].includes(c.seat) ? c.seat : 0 }
      };
    } else if (m.t === 'voice' && ws.name) {
      ws.voice = !!m.on;
    } else if (m.t === 'rtc' && ws.name && ws.voice && m.data && typeof m.data === 'object') {
      // voice chat: pass call setup to one player. The audio itself goes directly between players.
      for (const c of wss.clients) {
        if (c.id === m.to && c.name && c.voice && c.readyState === 1 && c.bufferedAmount < 65536) {
          c.send(JSON.stringify({ t: 'rtc', from: ws.id, data: m.data }));
        }
      }
    } else if (m.t === 'chat' && ws.name) {
      // chat: sent once to everyone, including the sender
      const text = String(m.m || '').trim().slice(0, 200);
      if (!text) return;
      const out = JSON.stringify({ t: 'chat', id: ws.id, name: ws.name, m: text });
      for (const c of wss.clients) if (c.name && c.readyState === 1 && c.bufferedAmount < 65536) c.send(out);
    }
  });
});

// Broadcast the single shared world at about 15 Hz
setInterval(() => {
  const joined = [...wss.clients].filter(c => c.name && c.readyState === 1);
  const msg = JSON.stringify({ t: 's', p: joined.map(c => ({ id: c.id, name: c.name, voice: !!c.voice, state: c.state })) });
  for (const c of joined) if (c.bufferedAmount < 65536) c.send(msg);
}, 66);

// Drop dead connections (closed sockets leave wss.clients on their own)
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 15000);

server.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('Listening'));
