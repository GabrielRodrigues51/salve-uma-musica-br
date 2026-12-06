// Copa do Mundo das Músicas 2026 — mata-mata de 128 clipes do YouTube (aberta para todos)
(() => {
  const ROUND = { 128: 'Rodada de 128', 64: 'Rodada de 64', 32: 'Rodada de 32', 16: 'Oitavas de final', 8: 'Quartas de final', 4: 'Semifinal', 2: 'Final' };
  const PL = n => n === 16 || n === 8;                 // oitavas e quartas: plural
  const ENC = n => `${ROUND[n]} ${PL(n) ? 'encerradas' : 'encerrada'}`;
  const NEXT = { 128: 'Rodada de 64', 64: 'Rodada de 32', 32: 'Oitavas de final', 16: 'Quartas de final', 8: 'Semifinal', 4: 'Final' };
  const cfg = Object.assign({ start: 30, auto: 0 }, ls.get('copa_cfg', {}));
  const PHASE = { 128: ['1ª fase', 'Rodada de 128', '64 confrontos'], 64: ['2ª fase', 'Rodada de 64', '32 confrontos'], 32: ['3ª fase', 'Rodada de 32', '16 confrontos'], 16: ['4ª fase', 'Oitavas de final', '8 confrontos'], 8: ['5ª fase', 'Quartas de final', '4 confrontos'], 4: ['6ª fase', 'Semifinal', '2 confrontos'], 2: ['Chegou a hora', 'A grande final', 'Só uma pode ser a campeã'] };
  const saveCfg = () => ls.set('copa_cfg', cfg);
  let SONGS = null;                                    // lista que vem do servidor depois da senha
  let st = ls.get('copa_state', null);                 // {order, cur, next, i, hist, champ}
  const save = () => ls.set('copa_state', st);
  const D = {                                          // estado do confronto na tela
    a: -1, b: -1, open: false, decided: false, votes: new Map(), seen: new Set(),
    t0: 0, dur: 30, tick: null, altT: null, autoT: null, players: {}, playing: '', feed: [],
  };
  const thumb = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  const flag = s => s.o === 'BR' ? '🇧🇷 Brasil' : '🌎 Internacional';

  const _show = show, COPA_SCR = ['scrCopa', 'scrDuel', 'scrCopaRound', 'scrCopaEnd', 'scrCopaRank'];
  const vice = false;                                  // visual Vice City desativado (fica só o visual normal)
  show = id => {
    _show(id); const inCopa = COPA_SCR.includes(id);
    document.body.classList.toggle('vice', inCopa && vice);
    document.body.classList.toggle('copa-on', inCopa);
    $('#themeSw').classList.add('hidden');
  };
  window.copaActive = () => COPA_SCR.some(id => !$('#' + id).classList.contains('hidden'));

  // ---------- senha ----------
  async function load(pw) {
    const r = await fetch('/api/copa');
    if (!r.ok) return false;
    SONGS = (await r.json()).songs; return true;
  }
  async function ensure() {                            // Copa liberada: carrega a lista sem senha
    if (SONGS) return true;
    try { return await load(''); } catch { return false; }
  }
  window.copaGate = async () => {
    if (await ensure()) return lobby(true);
    alert('Não consegui carregar a Copa agora. Tente de novo em instantes.'); return;
    $('#gateMsg').textContent = ''; $('#gatePw').value = '';
    $('#copaGate').classList.remove('hidden'); setTimeout(() => $('#gatePw').focus(), 50);
  };
  $('#gateClose').onclick = () => $('#copaGate').classList.add('hidden');
  $('#copaGate').onclick = e => { if (e.target.id === 'copaGate') $('#copaGate').classList.add('hidden'); };
  $('#gateForm').onsubmit = async e => {
    e.preventDefault();
    const pw = $('#gatePw').value.trim(); if (!pw) return;
    $('#gateMsg').textContent = 'Conferindo...';
    try {
      if (await load(pw)) { $('#copaGate').classList.add('hidden'); lobby(true); }
      else $('#gateMsg').textContent = 'Senha incorreta.';
    } catch { $('#gateMsg').textContent = 'Não consegui conferir agora. Tente de novo.'; }
  };
  window.copaRoute = async a => {                      // #/copa (voltar/avançar do navegador ou link)
    if (await ensure()) return a === 'ranking' ? rank(false) : a === 'campea' && st && st.champ != null ? end() : lobby(false);
    MODE = null; home(); window.copaGate();
  };

  // ---------- tela inicial da Copa ----------
  function seg(id, key) {
    $$(`#${id} button`).forEach(b => {
      b.classList.toggle('on', String(cfg[key]) === b.dataset.v);
      b.onclick = () => { cfg[key] = +b.dataset.v; saveCfg(); seg(id, key); };
    });
  }
  function lobby(push) {
    leaveDuel();
    nav(location.pathname + '#/copa', push);
    const br = SONGS.filter(s => s.o === 'BR').length;
    $('#copaStats').innerHTML = [[SONGS.length, 'músicas de 2026'], [br, 'brasileiras'], [SONGS.length - br, 'internacionais'], [7, 'fases até a final']]
      .map(([n, t]) => `<li><b>${n}</b><span>${t}</span></li>`).join('');
    seg('optStart', 'start'); cfg.auto = 0;
    copaTop();
    $('#copaChat').innerHTML = LIVE
      ? `<i class="dot on"></i><i class="kick" aria-label="Kick"></i>Modo live: <b>${LIVES.map(x => esc(x.name)).join(', ')}</b>. ${LIVES.length > 1 ? 'Os chats votam' : 'O chat vota'} digitando <b>1</b> ou <b>2</b>${LIVES.length > 1 ? ', e o site soma todos' : ''}.`
      : '<i class="kick" aria-label="Kick"></i>Sem chat conectado: você escolhe cada confronto. Ative o <b>Modo live</b> para o chat da Kick votar.';
    $('#copaLive').querySelector('span').textContent = LIVE ? `Modo live: ${LIVES.length > 1 ? LIVES.length + ' chats' : LIVE.name} (adicionar ou trocar)` : 'Ativar o Modo live';
    const valid = st && st.cur && st.cur.every(i => SONGS[i]);
    const cont = valid && !st.champ;
    $('#copaCont').classList.toggle('hidden', !cont);
    if (cont) $('#copaCont').textContent = `Continuar · ${ROUND[st.cur.length]} ${st.i / 2 + 1}/${st.cur.length / 2}`;
    $('#copaNew').classList.toggle('gold', !cont);
    $('#copaNew').textContent = cont ? 'Novo jogo' : 'Iniciar Copa';
    document.body.classList.remove('portal');
    show('scrCopa');
  }
  function shuffle(a) {
    const r = new Uint32Array(a.length); crypto.getRandomValues(r);
    for (let i = a.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  $('#copaNew').onclick = () => {
    if (st && !st.champ && st.hist.length && !confirm('Começar um novo sorteio? O torneio atual será perdido.')) return;
    st = { gid: gid(), cur: shuffle(SONGS.map((_, i) => i)), next: [], i: 0, hist: [], champ: null }; save(); duel(true, true);
  };
  $('#copaCont').onclick = () => duel(true, st.i === 0);
  $('#copaLive').onclick = () => { MODE = null; home(); $('#livePanel').classList.add('open'); };
  $('#copaAgain').onclick = () => { st = null; save(); lobby(true); };
  $$('.copa [data-home]').forEach(b => b.onclick = () => { leaveDuel(); MODE = null; home(); });

  // ---------- YouTube ----------
  let ytP = null;
  function yt() {
    if (window.YT && YT.Player) return Promise.resolve();
    if (!ytP) ytP = new Promise(res => {
      window.onYouTubeIframeAPIReady = res;
      const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
    });
    return ytP;
  }
  function player(slot, id, start, play) {
    const old = D.players[slot]; if (old) { try { old.destroy(); } catch {} }
    const box = $({ a: '#sideA .vid', b: '#sideB .vid', c: '.champ .vid' }[slot]);
    box.innerHTML = `<div id="yt${slot.toUpperCase()}"></div>`;
    D.players[slot] = new YT.Player('yt' + slot.toUpperCase(), {
      videoId: id, host: 'https://www.youtube-nocookie.com',
      playerVars: { start, rel: 0, modestbranding: 1, playsinline: 1, autoplay: 0, origin: location.origin },
      events: {
        onReady: e => { if (play === true) e.target.playVideo(); },
        onStateChange: e => { if (e.data === 1) solo(slot); },   // começou a tocar: a outra para na hora
      },
    });
  }
  function solo(slot) {                                // só um clipe toca por vez: pausa o outro
    if (slot === 'c') return;
    D.playing = slot;
    const o = D.players[slot === 'a' ? 'b' : 'a'];
    try { if (o && o.getPlayerState && o.getPlayerState() === 1) o.pauseVideo(); } catch {}
    $('#sideA').classList.toggle('on-air', slot === 'a'); $('#sideB').classList.toggle('on-air', slot === 'b');
  }
  function hear(slot) {                                // toca um clipe (a outra para sozinha)
    const p = D.players[slot]; if (!p || !p.playVideo) return;
    try { p.unMute(); p.playVideo(); } catch {}
    solo(slot);
  }
  function stopAlt() {}

  // ---------- confronto ----------
  function cur() { return [st.cur[st.i], st.cur[st.i + 1]]; }
  function phase(n, cb) { const [k, t, sub] = PHASE[n]; overlay(k, t, sub, n === 2, cb); }   // animação de abertura de cada fase
  function overlay(k, t, sub, fin, cb) {
    const el = $('#phase'), n = fin ? 2 : 0;
    $('#phK').textContent = k; $('#phT').textContent = t; $('#phS').textContent = sub;
    el.classList.remove('hidden', 'out'); el.classList.toggle('final', n === 2);
    clearTimeout(phase.t1); clearTimeout(phase.t2);
    phase.t1 = setTimeout(() => el.classList.add('out'), 2600);
    phase.t2 = setTimeout(() => { el.classList.add('hidden'); cb && cb(); }, 3200);
  }
  async function duel(push, intro) {
    if (!st) return lobby(false);
    if (st.champ != null) return end();
    nav(location.pathname + '#/copa/duelo', !!push);
    show('scrDuel'); document.body.classList.remove('portal');
    clearTimeout(D.autoT); stopAlt(); clearInterval(D.tick);
    const [a, b] = cur(); D.a = a; D.b = b;
    D.open = false; D.decided = false; D.votes = new Map(); D.feed = [];
    const n = st.cur.length;
    $('#roundPill').innerHTML = `${ROUND[n]} <b>${st.i / 2 + 1}/${n / 2}</b>`;
    $('#duelProg').style.width = (100 * (st.i / 2) / (n / 2)) + '%';
    [['#sideA', a], ['#sideB', b]].forEach(([sel, i]) => {
      const s = SONGS[i], el = $(sel);
      el.classList.remove('win', 'lose', 'on-air');
      el.querySelector('.st').textContent = s.t; el.querySelector('.sa').textContent = s.a;
      el.querySelector('.chip').textContent = `${flag(s)} · ${s.g}`;
    });
    $('#feed').innerHTML = ''; $('#nextDuel').classList.add('hidden');
    meters(); ring(); hint();
    $('#voteBtns').classList.toggle('hidden', !LIVE); $('#voteClose').classList.add('hidden');
    $('#feed').classList.toggle('hidden', !LIVE);
    $('#ring').classList.toggle('hidden', !LIVE);
    if (LIVE && !liveOn()) liveStart();                // conexão com os chats fica aberta durante a Copa
    chats();
    if (intro) phase(n);
    await yt();
    if (D.a !== a) return;                               // trocou de confronto enquanto carregava
    player('a', SONGS[a].yt, cfg.start, !intro);         // a da esquerda já começa tocando (depois da abertura da fase)
    player('b', SONGS[b].yt, cfg.start, false);
    if (intro) setTimeout(() => { if (D.a === a && !D.decided) hear('a'); }, 3300);
  }
  function hint(txt) {
    $('#vsHint').innerHTML = txt || (LIVE
      ? (D.open ? 'Digite <b>1</b> ou <b>2</b> no chat' : 'Ouça os dois clipes. Quando quiser, abra a votação do chat.')
      : 'Escolha a sua favorita');
  }
  function openVote(sec) {
    if (D.decided) return;
    D.open = true; D.votes = new Map(); D.dur = sec || 30; simBias = .25 + Math.random() * .5; D.t0 = Date.now(); D.seen.clear();
    $('#voteBtns').classList.add('hidden'); $('#voteClose').classList.remove('hidden');
    clearInterval(D.tick); D.tick = setInterval(ring, 250); ring(); meters(); hint();
  }
  function closeVote() {
    if (!D.open) return;
    D.open = false; clearInterval(D.tick); ring();
    $('#voteClose').classList.add('hidden'); $('#voteBtns').classList.remove('hidden'); $('#voteBtns .vb-l').textContent = 'Reabrir votação';
    const [va, vb] = counts(); chats();
    if (va === vb) { hint(va ? '<b>Empate!</b> Escolha você qual passa, ou reabra a votação.' : 'Ninguém votou. Escolha você qual passa, ou reabra a votação.'); return; }
    decide(va > vb ? 'a' : 'b');
  }
  function counts(realOnly) {
    const test = new Set(LIVES.filter(x => x.room === 'teste').map(x => x.slug));
    let a = 0, b = 0; for (const [k, v] of D.votes) { if (realOnly && test.has(k.split('|')[0])) continue; v === 1 ? a++ : b++; } return [a, b];
  }
  function byChat() {                                  // {canal: [votos na 1, votos na 2]}
    const o = {}; for (const x of LIVES) o[x.slug] = [0, 0];
    for (const [k, v] of D.votes) { const ch = k.split('|')[0]; (o[ch] = o[ch] || [0, 0])[v - 1]++; }
    return o;
  }
  // ---------- painel dos chats (parte de baixo da tela do confronto) ----------
  let chatRaf = 0;
  function chats() {
    const box = $('#chatBoard'), tt = $('#duelTotal');
    box.classList.toggle('hidden', !LIVE); tt.classList.toggle('hidden', !LIVE);
    if (!LIVE) return;
    const C = byChat(), [ta, tb] = counts(), tot = ta + tb;
    const state = D.decided ? 'Resultado final' : D.open ? 'Votação aberta' : (tot ? (ta === tb ? 'Encerrada · empate' : 'Votação encerrada') : 'Aguardando a votação');
    $('#cbState').textContent = state; $('#cbState').className = 'cb-state ' + (D.open ? 'open' : D.decided ? 'done' : '');
    $('#cbTitle').textContent = LIVES.length > 1 ? `${LIVES.length} chats conectados` : 'Chat conectado';
    const pc = (n, t) => t ? fmtPct(100 * n / t) : '0%';
    const row = (name, dot, a, b, cls) => {
      const t = a + b, pick = !t ? '<span class="cb-pick none">sem votos</span>' : a === b ? '<span class="cb-pick tie">empate</span>' : `<span class="cb-pick p${a > b ? 1 : 2}">escolheu a ${a > b ? 1 : 2}</span>`;
      return `<div class="cb-row ${cls || ''}"><span class="cb-name">${dot}${name}</span>
        <span class="cb-n a"><b>${a}</b> <small>${pc(a, t)}</small></span>
        <span class="cb-bar"><i class="a" style="width:${t ? (100 * a / t).toFixed(1) : 50}%"></i><i class="b" style="width:${t ? (100 * b / t).toFixed(1) : 50}%"></i></span>
        <span class="cb-n b"><b>${b}</b> <small>${pc(b, t)}</small></span>${pick}</div>`;
    };
    $('#cbRows').innerHTML = LIVES.map(x => { const [a, b] = C[x.slug] || [0, 0], s = lv.st[x.slug];
      return row(esc(x.name), `<i class="dot ${s === 'err' ? 'err' : s === 'on' ? 'on' : ''}"></i>`, a, b); }).join('')
      + (LIVES.length > 1 ? row('Total geral', '', ta, tb, 'total') : '');
    $('#cbHead1').textContent = '1 · ' + (SONGS && D.a >= 0 ? SONGS[D.a].t : ''); $('#cbHead2').textContent = (SONGS && D.b >= 0 ? SONGS[D.b].t : '') + ' · 2';
    tt.innerHTML = `<span class="dt-k">Votos neste confronto</span><b>${tot.toLocaleString('pt-BR')}</b><span class="dt-s">${LIVES.length > 1 ? LIVES.length + ' chats somados' : esc(LIVE.name)}</span>`;
  }
  window.copaChats = () => { if (!$('#scrDuel').classList.contains('hidden')) chats(); };
  function ring() {
    const fg = $('#ringFg'), C = 2 * Math.PI * 52;
    fg.style.strokeDasharray = C;
    if (!D.open) { fg.style.strokeDashoffset = C; $('#ringT').textContent = D.decided ? '✓' : '--'; $('#ringS').textContent = D.decided ? 'decidido' : 'votação'; return; }
    const left = Math.max(0, D.dur - (Date.now() - D.t0) / 1000);
    fg.style.strokeDashoffset = C * (1 - left / D.dur);
    $('#ringT').textContent = Math.ceil(left); $('#ringS').textContent = 'segundos';
    $('#ring').classList.toggle('low', left <= 5);
    if (left <= 0) closeVote();
  }
  function meters() {
    const [va, vb] = counts(), tot = va + vb;
    [['#sideA', va], ['#sideB', vb]].forEach(([sel, n]) => {
      const el = $(sel), p = tot ? 100 * n / tot : 0;
      el.querySelector('.vmeter i').style.width = p.toFixed(1) + '%';
      el.querySelector('.vc').textContent = n === 1 ? '1 voto' : n + ' votos';
      el.querySelector('.vp').textContent = fmtPct(p);
      el.classList.toggle('lead', n > 0 && n > tot - n);
    });
    $$('.vmeter').forEach(m => m.classList.toggle('hidden', !LIVE));
    chats();
    const vt = $('#voteTotal');
    vt.classList.toggle('hidden', !LIVE || (!D.open && !tot));
    vt.innerHTML = `<b>${tot}</b> ${tot === 1 ? 'voto' : 'votos'} no total`;
  }
  let feedRaf = 0, simBias = .5;
  window.copaSim = bias => {                           // canal "teste": chat de mentira vota 1 ou 2
    if ($('#scrDuel').classList.contains('hidden')) return undefined;
    return Math.random() < (bias == null ? simBias : (simBias + bias) / 2) ? 1 : 2;
  };
  window.copaVote = (id, u, n, ch) => {                // chamado pelo modo live (app.js) a cada mensagem com número
    if (!$('#scrDuel') || $('#scrDuel').classList.contains('hidden')) return false;
    if (!D.open || (n !== 1 && n !== 2)) return true;
    if (id) { if (D.seen.has(id)) return true; D.seen.add(id); }
    const k = (ch || '') + '|' + u;
    D.votes.delete(k); D.votes.set(k, n);              // vale o último voto de cada pessoa (em cada chat)
    const nm = (LIVES.find(x => x.slug === ch) || {}).name || '';
    D.feed.unshift([u, n, nm]); if (D.feed.length > 4) D.feed.length = 4;
    if (!feedRaf) feedRaf = requestAnimationFrame(() => {
      feedRaf = 0; meters();
      $('#feed').innerHTML = D.feed.map(([u, n, nm]) => `<li class="v${n}"><span>${esc(u)}${LIVES.length > 1 && nm ? `<em>${esc(nm)}</em>` : ''}</span><b>${n}</b></li>`).join('');
    });
    return true;
  };
  function decide(side) {
    if (D.decided) return;
    D.decided = true; D.open = false; clearInterval(D.tick); stopAlt(); ring();
    const [va, vb] = counts();
    const w = side === 'a' ? D.a : D.b, l = side === 'a' ? D.b : D.a;
    $('#sideA').classList.add(side === 'a' ? 'win' : 'lose'); $('#sideB').classList.add(side === 'b' ? 'win' : 'lose');
    hear(side);
    st.hist.push({ n: st.cur.length, a: D.a, b: D.b, w, va, vb, chat: !!LIVE && va + vb > 0 });
    st.next.push(w); st.i += 2;
    const [ra, rb] = counts(true);                     // para o ranking geral, só os chats de verdade
    report(st.cur.length, w, l, side === 'a' ? ra : rb, side === 'a' ? rb : ra);
    const last = st.i >= st.cur.length;
    if (last && st.next.length === 1) st.champ = w;
    save();
    hint(`<b>${esc(SONGS[w].t)}</b> segue na Copa${LIVE && va + vb ? ` com ${fmtPct(100 * Math.max(va, vb) / (va + vb))} dos votos` : ''}`);
    chats();
    $('#voteBtns').classList.add('hidden'); $('#voteClose').classList.add('hidden');
    const nb = $('#nextDuel'); nb.classList.remove('hidden');
    nb.textContent = st.champ != null ? 'Ver a campeã →' : last ? `Fim ${PL(st.cur.length) ? 'das' : 'da'} ${ROUND[st.cur.length]} →` : 'Próximo confronto →';
    if (cfg.auto) { clearTimeout(D.autoT); D.autoT = setTimeout(() => nb.click(), 6000); }
  }
  // ---------- ranking geral (todos os jogos do site) ----------
  function gid() { return Array.from(crypto.getRandomValues(new Uint8Array(9)), x => (x % 36).toString(36)).join(''); }
  function report(n, w, l, va, vb) {
    if (!st.gid) { st.gid = gid(); save(); }
    fetch('/api/copa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ gid: st.gid, n, w, l, va: LIVE ? Math.min(va, 5000) : 0, vb: LIVE ? Math.min(vb, 5000) : 0 }) }).catch(() => {});
  }
  let RK = null, rkTab = 'esc', rkOrig = '', rkFrom = 'scrCopa';
  const HELP = {
    esc: 'Quantas vezes cada música foi escolhida num confronto, somando todos os jogos. Cada vitória é uma fase a mais na Copa.',
    chat: 'Votos que cada música recebeu dos chats das lives, somando todos os confrontos.',
  };
  async function rank(push) {
    leaveDuel(true);
    nav(location.pathname + '#/copa/ranking', push);
    document.body.classList.remove('portal'); show('scrCopaRank');
    $('#cprSub').textContent = 'Carregando…'; $('#cprList').innerHTML = '';
    try { RK = await (await fetch('/api/copa?ranking=1')).json(); } catch { RK = null; }
    drawRank();
  }
  function rowHtml(r, pos, tab) {
    const s = SONGS[r[0]], ap = r[2] ? Math.round(100 * r[1] / r[2]) : 0;
    const big = tab === 'esc' ? [r[1], r[1] === 1 ? 'vitória' : 'vitórias'] : [r[7].toLocaleString('pt-BR'), r[7] === 1 ? 'voto' : 'votos'];
    const det = tab === 'esc' ? `${r[2]} ${r[2] === 1 ? 'confronto' : 'confrontos'} · ${ap}% de aproveitamento`
      : `${r[1]} ${r[1] === 1 ? 'vitória' : 'vitórias'} em ${r[2]} ${r[2] === 1 ? 'confronto' : 'confrontos'}`;
    return `<li class="${pos <= 3 ? 'top top' + pos : ''}"><span class="cp-pos">${pos}º</span><img src="${thumb(s.yt)}" alt="" loading="lazy">
      <div class="cp-tx"><b>${esc(s.t)}</b><span>${esc(s.a)}</span><em class="cp-o ${s.o === 'BR' ? 'br' : 'int'}">${s.o === 'BR' ? 'Brasil' : 'Internacional'} · ${esc(s.g || '')}</em></div>
      <div class="cp-num"><b>${big[0]}</b><span>${big[1]}</span><small>${det}</small></div></li>`;
  }
  const escKey = r => [r[1], r[2] ? r[1] / r[2] : 0];
  function cmpBy(key) { return (x, y) => { const a = key(x), b = key(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]; return 0; }; }
  async function copaTop() {
    const el = $('#copaTopList'); el.innerHTML = '<li class="ht-empty">Carregando…</li>';
    let d = null; try { d = await (await fetch('/api/copa?ranking=1')).json(); } catch {}
    if (!d || !d.rows) { el.innerHTML = '<li class="ht-empty">O ranking não carregou agora.</li>'; return; }
    RK = d;
    const cmp = cmpBy(escKey), L = d.rows.filter(r => SONGS[r[0]] && r[1] > 0).sort(cmp).slice(0, 10);
    let pos = 0;
    el.innerHTML = L.length ? L.map((r, i) => { if (i === 0 || cmp(L[i - 1], r) !== 0) pos = i + 1; return rowHtml(r, pos, 'esc'); }).join('')
      : '<li class="ht-empty">Ainda não há confrontos decididos. Jogue a primeira Copa!</li>';
  }
  function drawRank() {
    $$('#cprTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === rkTab));
    $$('#cprFilt button').forEach(b => b.classList.toggle('on', b.dataset.o === rkOrig));
    $('#cprHelp').textContent = HELP[rkTab];
    if (!RK || !RK.rows) { $('#cprSub').textContent = 'O ranking não carregou agora. Tente de novo em instantes.'; return; }
    const tot = RK.rows.reduce((s, r) => s + r[1], 0);
    $('#cprSub').textContent = `Somando todos os jogos do site: ${tot.toLocaleString('pt-BR')} ${tot === 1 ? 'confronto decidido' : 'confrontos decididos'} · ${RK.games.toLocaleString('pt-BR')} ${RK.games === 1 ? 'Copa jogada' : 'Copas jogadas'} até a final`;
    // r = [índice, vitórias, confrontos, quartas, semis, finais, títulos, votos]
    if (!HELP[rkTab]) rkTab = 'esc';
    const cmp = cmpBy(rkTab === 'esc' ? escKey : r => [r[7], r[1]]);
    const L = RK.rows.filter(r => SONGS[r[0]] && (!rkOrig || (rkOrig === 'BR' ? SONGS[r[0]].o === 'BR' : SONGS[r[0]].o !== 'BR'))).sort(cmp);
    let pos = 0;
    $('#cprList').innerHTML = L.map((r, i) => { if (i === 0 || cmp(L[i - 1], r) !== 0) pos = i + 1; return rowHtml(r, pos, rkTab); }).join('');
  }
  $$('#cprTabs button').forEach(b => b.onclick = () => { rkTab = b.dataset.t; drawRank(); });
  $$('#cprFilt button').forEach(b => b.onclick = () => { rkOrig = b.dataset.o; drawRank(); });
  $('#copaRankBtn').onclick = () => { rkFrom = 'scrCopa'; rank(true); };
  $('#copaTopMore').onclick = () => { rkFrom = 'scrCopa'; rkTab = 'esc'; rank(true); };
  $('#copaRankEnd').onclick = () => { rkFrom = 'scrCopaEnd'; rank(true); };
  $('#rankBack').onclick = () => rkFrom === 'scrCopaEnd' && st && st.champ != null ? end(false) : lobby(true);

  function advance() {
    clearTimeout(D.autoT);
    if (st.champ != null) return end(true);
    if (st.i >= st.cur.length) {                       // passagem de fase: anuncia antes do resumo da rodada
      leaveDuel(true); const n = st.cur.length;
      return overlay(ENC(n), NEXT[n], `Próxima fase · ${n / 2} músicas seguem na Copa`, false, roundDone);
    }
    duel(false, false);
  }
  function roundDone() {
    leaveDuel(true);
    const n = st.cur.length, w = st.next.slice();
    $('#crBadge').textContent = ENC(n);
    $('#crTitle').textContent = `${w.length} músicas seguem na Copa`;
    $('#crSub').textContent = `Agora começa a ${NEXT[n]}. Os confrontos continuam escondidos até a hora.`;
    const H = st.hist.filter(h => h.n === n);
    $('#crGrid').innerHTML = H.map(h => {
      const i = h.w, o = h.w === h.a ? h.b : h.a, mine = h.w === h.a ? h.va : h.vb, tot = h.va + h.vb;
      return `<div class="cr-item"><img src="${thumb(SONGS[i].yt)}" alt="" loading="lazy"><div><b>${esc(SONGS[i].t)}</b><span>${esc(SONGS[i].a)}</span><span class="cr-vs">x ${esc(SONGS[o].t)}${h.chat && tot ? ` · <em>${fmtPct(100 * mine / tot)}</em>` : ''}</span></div></div>`;
    }).join('');
    $('#crNext').textContent = `Começar ${NEXT[n]} →`;
    $('#crNext').onclick = () => { st.cur = st.next; st.next = []; st.i = 0; save(); duel(true, true); };
    show('scrCopaRound');
  }
  async function end(push) {
    leaveDuel(true);
    nav(location.pathname + '#/copa/campea', !!push);
    const c = SONGS[st.champ];
    $('#champT').textContent = c.t; $('#champA').textContent = c.a;
    const fin = st.hist.filter(h => h.n === 2)[0], semi = st.hist.filter(h => h.n === 4);
    const vice = fin ? (fin.w === fin.a ? fin.b : fin.a) : null;
    const thirds = semi.map(h => (h.w === h.a ? h.b : h.a));
    const card = (i, lab) => i == null ? '' : `<div class="pod"><img src="${thumb(SONGS[i].yt)}" alt=""><span class="pl">${lab}</span><b>${esc(SONGS[i].t)}</b><span>${esc(SONGS[i].a)}</span></div>`;
    $('#podium').innerHTML = card(vice, 'Vice') + thirds.map(i => card(i, 'Semifinal')).join('');
    $('#champPath').innerHTML = st.hist.filter(h => h.w === st.champ).map(h => {
      const o = h.w === h.a ? h.b : h.a, mine = h.w === h.a ? h.va : h.vb, tot = h.va + h.vb;
      return `<li><span class="pr">${ROUND[h.n]}</span><span class="po">venceu <b>${esc(SONGS[o].t)}</b> · ${esc(SONGS[o].a)}</span><span class="pv">${h.chat && tot ? fmtPct(100 * mine / tot) + ' dos votos' : 'escolha do streamer'}</span></li>`;
    }).join('');
    $('#confetti').innerHTML = Array.from({ length: 60 }, (_, i) => `<i style="left:${Math.random() * 100}%;animation-delay:${(Math.random() * 3).toFixed(2)}s;background:${['#ffc21a', '#fff3c4', '#e5484d', '#3b82f6', '#53fc18'][i % 5]}"></i>`).join('');
    show('scrCopaEnd'); document.body.classList.remove('portal');
    if (push) {                                        // anúncio da campeã antes de mostrar a tela
      const pe = $('#phaseEnd'); $('#phET').textContent = c.t; $('#phEA').textContent = c.a;
      pe.classList.remove('hidden', 'out'); setTimeout(() => pe.classList.add('out'), 3000); setTimeout(() => pe.classList.add('hidden'), 3600);
    }
    await yt(); player('c', c.yt, cfg.start, true);
  }
  function leaveDuel(keepChat) {
    clearTimeout(D.autoT); clearInterval(D.tick); stopAlt(); D.open = false;
    for (const s of ['a', 'b', 'c']) { const p = D.players[s]; if (p) { try { p.destroy(); } catch {} } D.players[s] = null; }
    if (!keepChat && typeof liveStop === 'function') liveStop();
  }

  // ---------- botões e atalhos ----------
  $('#sideA .pick').onclick = () => decide('a');
  $('#sideB .pick').onclick = () => decide('b');
  $('#sideA .snd').onclick = () => { stopAlt(); hear('a'); };
  $('#sideB .snd').onclick = () => { stopAlt(); hear('b'); };
  $$('#voteBtns [data-t]').forEach(b => b.onclick = () => openVote(+b.dataset.t));
  $('#voteClose').onclick = closeVote;
  $('#nextDuel').onclick = advance;
  $('#duelExit').onclick = () => lobby(true);
  document.addEventListener('keydown', e => {
    if ($('#scrDuel').classList.contains('hidden') || /input|textarea/i.test(e.target.tagName)) return;
    if (e.key === '1') decide('a');
    else if (e.key === '2') decide('b');
    else if (e.key === 'q' || e.key === 'Q') { stopAlt(); hear('a'); }
    else if (e.key === 'w' || e.key === 'W') { stopAlt(); hear('b'); }
    else if (e.key === ' ' && LIVE && !D.decided) { e.preventDefault(); D.open ? closeVote() : openVote(30); }
    else if (e.key === 'Enter' && D.decided) advance();
  });
})();
