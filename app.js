// Salve Uma Música — v2
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const CLIP_AUTO = 5, CLIP_FULL = 20;           // segundos: trecho automático e trecho ao clicar no play
let CATS = [], CAT = null, YEARS = [], yi = 0, prog = null;
let seq = 0;                                     // token da sequência automática (muda para cancelar)
let clip = null;                                 // {card, timer, raf}
let lastVote = null;
const trackCache = {};

// ---------- armazenamento local ----------
const ls = {
  get(k, d) { try { const v = localStorage.getItem('sum_' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sum_' + k, JSON.stringify(v)); } catch {} },
};
const settings = ls.get('settings', { fast: false, muted: false, cat: 'all' });
const saveSettings = () => ls.set('settings', settings);
function loadProg(id) {
  const c = CATS.find(x => x.id === id), raw = ls.get('prog_' + id, { picks: {} }), picks = {};
  for (const [y, v] of Object.entries(raw.picks || {})) {
    const L = c.years[y]; if (!L) continue;
    const i = typeof v === 'number' ? v : L.findIndex(s => s.k === v);
    if (i >= 0 && i < L.length) picks[y] = i;
  }
  return { picks };
}
function saveProg() {
  const keys = {}; for (const [y, i] of Object.entries(prog.picks)) keys[y] = CAT.years[y][i].k;
  ls.set('prog_' + CAT.id, { picks: keys });
}
const byIndex = (y, c) => { const o = {}; CAT.years[y].forEach((s, i) => { o[i] = Math.max(0, (c || {})[s.k] || 0); }); return o; };

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2400);
}
function show(id) {
  $$('.screen').forEach(s => s.classList.toggle('hidden', s.id !== id));
  document.body.classList.toggle('on-home', id === 'scrHome');
  document.body.classList.toggle('gringo', MODE === 'intl');   // fundo gringo no Internacional
  window.scrollTo(0, 0);
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Deezer (via /api/track) ----------
let active = 0; const queue = [];
function limited(fn) {                            // no máximo 4 buscas ao mesmo tempo (limite do Deezer)
  return new Promise(res => {
    const run = () => { active++; fn().then(res, () => res(null)).finally(() => { active--; queue.length && queue.shift()(); }); };
    active < 4 ? run() : queue.push(run);
  });
}
// o link do trecho expira em ~15 min: guarda no máximo 8 min e, se falhar, busca de novo
const FRESH_MS = 8 * 60 * 1000;
function track(song, force = false) {
  const key = song.id || song.t + '|' + song.a;
  const c = trackCache[key];
  if (force || !c || Date.now() - c.at > FRESH_MS) {
    const q = encodeURIComponent(`${song.t} ${song.a}`);
    const url = (song.id ? `/api/track?id=${song.id}&q=${q}` : `/api/track?q=${q}`) + (force ? `&r=${Date.now()}` : '');
    trackCache[key] = { at: Date.now(), p: limited(() => fetch(url).then(r => r.ok ? r.json() : null).catch(() => null)) };
  }
  return trackCache[key].p;
}

// ---------- áudio ----------
const players = {};
// um player por trecho; já posiciona no ponto do refrão para o navegador carregar a partir dali
function playerFor(url, from = 0) {
  let a = players[url];
  if (!a) {
    a = new Audio(); a.preload = 'auto'; a.__from = from;
    a.addEventListener('loadedmetadata', () => { try { a.currentTime = a.__from; } catch {} }, { once: true });
    a.src = url; a.load(); players[url] = a;
  }
  return a;
}
// espera ter áudio suficiente no ponto de início (evita a "picotada" logo depois que começa)
function whenReady(a, ms = 3000) {
  return new Promise(res => {
    if (a.readyState >= 4 && !a.seeking) return res();
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); a.removeEventListener('canplaythrough', done); a.removeEventListener('seeked', chk); res(); }
    function chk() { if (a.readyState >= 4) done(); }
    a.addEventListener('canplaythrough', done); a.addEventListener('seeked', chk);
  });
}
function prefetch(song) { if (song) track(song).then(d => { if (d && d.preview) playerFor(d.preview, song.o || 0); }); }
function stopClip() {
  if (!clip) return;
  clearTimeout(clip.timer); clearTimeout(clip.guard); cancelAnimationFrame(clip.raf);
  if (clip.a) { clip.a.pause(); clip.a.onplaying = null; }
  clip.card.classList.remove('playing');
  clip.card.querySelector('.play').textContent = '▶';
  clip.card.querySelector('.prog').style.width = '0';
  const done = clip.resolve; clip = null; done && done();
}
function playClip(card, song, secs, from = 0, retry = true) {
  stopClip();
  return new Promise(async resolve => {
    const d = await track(song, !retry);
    if (!d || !d.preview) { resolve(false); return; }
    const a = playerFor(d.preview, from);
    clip = { card, a, resolve: () => resolve(true) };
    card.classList.add('playing');
    card.querySelector('.play').textContent = '❚❚';
    a.pause(); a.muted = settings.muted; a.volume = 0;
    a.__from = from;
    const seek = () => { if (Math.abs(a.currentTime - from) > 0.25) { try { a.currentTime = from; } catch {} } };
    if (a.readyState >= 1) seek(); else a.addEventListener('loadedmetadata', seek, { once: true });
    const bar = card.querySelector('.prog');
    const start = () => {                               // só começa a contar quando o som sai de fato
      if (!clip || clip.a !== a || clip.t0) return;
      clearTimeout(clip.guard);
      clip.t0 = performance.now();
      const tick = () => {
        if (!clip || clip.a !== a) return;
        const el = (performance.now() - clip.t0) / 1000;
        bar.style.width = Math.min(100, 100 * el / secs) + '%';
        a.volume = Math.max(0, Math.min(1, el / 0.25, (secs - el) / 0.5));  // entra suave e sai suave
        clip.raf = requestAnimationFrame(tick);
      };
      tick();
      clip.timer = setTimeout(stopClip, secs * 1000);
    };
    a.onplaying = start;
    a.onended = stopClip;
    a.onerror = () => {                                 // link vencido/bloqueado: pega um link novo e tenta 1 vez
      if (!clip || clip.a !== a || clip.t0) return;
      delete players[d.preview];
      const done = clip.resolve; clearTimeout(clip.guard); clip.resolve = null; stopClip();
      if (retry) playClip(card, song, secs, from, false).then(done); else done && done();
    };
    clip.guard = setTimeout(stopClip, 9000);           // se não carregar em 9 s, segue para a próxima
    if (a.error) { a.onerror(); return; }              // o pré-carregamento já tinha falhado
    const go = async () => { await whenReady(a); if (!clip || clip.a !== a) return; a.play().then(() => { if (!a.paused && a.readyState >= 3) start(); }).catch(() => {}); };
    if (a.readyState >= 1) go(); else a.addEventListener('loadedmetadata', go, { once: true });
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- modo live (chat da Kick vota de 1 a 10) — vários canais ao mesmo tempo ----------
const MAX_LIVES = 8;
let LIVES = ls.get('lives', null) || (ls.get('live', null) ? [ls.get('live', null)] : []);   // [{slug, name, room}]
let LIVE = null;                                 // resumo dos canais conectados (null = modo live desligado)
function syncLive() {
  LIVES = LIVES.filter(c => c && c.slug).slice(0, MAX_LIVES);
  LIVE = LIVES.length ? { slug: LIVES[0].slug, name: LIVES.map(c => c.name).join(' + '), room: LIVES.every(c => c.room === 'teste') ? 'teste' : LIVES[0].room, n: LIVES.length } : null;
  ls.set('lives', LIVES); ls.set('live', LIVE);
}
syncLive();
const lv = { open: false, votes: new Map(), es: [], rot: null, sim: [], seen: new Set(), state: '', st: {} };
function liveCounts(realOnly) {                  // {índice: votos} somando todos os chats (realOnly: sem os canais de teste)
  const test = new Set(LIVES.filter(c => c.room === 'teste').map(c => c.slug));
  const c = {}; for (const [k, n] of lv.votes) { if (realOnly && test.has(k.split('|')[0])) continue; c[n - 1] = (c[n - 1] || 0) + 1; } return c;
}
function liveByChat() {                          // {canal: {índice: votos}}
  const o = {}; for (const [k, n] of lv.votes) { const ch = k.split('|')[0]; (o[ch] = o[ch] || {})[n - 1] = ((o[ch] || {})[n - 1] || 0) + 1; } return o;
}
function liveBadge() {
  const b = $('#liveBadge'); if (!b) return;
  b.classList.toggle('hidden', !LIVE || !lv.open);
  if (!LIVE) return;
  const n = lv.votes.size, err = LIVES.filter(c => lv.st[c.slug] === 'err').length;
  b.innerHTML = `<i class="dot ${err ? 'err' : lv.state}"></i>${esc(LIVES.length > 1 ? LIVES.length + ' chats' : LIVE.name)} · ${err ? err + (err === 1 ? ' chat desconectado · ' : ' chats desconectados · ') : ''}${n === 1 ? '1 voto' : n + ' votos'}`;
}
function liveVote(id, u, n, ch) {
  ch = ch || (LIVES[0] && LIVES[0].slug) || '';
  if (id) { if (lv.seen.has(id)) return; lv.seen.add(id); if (lv.seen.size > 5000) lv.seen.clear(); }
  if (window.copaVote && window.copaVote(null, u, n, ch)) return;   // na Copa, o chat vota 1 ou 2 no confronto
  if (!lv.open || !(n >= 1 && n <= 10)) return;
  const k = ch + '|' + u;
  lv.votes.delete(k); lv.votes.set(k, n);        // vale o último número de cada pessoa (em cada chat)
  liveBadge(); liveMeters();
}
let meterRaf = 0;
function liveMeters() {                          // porcentagem do chat ao vivo embaixo de cada música
  if (meterRaf) return;
  meterRaf = requestAnimationFrame(() => {
    meterRaf = 0;
    const c = liveCounts(), tot = lv.votes.size, best = Math.max(0, ...Object.values(c));
    $$('#grid .card').forEach((card, i) => {
      const m = card.querySelector('.meter'); if (!m) return;
      const n = c[i] || 0, p = tot ? 100 * n / tot : 0;
      m.querySelector('.fill').style.width = p.toFixed(1) + '%';
      m.querySelector('.mv').textContent = n === 1 ? '1 voto' : n + ' votos';
      m.querySelector('.mp').textContent = fmtPct(p);
      m.classList.toggle('lead', n > 0 && n === best);
    });
  });
}
function liveES(ch) {
  const es = new EventSource(`/api/kick?room=${ch.room}`);
  es.addEventListener('ok', () => { lv.st[ch.slug] = 'on'; lv.state = 'on'; liveBadge(); window.copaChats && window.copaChats(); });
  es.addEventListener('v', e => { try { const d = JSON.parse(e.data); liveVote(d.id, d.u, d.n, ch.slug); } catch {} });
  es.addEventListener('fail', () => { lv.st[ch.slug] = 'err'; liveBadge(); window.copaChats && window.copaChats(); });
  es.addEventListener('end', () => es.close());
  return es;
}
function liveSim(ch) {                           // canal "teste": um chat de mentira
  const fav = [1 + Math.floor(Math.random() * 10), 1 + Math.floor(Math.random() * 10)];
  const names = Array.from({ length: 45 }, (_, i) => 'viewer' + (i + 1));
  lv.st[ch.slug] = 'on'; lv.state = 'on';
  const bias = Math.random();
  lv.sim.push(setInterval(() => {
    const u = names[Math.floor(Math.random() * names.length)];
    const r = Math.random(), n = (window.copaSim && window.copaSim(bias)) || (r < .35 ? fav[0] : r < .55 ? fav[1] : 1 + Math.floor(Math.random() * 10));
    liveVote(null, u, n, ch.slug);
  }, 300 + Math.random() * 300));
}
function liveStart() {                           // abre a votação (conecta todos os chats)
  liveStop(); if (!LIVE) return;
  lv.open = true; lv.votes = new Map(); lv.state = ''; lv.st = {};
  for (const ch of LIVES) {
    if (ch.room === 'teste') liveSim(ch);
    else lv.es.push({ ch, es: liveES(ch) });
  }
  if (lv.es.length) lv.rot = setInterval(() => { // cada conexão dura ~55 s: abre a próxima antes da anterior fechar
    lv.es = lv.es.map(({ ch, es }) => { setTimeout(() => es.close(), 8000); return { ch, es: liveES(ch) }; });
  }, 48000);
  liveBadge();
}
function liveStop() {                            // fecha a votação (o streamer salvou ou saiu)
  lv.open = false; clearInterval(lv.rot); lv.rot = null; lv.sim.forEach(clearInterval); lv.sim = [];
  lv.es.forEach(e => e.es.close()); lv.es = []; liveBadge();
}
function liveOn() { return lv.es.length > 0 || lv.sim.length > 0; }
async function liveLookup(slug) {
  if (/^teste\d?$/.test(slug)) return { slug, name: slug === 'teste' ? 'canal teste' : 'canal teste ' + slug.slice(5), room: 'teste' };
  try {                                          // direto na Kick (pelo navegador)...
    const r = await fetch(`https://kick.com/api/v2/channels/${slug}`, { headers: { Accept: 'application/json' } });
    if (r.status === 404) return null;
    const d = await r.json();
    if (d && d.chatroom) return { slug: d.slug, name: (d.user && d.user.username) || d.slug, room: String(d.chatroom.id) };
  } catch {}
  const r = await fetch(`/api/kick?c=${encodeURIComponent(slug)}`);   // ...ou pelo servidor do site
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('lookup');
  const d = await r.json(); return { slug: d.slug, name: d.name, room: String(d.room) };
}
function liveTest(ch) {                          // confere se o chat abre de verdade
  if (ch.room === 'teste') return Promise.resolve(true);
  return new Promise(res => {
    const es = new EventSource(`/api/kick?room=${ch.room}`);
    const end = ok => { clearTimeout(t); es.close(); res(ok); };
    const t = setTimeout(() => end(false), 12000);
    es.addEventListener('ok', () => end(true));
    es.addEventListener('fail', () => end(false));
  });
}
function livePanel() {
  const box = $('#livePanel'), on = !!LIVE;
  $('#liveOff').classList.toggle('hidden', on);
  $('#liveOn').classList.toggle('hidden', !on);
  $('#liveToggle').classList.toggle('on', on);
  $('#liveToggle').innerHTML = `<i class="dot ${on ? 'on' : ''}"></i><i class="kick" aria-label="Kick"></i>Modo live${on ? ': ' + esc(LIVES.length > 1 ? LIVES.length + ' chats' : LIVE.name) : ''}`;
  $('#liveList').innerHTML = LIVES.map(c => `<li><i class="kick" aria-label="Kick"></i><b>${esc(c.name)}</b><button class="live-rm" data-s="${esc(c.slug)}" aria-label="Tirar ${esc(c.name)}">✕</button></li>`).join('');
  $$('#liveList .live-rm').forEach(b => b.onclick = () => { LIVES = LIVES.filter(c => c.slug !== b.dataset.s); const wasOn = liveOn(); syncLive(); livePanel(); if (wasOn) { liveStop(); if (LIVE) liveStart(); } window.copaChats && window.copaChats(); if (!LIVE) home(); });
  // o formulário fica no bloco que estiver aparecendo
  (on ? $('#liveAddWrap') : $('#liveOffForm')).appendChild($('#liveForm'));
  (on ? $('#liveAddWrap') : $('#liveOffForm')).appendChild($('#liveMsg'));
  $('#liveForm button').textContent = on ? '+ Adicionar outro chat' : 'Conectar ao chat';
  $('#liveForm').classList.toggle('hidden', LIVES.length >= MAX_LIVES);
  box.dataset.ready = 1;
}
$('#liveToggle').onclick = () => $('#livePanel').classList.add('open');
$('#liveClose').onclick = () => $('#livePanel').classList.remove('open');
$('#livePanel').onclick = e => { if (e.target.id === 'livePanel') $('#livePanel').classList.remove('open'); };
$('#liveForm').onsubmit = async e => {
  e.preventDefault();
  const slug = $('#liveInput').value.trim().toLowerCase().replace(/^.*kick\.com\//, '').replace(/[/?#].*$/, '').replace(/^@/, '');
  const msg = $('#liveMsg'), btn = $('#liveForm button');
  if (!/^[a-z0-9_-]{2,30}$/.test(slug)) { msg.textContent = 'Digite o nome do canal (ex.: gaules).'; return; }
  if (LIVES.some(c => c.slug === slug)) { msg.textContent = 'Esse chat já está conectado.'; return; }
  btn.disabled = true; msg.textContent = 'Procurando o canal...';
  try {
    const ch = await liveLookup(slug);
    if (!ch) { msg.textContent = 'Canal não encontrado na Kick.'; return; }
    if (LIVES.some(c => c.slug === ch.slug)) { msg.textContent = 'Esse chat já está conectado.'; return; }
    msg.textContent = 'Conectando ao chat...';
    if (!(await liveTest(ch))) { msg.textContent = 'Achei o canal, mas não consegui abrir o chat. Tente de novo em instantes.'; return; }
    const first = !LIVE, wasOn = liveOn();
    LIVES.push(ch); syncLive(); msg.textContent = ''; $('#liveInput').value = '';
    livePanel();
    if (wasOn) { liveStop(); liveStart(); }       // já estava em jogo: reconecta com o chat novo junto
    window.copaChats && window.copaChats();
    if (first && !window.copaActive?.()) home();
    $('#livePanel').classList.add('open');
    msg.textContent = `${ch.name} conectado. Quer juntar outra live? Digite o canal e adicione. Se não, é só fechar.`;
  } catch { msg.textContent = 'Não consegui falar com a Kick agora. Tente de novo.'; }
  finally { btn.disabled = false; }
};
$('#liveOffBtn').onclick = () => { liveStop(); LIVES = []; syncLive(); livePanel(); window.copaChats && window.copaChats(); if (!window.copaActive?.()) home(); };

// ---------- apoie o projeto (pix) ----------
$('#donateBtn').onclick = () => $('#donate').classList.remove('hidden');
$('#donateClose').onclick = () => $('#donate').classList.add('hidden');
$('#donate').onclick = e => { if (e.target.id === 'donate') $('#donate').classList.add('hidden'); };
$('#pixCopy').onclick = async () => {
  const code = $('#pixCopy').dataset.pix;
  try { await navigator.clipboard.writeText(code); }
  catch { const t = document.createElement('textarea'); t.value = code; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
  toast('Código Pix copiado! Cole na área Pix do seu banco.');
};

// ---------- novidades bloqueadas (em breve) ----------
const LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><rect x="4.5" y="10" width="15" height="11" rx="2.5" fill="currentColor"/></svg>';
const SOON = {
  copa: { t: 'Copa do Mundo das Músicas 2026', tag: 'Em breve', p: ['As 128 músicas que marcaram 2026, brasileiras e gringas, num mata-mata com o clipe de cada uma. Uma contra a outra, rodada por rodada, até a grande final.', 'No Modo live, o chat vota em cada confronto.'] },
  intl: { t: 'Salve Uma Música Gringa', tag: 'Em produção', p: ['Este gênero ainda está sendo montado: dez músicas por ano, e você salva uma.', 'Hip Hop / Rap e Rock já estão liberados. Os outros gêneros abrem aqui assim que ficarem prontos.'] },
};
function openSoon(s, title) {
  $('#cupTitle').textContent = title || s.t;
  $('#cupTag').textContent = s.tag;
  $('#cupTag').classList.toggle('prod', s.tag === 'Em produção');
  $('#cupText').innerHTML = s.p.map(x => `<p>${esc(x)}</p>`).join('');
  $('#cup').classList.remove('copas'); $('#cup').classList.remove('hidden');
}
function openCopas() {                          // Copas anteriores: todos os anos com cadeado (em breve)
  $('#cupTitle').textContent = 'Copas anteriores';
  $('#cupTag').textContent = 'Em breve'; $('#cupTag').classList.remove('prod');
  const dec = []; for (let d = 2020; d >= 1970; d -= 10) dec.push(d);
  $('#cupText').innerHTML = '<p>A Copa do Mundo das Músicas de cada ano: as músicas que marcaram o ano, brasileiras e gringas, em mata-mata com o clipe de cada uma. Os anos vão abrindo aos poucos.</p>' +
    dec.map(d => `<div class="cp-dec"><div class="cp-dt">Anos ${String(d).slice(2)}</div><div class="cp-grid">${
      Array.from({ length: 10 }, (_, i) => d + 9 - i).filter(y => y <= 2025).map(y => `<div class="cp-y">${LOCK}<b>${y}</b><span>Em breve</span></div>`).join('')}</div></div>`).join('');
  $('#cup').classList.add('copas'); $('#cup').classList.remove('hidden');
}
// ---------- abas do portal ----------
let MODE = null;                                 // null = entrada do portal; 'brasil' | 'intl'
const ICON = {
  brasil: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M12 5.5a6.5 6.5 0 0 1 6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".6"/></svg>',
  intl: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M2.5 12h19M12 2.5c3 3.2 3 15.8 0 19M12 2.5c-3 3.2-3 15.8 0 19" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  copa: '<svg viewBox="0 0 24 24"><path d="M7 3h10v5a5 5 0 0 1-10 0z" fill="currentColor"/><path d="M7 5H4v1.5A3.5 3.5 0 0 0 7.5 10M17 5h3v1.5A3.5 3.5 0 0 1 16.5 10" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 13v4M8 21h8l-1-4H9z" fill="currentColor"/></svg>',
  albuns: '<svg viewBox="0 0 24 24"><rect x="2.5" y="5" width="14" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9.5" cy="12" r="3" fill="currentColor"/><path d="M19 6.5v11M21.5 8v8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};
const MODES = [
  { id: 'brasil', t: 'Brasil', st: '', d: 'Salve Uma Música: 6 gêneros brasileiros, de 1980 a 2025. Dez músicas por ano, você salva uma. Jogue sozinho ou com o chat da sua live.' },
  { id: 'intl', t: 'Internacional', st: '', d: 'Os hits gringos, gênero por gênero. Hip Hop / Rap (1980 a 2026) e Rock (1965 a 2026) já estão liberados. Pop, eletrônica, country e latina chegam em breve.' },
  { id: 'copa', t: 'Copa do Mundo das Músicas 2026', st: '', d: 'As 128 músicas de 2026 em mata-mata, com o clipe de cada uma, até a grande final. O chat vota em cada confronto.' },
  { id: 'copas', t: 'Copas anteriores', st: 'Em breve', lock: true, d: 'A Copa do Mundo das Músicas de cada ano, de 1970 a 2025: as músicas que marcaram o ano, em mata-mata, com o clipe de cada uma.' },
];
const INTL = ['Pop', 'Hip Hop / Rap', 'Rock', 'Eletrônica', 'Country', 'Latina'];   // gêneros com categoria no catálogo (g: 'intl') ficam liberados
const grp = c => (c && c.g === 'intl') ? 'intl' : 'brasil';
const catsOf = m => CATS.filter(c => grp(c) === m);
function modeCat(m) {                             // última categoria usada em cada aba (Brasil e Internacional guardam separado)
  const L = catsOf(m), id = m === 'intl' ? settings.icat : settings.cat;
  return L.find(c => c.id === id) || L[0];
}
function nav(url, push) {                       // histórico do navegador: o botão voltar anda pelas telas do site
  const cur = location.pathname + location.hash;
  if (url === cur) return;
  push ? history.pushState(null, '', url) : history.replaceState(null, '', url);
}
function pickMode(id) {
  if (id === 'copa' && window.copaGate) return window.copaGate();   // Copa 2026 (copa.js)
  if (id === 'copas') return openCopas();
  if (SOON[id] && id !== 'intl') return openSoon(SOON[id]);
  if (MODE !== id) nav(location.pathname + (id === 'brasil' ? '#/brasil' : '#/internacional'), true);
  MODE = id; home();
}
function dragScroll(el) {                       // arrastar com o mouse para o lado (no celular o dedo já arrasta)
  if (!el || el._drag) return; el._drag = 1;
  let x0 = 0, s0 = 0, down = false, moved = false;
  el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; down = true; moved = false; x0 = e.clientX; s0 = el.scrollLeft; });
  addEventListener('pointermove', e => { if (!down) return; const dx = e.clientX - x0; if (Math.abs(dx) > 5) { moved = true; el.classList.add('drag'); } if (moved) el.scrollLeft = s0 - dx; });
  addEventListener('pointerup', () => { if (!down) return; down = false; setTimeout(() => el.classList.remove('drag'), 0); });
  el.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}
function renderModes() {
  const prod = m => m.st === 'Em produção' || m.st === 'Testes finais';
  const badge = m => m.st ? `<span class="tag${prod(m) ? ' prod' : ''}">${m.st}</span>` : '';
  const locked = m => m.lock || m.st === 'Em breve';
  $('#modes').innerHTML = MODES.map(m => `<button class="mode-tab${MODE === m.id ? ' on' : ''}${locked(m) ? ' locked' : ''}" data-id="${m.id}" data-tip="${esc(m.d)}">${locked(m) ? LOCK : ICON[m.id]}<span>${esc(m.t)}</span>${badge(m)}</button>`).join('');
  $$('#modes .mode-tab').forEach(b => b.onclick = () => pickMode(b.dataset.id));
  $('#modeCards').innerHTML = MODE ? '' : MODES.map(m => `<button class="mode-card${locked(m) ? ' locked' : ''}${m.id === 'brasil' ? ' main' : ''}" data-id="${m.id}">
      <span class="mc-icon">${locked(m) ? LOCK : ICON[m.id]}</span><span class="mc-t">${esc(m.t)}</span><span class="mc-d">${esc(m.d)}</span>
      ${m.st ? badge(m) : '<span class="mc-go">Jogar →</span>'}</button>`).join('');
  $$('#modeCards .mode-card').forEach(b => b.onclick = () => pickMode(b.dataset.id));
  dragScroll($('#modeCards'));
}
$('#cupClose').onclick = () => $('#cup').classList.add('hidden');
$('#cup').onclick = e => { if (e.target.id === 'cup') $('#cup').classList.add('hidden'); };

// ---------- home ----------
function renderCats(el, active, onPick) {
  const g = grp(CATS.find(c => c.id === active));
  el.innerHTML = catsOf(g).map(c => `<button data-id="${c.id}" class="${c.id === active ? 'on' : ''}">${esc(c.nome)}</button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => onPick(b.dataset.id));
}
function home() {
  seq++; stopClip(); liveStop(); livePanel();
  CAT = modeCat(MODE === 'intl' ? 'intl' : 'brasil');
  YEARS = Object.keys(CAT.years).sort();
  prog = loadProg(CAT.id);
  renderModes();
  const br = MODE === 'brasil', intl = MODE === 'intl';
  $('#cats').classList.toggle('hidden', !br && !intl);
  if (br) renderCats($('#cats'), CAT.id, id => { settings.cat = id; saveSettings(); home(); });
  if (intl) {
    const ic = catsOf('intl');
    $('#cats').innerHTML = INTL.map(g => { const c = ic.find(x => x.nome === g);
      return c ? `<button data-id="${c.id}" class="${c.id === CAT.id ? 'on' : ''}">${esc(g)}</button>` : `<button class="intl-g" data-g="${esc(g)}">${esc(g)}<span class="tag prod">Em produção</span></button>`; }).join('');
    $$('#cats button').forEach(b => b.onclick = () => b.dataset.id ? (settings.icat = b.dataset.id, saveSettings(), home()) : openSoon(SOON.intl, `${b.dataset.g} internacional`));
  }
  $('#homeTitle').innerHTML = br ? 'Salve<br>Uma Música' : intl ? 'Salve Uma<br>Música Gringa' : 'Escolha<br>Sua Música';
  $('#homeTitle').classList.toggle('small', intl);
  $('#homeTitle').classList.toggle('hidden', br || intl);   // título grande só na abertura do site
  $('#homeTag').classList.toggle('hidden', br || intl);
  $('#homeTag').textContent = br ? 'Dez músicas por ano. Você só pode salvar uma.' : intl ? 'Os hits internacionais, gênero por gênero.' : 'Jogos de música para jogar sozinho ou com o chat da sua live.';
  $('#intlInfo').classList.add('hidden');
  $('#menu').classList.toggle('hidden', !br && !intl);
  $('#catInfo').classList.toggle('hidden', !br && !intl);
  const n = Object.keys(prog.picks).length;
  $('#mContinue').classList.toggle('hidden', n === 0 || n === YEARS.length);
  $('#mContinue').textContent = `Continuar (${n}/${YEARS.length})`;
  $('#mNew').classList.toggle('gold', n === 0);
  $('#catInfo').textContent = `${CAT.nome}${intl ? ' internacional' : ''}: ${CAT.ini}–${CAT.fim} · ${YEARS.length} anos · 10 músicas por ano`;
  nav(location.pathname + (br ? '#/brasil' : intl ? '#/internacional' : ''), false);
  document.body.classList.toggle('live', !!LIVE);
  document.body.classList.toggle('portal', !MODE);
  show('scrHome');
  homeTop();
}
// ---------- top 15 mais votadas da categoria (todos os anos juntos) ----------
async function homeTop() {
  const box = $('#homeTop'), my = seq, c = CAT;
  if (!MODE || !c) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  $('#htTitle').textContent = `Mais votadas · ${c.nome}${MODE === 'intl' ? ' internacional' : ''}`;
  $('#htList').innerHTML = '<li class="ht-empty">Carregando…</li>';
  let data = null;
  try { const d = await (await fetch(`/api/stats?cat=${c.id}&years=${Object.keys(c.years).join(',')}`)).json(); data = d.disabled ? null : d.data; } catch {}
  if (my !== seq || CAT !== c) return;
  const L = [];
  if (data) for (const y of Object.keys(data)) { const m = byIndex(y, data[y]); c.years[y] && c.years[y].forEach((s, i) => { const n = Math.max(0, m[i] || 0); if (n) L.push({ y, i, s, n }); }); }
  L.sort((a, b) => b.n - a.n);
  const T = L.slice(0, 15);
  $('#htList').innerHTML = T.length ? T.map((o, k) => `<li class="${k < 3 ? 'top top' + (k + 1) : ''}"><span class="ht-pos">${k + 1}º</span><img data-s="${o.y}:${o.i}" alt="">
    <div class="ht-tx"><b>${esc(o.s.t)}</b><span>${esc(o.s.a)}</span></div><span class="ht-y">${o.y}</span><span class="ht-n"><b>${o.n.toLocaleString('pt-BR')}</b>${o.n === 1 ? 'voto' : 'votos'}</span></li>`).join('')
    : '<li class="ht-empty">Ainda sem votos nesta categoria. Jogue e salve a primeira!</li>';
  lazy($('#htList'));
}
function notice(go) {
  if (ls.get('notice_' + CAT.id, false)) return go();   // o aviso aparece só na primeira vez em cada gênero
  $('#noticeCat').textContent = CAT.nome;
  $('#notice').classList.remove('hidden');
  $('#noticeGo').onclick = () => { ls.set('notice_' + CAT.id, true); $('#notice').classList.add('hidden'); go(); };
  $('#noticeBack').onclick = () => $('#notice').classList.add('hidden');
}
$('#mNew').onclick = () => notice(newGame);
function newGame() {
  if (Object.keys(prog.picks).length && !confirm('Começar de novo? Suas escolhas desta categoria serão apagadas (os votos já enviados continuam no ranking).')) return;
  prog = { picks: {} }; saveProg(); startYear(0, true);
}
$('#mContinue').onclick = () => notice(() => { const i = YEARS.findIndex(y => !(y in prog.picks)); startYear(i < 0 ? 0 : i, true); });
$('#mYear').onclick = () => notice(chooseYear);
function chooseYear() {
  nav(`${location.pathname}#/${CAT.id}/anos`, true);
  $('#yearsSub').textContent = CAT.nome;
  $('#years').innerHTML = YEARS.map((y, i) => {
    const p = prog.picks[y];
    return `<button data-i="${i}" class="${p !== undefined ? 'done' : ''}">${y}${p !== undefined ? `<small>${esc(CAT.years[y][p].t)}</small>` : ''}</button>`;
  }).join('');
  $$('#years button').forEach(b => b.onclick = () => startYear(+b.dataset.i, true));
  show('scrYears');
}
$('#mRank').onclick = () => rankings(CAT.id);
$('#htMore').onclick = () => rankings(CAT.id);
$$('[data-home]').forEach(b => b.onclick = home);

// ---------- ano ----------
function cardHTML(s, i) {
  return `<div class="card" data-i="${i}">${LIVE ? `<div class="num">${i + 1}</div>` : ''}
    <div class="cover"><button class="play" aria-label="Ouvir trecho">▶</button><div class="prog"></div></div>
    <div class="info"><div class="t">${esc(s.t)}</div><div class="a">${esc(s.a)}</div>
      <button class="save">Salvar</button><div class="na"></div>
      ${LIVE ? '<div class="meter"><div class="bar"><div class="fill"></div></div><div class="mt"><span class="mv">0 votos</span><span class="mp">0%</span></div></div>' : ''}</div></div>`;
}
async function startYear(i, first = false) {   // first: veio do menu (abre com 1 s a mais)
  const my = ++seq; stopClip();
  yi = i; const y = YEARS[yi], songs = CAT.years[y];
  show('scrGame'); liveStart();
  nav(`${location.pathname}#/${CAT.id}/${y}`, first);
  $('#prevYear').disabled = yi === 0;
  $('#fast').checked = settings.fast;
  $('#mute').textContent = settings.muted ? '🔇' : '🔊';
  $('#yearTitle').textContent = y; $('#yearTitle').classList.remove('show');
  $('#hint').textContent = '';
  const grid = $('#grid'); grid.innerHTML = songs.map(cardHTML).join('');
  const cards = $$('#grid .card'); liveMeters();
  songs.forEach((s, j) => {
    const c = cards[j];
    track(s).then(d => {
      if (d && d.cover) c.querySelector('.cover').style.backgroundImage = `url("${d.cover}")`;
      if (!d || !d.preview) { c.querySelector('.play').disabled = true; c.querySelector('.na').textContent = 'Trecho indisponível'; }
    });
    c.querySelector('.play').onclick = e => {
      e.stopPropagation();
      if (clip && clip.card === c) { stopClip(); return; }
      seq++; revealAll(cards);                     // interrompe a sequência automática
      playClip(c, s, CLIP_FULL, Math.max(0, Math.min((s.o || 0) - 3, 10)));   // 20 s começando um pouco antes do refrão
    };
    c.querySelector('.save').onclick = e => { e.stopPropagation(); save(j); };
  });
  if (!settings.fast) prefetch(songs[0]);              // começa a carregar o 1º trecho durante a intro
  // intro do ano
  const intro = $('#yearIntro');
  intro.textContent = y; intro.classList.remove('show'); void intro.offsetWidth;
  intro.classList.toggle('slow', first);
  if (!settings.fast) { intro.classList.add('show'); await wait(first ? 3300 : 2300); }
  if (my !== seq) return;
  $('#yearTitle').classList.add('show');
  if (settings.fast) { revealAll(cards); $('#hint').textContent = 'Clique no ▶ para ouvir 20 segundos de cada música.'; return; }
  for (let j = 0; j < cards.length; j++) {
    if (my !== seq) return;
    cards[j].classList.add('in');
    const rc = cards[j].getBoundingClientRect();
    if (rc.bottom > innerHeight || rc.top < 0) cards[j].scrollIntoView({ block: 'center', behavior: 'smooth' });
    prefetch(songs[j + 1]);                             // já vai carregando o próximo
    await wait(500);                                    // card aparece, respira, e aí toca
    if (my !== seq) return;
    const ok = await playClip(cards[j], songs[j], CLIP_AUTO, songs[j].o || 0);   // 5 s no trecho mais forte (refrão)
    if (my !== seq) return;
    await wait(ok ? 1000 : 900);                        // 1 segundo entre uma música e outra
  }
  $('#hint').textContent = 'Clique no ▶ para ouvir de novo (20 segundos) e salve a sua favorita.';
}
function revealAll(cards) { cards.forEach((c, j) => setTimeout(() => c.classList.add('in'), settings.fast ? j * 45 : 0)); }

$('#prevYear').onclick = () => { if (yi > 0) startYear(yi - 1); };
$('#fast').onchange = e => { settings.fast = e.target.checked; saveSettings(); if (settings.fast) { seq++; stopClip(); revealAll($$('#grid .card')); $('#yearTitle').classList.add('show'); } };
$('#mute').onclick = () => { settings.muted = !settings.muted; if (clip && clip.a) clip.a.muted = settings.muted; saveSettings(); $('#mute').textContent = settings.muted ? '🔇' : '🔊'; };

// ---------- salvar + ranking do ano ----------
async function save(j) {
  seq++; stopClip();
  const chat = LIVE ? liveCounts() : null, real = LIVE ? liveCounts(true) : null; liveStop();   // a votação do chat fecha quando o streamer salva
  const y = YEARS[yi], prevI = prog.picks[y];
  const prev = prevI !== undefined ? CAT.years[y][prevI].k : null;
  prog.picks[y] = j; saveProg();
  let counts = null;
  try {
    const r = await fetch('/api/vote', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cat: CAT.id, year: +y, song: CAT.years[y][j].k, prev, chat: chatKeys(y, real) }) });
    const d = await r.json(); counts = d.disabled || !d.counts ? null : byIndex(y, d.counts);
  } catch {}
  showResult(y, j, chat && Object.keys(chat).length ? chat : counts, !!(chat && Object.keys(chat).length));
}
function chatKeys(y, chat) {                     // votos do chat por música, para guardar no histórico do ano
  if (!chat || !LIVE || !Object.keys(chat).length) return undefined;   // (os canais de teste já ficam de fora)
  const o = {}; for (const [i, n] of Object.entries(chat)) if (n > 0 && CAT.years[y][i]) o[CAT.years[y][i].k] = n;
  return o;
}
function pctMap(counts) {
  const tot = Object.values(counts || {}).reduce((a, b) => a + Math.max(0, b), 0);
  return { tot, pct: i => tot ? (100 * Math.max(0, counts[i] || 0) / tot) : 0 };
}
function fmtPct(p) { return (p >= 10 || p === 0 ? p.toFixed(0) : p.toFixed(1)).replace('.', ',') + '%'; }
function showResult(y, mine, counts, isChat = false) {
  const songs = CAT.years[y], { tot, pct } = pctMap(counts);
  const best = counts ? Math.max(...songs.map((_, i) => pct(i))) : -1;
  // a mais salva pela galera (em empate, fica a primeira da lista)
  const topI = counts && best > 0 ? songs.findIndex((_, i) => pct(i) === best) : -1;
  const tags = i => {                    // no modo live: quem o streamer salvou e a(s) mais votada(s) do chat
    if (!LIVE) return '';
    const t = [];
    if (i === mine) t.push('<span>Streamer</span>');
    if (isChat && best > 0 && pct(i) === best) t.push('<span class="chat">Chat</span>');
    return t.length ? `<div class="tags">${t.join('')}</div>` : '';
  };
  $('#resultTitle').textContent = isChat ? 'Votos do chat' : 'Ranking geral';
  $('#resultSub').textContent = isChat ? `${y} · o streamer salvou a ${mine + 1} · ${tot === 1 ? '1 voto' : tot + ' votos'} no chat`
    : `${y}${LIVE ? ' · ninguém do chat votou' : ''}`;
  const nx = nextYearIndex();
  $('#nextBtn').textContent = nx >= 0 ? `Próximo ano (${YEARS[nx]}) →` : 'Ver minha lista →';
  $('#resultGrid').innerHTML = songs.map((s, i) => `<div class="card in${i === mine ? ' mine' : ''}${i === topI ? ' top' : ''}${isChat && best > 0 && pct(i) === best ? ' chattop' : ''}">
      ${LIVE ? `<div class="num">${i + 1}</div>` : ''}<div class="cover" data-pct="${counts ? fmtPct(pct(i)) : (i === mine ? '✓' : '')}">${tags(i)}<button class="play" aria-hidden="true" tabindex="-1">▶</button><div class="prog"></div></div>
      <div class="info"><div class="t">${esc(s.t)}</div><div class="a">${esc(s.a)}</div></div></div>`).join('');
  const cards = $$('#resultGrid .card');
  cards.forEach((c, i) => {
    track(songs[i]).then(d => { if (d && d.cover) c.querySelector('.cover').style.backgroundImage = `url("${d.cover}")`; });
  });
  show('scrResult');
  // toca 20 s da música que a galera mais salvou
  if (topI >= 0) { const s = songs[topI]; setTimeout(() => { if (!$('#scrResult').classList.contains('hidden')) playClip(cards[topI], s, CLIP_FULL, Math.max(0, Math.min((s.o || 0) - 3, 10))); }, 600); }
}
function nextYearIndex() {                       // próximo ano ainda não jogado (ou o seguinte); -1 = acabou
  const next = YEARS.findIndex((y, i) => i > yi && !(y in prog.picks));
  if (next >= 0) return next;
  if (YEARS.every(y => y in prog.picks)) return -1;
  return yi + 1 < YEARS.length ? yi + 1 : -1;
}
$('#nextBtn').onclick = () => { const nx = nextYearIndex(); nx >= 0 ? startYear(nx) : done(); };

// ---------- fim ----------
function encode(p) { return YEARS.map(y => (y in p ? String(p[y]) : '-')).join(''); }
function decode(s) { const p = {}; YEARS.forEach((y, i) => { if (s[i] && s[i] !== '-') p[y] = +s[i]; }); return p; }
function done(shared) {
  seq++; stopClip();
  const p = shared || prog.picks, n = Object.keys(p).length;
  $('#doneSub').textContent = shared ? `Lista de alguém em ${CAT.nome} (${n} anos). Monte a sua!` : `${CAT.nome}: você salvou ${n} de ${YEARS.length} anos.`;
  $('#shareBtn').classList.toggle('hidden', !!shared);
  $('#picks').innerHTML = YEARS.filter(y => y in p).map(y => {
    const s = CAT.years[y][p[y]];
    return `<li data-y="${y}"><span class="y">${y}</span><img alt="" loading="lazy"><div><div class="t">${esc(s.t)}</div><div class="a">${esc(s.a)}</div></div></li>`;
  }).join('');
  $$('#picks li').forEach(li => {
    const y = li.dataset.y; track(CAT.years[y][p[y]]).then(d => { if (d && d.cover) li.querySelector('img').src = d.cover; });
    if (!shared) li.onclick = () => startYear(YEARS.indexOf(y), true);
  });
  if (!shared) nav(`${location.pathname}#/${CAT.id}/fim`, true);
  show('scrDone');
}
$('#doneRank').onclick = () => rankings(CAT.id);
$('#shareBtn').onclick = async () => {
  const url = `${location.origin}/#/${CAT.id}/lista/${encode(prog.picks)}`;
  const txt = `Minhas músicas salvas — ${CAT.nome} (Salve Uma Música)\n` +
    YEARS.filter(y => y in prog.picks).map(y => `${y}: ${CAT.years[y][prog.picks[y]].t} — ${CAT.years[y][prog.picks[y]].a}`).join('\n');
  if (navigator.share) { try { await navigator.share({ title: 'Salve Uma Música', text: txt, url }); return; } catch {} }
  try { await navigator.clipboard.writeText(txt + '\n\n' + url); toast('Lista copiada!'); } catch { prompt('Copie o link:', url); }
};

// ---------- rankings ----------
const lazyObs = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; lazyObs.unobserve(e.target);
  const [y, i] = e.target.dataset.s.split(':');
  track(CAT.years[y][+i]).then(d => { if (d && d.cover) e.target.src = d.cover; });
}), { rootMargin: '300px' }) : null;
function lazy(root) { root.querySelectorAll('img[data-s]').forEach(img => lazyObs ? lazyObs.observe(img) : null); }

