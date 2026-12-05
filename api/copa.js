// POST { pw } -> lista da Copa (prévia fechada: só entra quem sabe a senha)
import { createHash } from 'crypto';
import { SONGS, PW_HASH } from './_copa.js';
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  let b = req.body || {};
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  const pw = String(b.pw || '').trim();
  if (!pw || createHash('sha256').update(pw).digest('hex') !== PW_HASH) {
    await new Promise(r => setTimeout(r, 600));            // segura um pouco quem tenta adivinhar
    return res.status(401).json({ error: 'senha' });
  }
  return res.json({ songs: SONGS });
}
