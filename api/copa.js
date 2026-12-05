// Lista da Copa do Mundo das Músicas 2026 (liberada para todos)
import { SONGS } from './_copa.js';
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 's-maxage=300');
  return res.json({ songs: SONGS });
}
