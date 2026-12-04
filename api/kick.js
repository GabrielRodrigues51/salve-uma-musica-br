// Modo live: ponte entre o chat da Kick e o site.
// GET /api/kick?c=canal          → {slug, name, room, live}   (descobre o chatroom do canal)
// GET /api/kick?room=123         → fluxo de eventos (SSE) só com os votos numéricos do chat
// O chat da Kick só aceita conexões vindas do próprio site deles, então quem conecta é esta função.
export const config = { maxDuration: 60 };

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const WS_URL = 'wss://realtime.us-east-1.platform.kick.com/connection/websocket';
const STREAM_MS = 55000;
const VOTE = /^#?\s*(10|[1-9])\s*$/;

async function channel(slug) {
  const r = await fetch(`https://kick.com/api/v2/channels/${slug}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('kick ' + r.status);
  const d = await r.json();
  if (!d || !d.chatroom) return null;
  return { slug: d.slug, name: (d.user && d.user.username) || d.slug, room: d.chatroom.id, live: !!d.livestream };
}

import { enabled as redisOn, pipeline } from './_redis.js';
const BROWSER = {
  'User-Agent': UA, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
  'Content-Type': 'application/json', 'x-app-platform': 'web', Origin: 'https://kick.com', Referer: 'https://kick.com/',
  'sec-ch-ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-site',
};
let memTok = null;                         // token reaproveitado: a Kick bloqueia quando pedimos token demais
async function fetchToken(log) {
  const body = JSON.stringify({ client_id: 'sum' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) });
  const tries = [BROWSER, { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json', 'x-app-platform': 'web' }];
  for (const headers of tries) {
    try {
      const r = await fetch('https://web.kick.com/api/v1/realtime/auth/connection', { method: 'POST', headers, body });
      const txt = await r.text();
      if (log) log.push({ status: r.status, body: txt.slice(0, 160) });
      if (r.ok) { const t = JSON.parse(txt)?.data?.token; if (t) return t; }
    } catch (e) { if (log) log.push({ error: String(e.message || e) }); }
  }
  throw new Error('token ' + (log && log.length ? (log[log.length - 1].status || 'erro') : 'erro'));
}
async function token(log) {
  const now = Date.now();
  if (memTok && memTok.exp > now) return memTok.t;
  if (redisOn) { try { const [t] = await pipeline([['GET', 'kick:tok']]); if (t) { memTok = { t, exp: now + 60000 }; return t; } } catch {} }
  const t = await fetchToken(log);
  memTok = { t, exp: now + 30 * 60000 };
  if (redisOn) { try { await pipeline([['SET', 'kick:tok', t, 'EX', '2100']]); } catch {} }
  return t;
}

export default async function handler(req, res) {
  const q = req.query || {};
  if (q.c !== undefined) {
    const slug = String(q.c).trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,30}$/.test(slug)) return res.status(400).json({ error: 'canal inválido' });
    try {
      const c = await channel(slug);
      if (!c) return res.status(404).json({ error: 'canal não encontrado' });
      res.setHeader('Cache-Control', 's-maxage=300');
      return res.status(200).json(c);
    } catch (e) { return res.status(502).json({ error: String(e.message || e) }); }
  }

  if (q.diag !== undefined) {               // diagnóstico: /api/kick?diag=1
    const log = []; let ok = false;
    try { await fetchToken(log); ok = true; } catch {}
    return res.status(200).json({ ok, log, node: process.version, ws: typeof WebSocket !== 'undefined' });
  }
  const room = String(q.room || '');
  if (!/^\d{1,12}$/.test(room)) return res.status(400).json({ error: 'room inválido' });
  if (typeof WebSocket === 'undefined') return res.status(500).json({ error: 'Node sem WebSocket (use Node 22 ou mais novo)' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (ev, data) => { try { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch {} };
  res.write('retry: 4000\n\n');

  let ws = null, finished = false;
  const finish = () => {
    if (finished) return; finished = true;
    clearTimeout(stop); clearInterval(beat);
    try { ws && ws.close(); } catch {}
    try { res.end(); } catch {}
  };
  const stop = setTimeout(() => { send('end', {}); finish(); }, STREAM_MS);
  const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 15000);
  req.on && req.on('close', finish);

  try {
    const tok = await token();
    ws = new WebSocket(WS_URL, { headers: { Origin: 'https://kick.com', 'User-Agent': UA } });
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, connect: { token: tok, name: 'js' } }) + '\n' +
      JSON.stringify({ id: 2, subscribe: { channel: `chatrooms.${room}.v2` } }));
    ws.onmessage = e => {
      for (const line of String(e.data).split('\n')) {
        if (!line.trim()) continue;
        if (line === '{}') { try { ws.send('{}'); } catch {} continue; }   // ping do servidor
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.id === 2) { m.error ? (send('fail', { error: 'subscribe' }), finish()) : send('ok', { room }); continue; }
        if (m.id === 1 && m.error) { memTok = null; if (redisOn) pipeline([['DEL', 'kick:tok']]).catch(() => {}); send('fail', { error: 'connect' }); finish(); continue; }
        const pub = m.push && m.push.pub && m.push.pub.data;
        if (!pub) continue;
        let ev = pub; if (typeof ev === 'string') { try { ev = JSON.parse(ev); } catch { continue; } }
        if (!ev || !String(ev.event || '').includes('ChatMessageEvent')) continue;
        let d = ev.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { continue; } }
        const v = VOTE.exec(String(d && d.content || ''));
        const u = d && d.sender && (d.sender.username || d.sender.slug);
        if (v && u) send('v', { id: d.id, u: String(u).toLowerCase(), n: +v[1] });
      }
    };
    ws.onerror = () => { memTok = null; send('fail', { error: 'ws' }); finish(); };
    ws.onclose = () => finish();
  } catch (e) {
    send('fail', { error: String(e.message || e) });
    finish();
  }
}