async function rankings(id) {
  seq++; stopClip();
  CAT = CATS.find(c => c.id === id); YEARS = Object.keys(CAT.years).sort(); prog = loadProg(CAT.id);
  renderCats($('#rankCats'), id, rankings);
  show('scrRank');
  nav(`${location.pathname}#/${id}/rankings`, !/\/rankings$/.test(location.hash));
  $('#decades').innerHTML = ''; $('#yearlist').innerHTML = ''; $('#rankSub').textContent = 'Carregando…';
  let data = null;
  try { const r = await fetch(`/api/stats?cat=${id}&years=${YEARS.join(',')}`); const d = await r.json(); data = d.disabled ? null : d.data; } catch {}
  if (!data) { $('#rankSub').textContent = 'O ranking geral será ativado em breve.'; return; }
  for (const y of Object.keys(data)) data[y] = byIndex(y, data[y]);
  const all = Object.values(data).reduce((a, c) => a + Object.values(c).reduce((x, v) => x + Math.max(0, v), 0), 0);
  $('#rankSub').textContent = `${CAT.nome} · ${all.toLocaleString('pt-BR')} votos no total`;
  // líderes por década
  const dec = {};
  YEARS.forEach(y => CAT.years[y].forEach((s, i) => {
    const n = Math.max(0, (data[y] || {})[i] || 0), d = y.slice(0, 3) + '0';
    if (n && (!dec[d] || n > dec[d].n)) dec[d] = { y, i, n, s };
  }));
  $('#decades').innerHTML = Object.keys(dec).sort().map(d => { const x = dec[d];
    return `<div class="dec"><h3>Anos ${d.slice(2)}</h3><img data-s="${x.y}:${x.i}" alt=""><div class="t">${esc(x.s.t)} — ${esc(x.s.a)}</div><div class="n">${x.y} · ${x.n.toLocaleString('pt-BR')} votos</div></div>`; }).join('');
  // lista por ano
  $('#yearlist').innerHTML = YEARS.map(y => {
    const c = data[y] || {}, { tot, pct } = pctMap(c);
    if (!tot) return '';
    const order = CAT.years[y].map((s, i) => ({ s, i, p: pct(i), n: Math.max(0, c[i] || 0) })).sort((a, b) => b.n - a.n);
    const row = (o, k) => `<div class="ritem${k >= 7 ? ' extra hidden' : ''}"><span class="pos">${k + 1}</span><img data-s="${y}:${o.i}" alt="">
      <div><div class="nm">${esc(o.s.t)} — ${esc(o.s.a)}${prog.picks[y] === o.i ? '<em>(seu voto)</em>' : ''}</div><div class="bar"><i style="width:${o.p}%"></i></div></div>
      <span class="pc">${fmtPct(o.p)} (${o.n})</span></div>`;
    return `<div class="yblock"><div><div class="yy">${y}</div><div class="tot">${tot.toLocaleString('pt-BR')} votos</div></div>
      <div>${order.map(row).join('')}<button class="more">▸ Mostrar mais 3 músicas</button></div></div>`;
  }).join('') || '<p class="sub center">Ainda não há votos nesta categoria.</p>';
  $$('#yearlist .more').forEach(b => b.onclick = () => { b.parentElement.querySelectorAll('.extra').forEach(e => e.classList.remove('hidden')); b.remove(); lazy(b.parentElement || document); lazy($('#yearlist')); });
  lazy($('#decades')); lazy($('#yearlist'));
}

