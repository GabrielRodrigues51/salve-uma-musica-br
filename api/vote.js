import { enabled, pipeline, CATS, toCounts } from './_redis.js';
// POST { cat, year, song, prev, chat? } -> registra o voto na música (chave estável: nome-da-musica--artista)
// e tira o voto anterior, se a pessoa trocou de música naquele ano.
// chat (opcional, modo live): { chaveDaMusica: votos } -> soma os votos do chat no histórico do ano (s: site, c: chat)
const KEY = /^[a-z0-9-]{1,80}$/;
const MAX_CHAT = 5000;                     // teto de votos de chat por envio (proteção contra abuso)
function merge(a, b) { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = (o[k] || 0) + v; return o; }
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!enabled) return res.json({ disabled: true });
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const cat = String(b.cat), year = parseInt(b.year, 10), song = String(b.song || ''), prev = b.prev ? String(b.prev) : null;
  if (!CATS.includes(cat) || !(year >= 1950 && year <= 2030) || !KEY.test(song) || (prev && !KEY.test(prev))) return res.status(400).json({ error: 'bad_request' });
  const key = `s:${cat}:${year}`, ckey = `c:${cat}:${year}`;
  // votos do chat: no máximo 10 músicas, números inteiros, total limitado
  let chat = null;
  if (b.chat && typeof b.chat === 'object') {
    const ent = Object.entries(b.chat).filter(([k, v]) => KEY.test(k) && Number.isInteger(v) && v > 0).slice(0, 10);
    const tot = ent.reduce((s, [, v]) => s + v, 0);
    if (ent.length && tot <= MAX_CHAT) chat = ent;
  }
  try {
    if (chat) {                            // um envio de chat por IP + ano a cada 60 s (evita duplicar ao clicar duas vezes)
      const ip = String((req.headers || {})['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim() || 'x';
      const [ok] = await pipeline([['SET', `rl:${ip}:${cat}:${year}`, '1', 'NX', 'EX', '60']]);
      if (ok !== 'OK') chat = null;
    }
    const cmds = [];
    if (prev && prev !== song) cmds.push(['HINCRBY', key, prev, '-1']);
    if (prev !== song) cmds.push(['HINCRBY', key, song, '1']);
    if (chat) for (const [k, v] of chat) cmds.push(['HINCRBY', ckey, k, String(v)]);
    cmds.push(['HGETALL', key], ['HGETALL', ckey]);
    const out = await pipeline(cmds);
    const site = toCounts(out[out.length - 2]), fromChat = toCounts(out[out.length - 1]);
    return res.json({ counts: merge(site, fromChat), site, chat: fromChat });
  } catch (e) { return res.status(500).json({ error: 'db_error' }); }
}
