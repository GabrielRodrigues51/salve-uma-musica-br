// Copa do Mundo das Músicas 2026
// GET               -> lista das 128 músicas
// GET ?ranking=1    -> placar geral de todos os jogos (vitórias, confrontos, fases, votos do chat)
// POST {gid,n,w,l,va,vb} -> registra um confronto decidido (w venceu l na rodada de n músicas; va/vb = votos do chat de cada uma)
import { SONGS } from './_copa.js';
import { enabled, pipeline, toCounts } from './_redis.js';
const slug = s => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const KEYS = SONGS.map(s => (slug(s.t).slice(0, 40) + '--' + slug(s.a).slice(0, 30)));
const P = 'cp26:';
const ROUNDS = [128, 64, 32, 16, 8, 4, 2];
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
export default async function handler(req, res) {
  if (req.method === 'POST') {
    if (!enabled) return res.json({ disabled: true });
    let b = req.body || {};
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
    const gid = String(b.gid || ''), n = b.n, w = b.w, l = b.l, va = b.va || 0, vb = b.vb || 0;
    if (!/^[a-z0-9]{8,24}$/.test(gid) || !ROUNDS.includes(n) || !int(w, 0, SONGS.length - 1) || !int(l, 0, SONGS.length - 1) || w === l
      || !int(va, 0, 5000) || !int(vb, 0, 5000)) return res.status(400).json({ error: 'bad_request' });
    const ip = String((req.headers || {})['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim() || 'x';
    try {
      // cada confronto de cada jogo conta uma vez só; e no máximo 200 confrontos por minuto por IP
      const [first, rate] = await pipeline([['SET', `${P}g:${gid}:${n}:${Math.min(w, l)}:${Math.max(w, l)}`, '1', 'NX', 'EX', '172800'], ['INCR', `${P}rl:${ip}`], ['EXPIRE', `${P}rl:${ip}`, '60']]);
      if (first !== 'OK' || rate > 200) return res.json({ ok: false });
      const kw = KEYS[w], kl = KEYS[l], cmds = [['HINCRBY', P + 'w', kw, '1'], ['HINCRBY', P + 'd', kw, '1'], ['HINCRBY', P + 'd', kl, '1']];
      if (n === 16) cmds.push(['HINCRBY', P + 'q', kw, '1']);   // venceu as oitavas: chegou às quartas
      if (n === 8) cmds.push(['HINCRBY', P + 's', kw, '1']);    // venceu as quartas: chegou à semifinal
      if (n === 4) cmds.push(['HINCRBY', P + 'f', kw, '1']);    // venceu a semifinal: chegou à final
      if (n === 2) cmds.push(['HINCRBY', P + 'c', kw, '1'], ['INCR', P + 'games']);   // campeã
      if (va > 0) cmds.push(['HINCRBY', P + 'v', kw, String(va)]);   // votos do chat da vencedora
      if (vb > 0) cmds.push(['HINCRBY', P + 'v', kl, String(vb)]);   // votos do chat da outra
      await pipeline(cmds);
      return res.json({ ok: true });
    } catch { return res.status(500).json({ error: 'db_error' }); }
  }
  if (req.query && req.query.ranking) {
    res.setHeader('Cache-Control', 's-maxage=20');
    if (!enabled) return res.json({ disabled: true });
    try {
      const H = ['w', 'd', 'q', 's', 'f', 'c', 'v'];
      const out = await pipeline([...H.map(h => ['HGETALL', P + h]), ['GET', P + 'games']]);
      const m = {}; H.forEach((h, i) => { m[h] = toCounts(out[i]); });
      const rows = KEYS.map((k, i) => [i, ...H.map(h => m[h][k] || 0)]);   // [índice, vitórias, confrontos, quartas, semis, finais, títulos, votos]
      return res.json({ rows, games: +out[H.length] || 0 });
    } catch { return res.status(500).json({ error: 'db_error' }); }
  }
  res.setHeader('Cache-Control', 's-maxage=300');
  return res.json({ songs: SONGS });
}