// ---------- rotas (#/cat/ano, #/cat/rankings, #/cat/lista/xxxx) ----------
function route() {
  const [id, a, b] = location.hash.replace(/^#\/?/, '').split('/');
  if (id === 'brasil') { MODE = 'brasil'; return home(); }
  if (id === 'internacional') { MODE = 'intl'; return home(); }
  if (id === 'copa' && window.copaRoute) return window.copaRoute(a);
  const c = CATS.find(x => x.id === id);
  if (!c) { MODE = null; return home(); }
  MODE = grp(c);
  if (MODE === 'intl') settings.icat = id; else settings.cat = id;
  saveSettings();
  CAT = c; YEARS = Object.keys(c.years).sort(); prog = loadProg(id);
  if (a === 'rankings') return rankings(id);
  if (a === 'anos') return chooseYear();
  if (a === 'lista' && b) return done(decode(b));
  if (a === 'fim') return done();
  if (a && YEARS.includes(a)) return home();   // não toca áudio sem clique: volta para a home da categoria
  home();
}
window.addEventListener('popstate', () => route());   // voltar/avançar do navegador
// a lista de músicas fica em /catalog.json (raiz do repositório); /data/catalog.json é o reserva
fetch('/catalog.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.json(); })
  .catch(() => fetch('/data/catalog.json', { cache: 'no-cache' }).then(r => r.json()))
  .then(d => { CATS = d.categorias; route(); });
