// Copa do Mundo das Músicas 2026 — mata-mata de 128 clipes do YouTube (prévia fechada com senha)
(() => {
  const ROUND = { 128: 'Rodada de 128', 64: 'Rodada de 64', 32: 'Rodada de 32', 16: 'Oitavas de final', 8: 'Quartas de final', 4: 'Semifinal', 2: 'Final' };
  const NEXT = { 128: 'Rodada de 64', 64: 'Rodada de 32', 32: 'Oitavas de final', 16: 'Quartas de final', 8: 'Semifinal', 4: 'Final' };
  const cfg = Object.assign({ time: 30, start: 30, alt: 1, auto: 0 }, ls.get('copa_cfg', {}));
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

  // ---------- senha ----------
  async function load(pw) {
    const r = await fetch('/api/copa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pw }) });
    if (!r.ok) return false;
    SONGS = (await r.json()).songs; ls.set('copa_pw', pw); return true;
  }
  async function ensure() {
    if (SONGS) return true;
    const pw = ls.get('copa_pw', '');
    if (pw) { try { if (await load(pw)) return true; } catch {} ls.set('copa_pw', ''); }
    return false;
  }
  window.copaGate = async () => {
    if (await ensure()) return lobby(true);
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
    if (await ensure()) return a === 'campea' && st && st.champ != null ? end() : lobby(false);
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
    $('#copaStats').textContent = `${SONGS.length} músicas de 2026 · ${br} brasileiras e ${SONGS.length - br} internacionais · 7 fases até a final`;
    seg('optTime', 'time'); seg('optStart', 'start'); seg('optAlt', 'alt'); seg('optAuto', 'auto');
    $('#copaChat').innerHTML = LIVE
      ? `<i class="dot on"></i>Chat conectado: <b>${esc(LIVE.name)}</b>. O chat vota digitando <b>1</b> ou <b>2</b>.`
      : 'Sem chat conectado: você escolhe cada confronto. Para o chat votar, conecte o <b>Modo live</b> na tela inicial.';
    $('#copaLive').textContent = LIVE ? 'Trocar o canal do chat' : 'Conectar o chat da Kick';
    const valid = st && st.cur && st.cur.every(i => SONGS[i]);
    const cont = valid && !st.champ;
    $('#copaCont').classList.toggle('hidden', !cont);
    if (cont) $('#copaCont').textContent = `Continuar · ${ROUND[st.cur.length]} ${st.i / 2 + 1}/${st.cur.length / 2}`;
    $('#copaNew').classList.toggle('gold', !cont);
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
    st = { cur: shuffle(SONGS.map((_, i) => i)), next: [], i: 0, hist: [], champ: null }; save(); duel(true);
  };
  $('#copaCont').onclick = () => duel(true);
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
      events: { onReady: e => { if (play === true) e.target.playVideo(); else if (play === 'cue') e.target.cueVideoById({ videoId: id, startSeconds: start }); } },
    });
  }
  function hear(slot) {                                // toca um clipe e pausa o outro
    D.playing = slot;
    for (const s of ['a', 'b']) {
      const p = D.players[s]; if (!p || !p.playVideo) continue;
      try { s === slot ? (p.unMute(), p.playVideo()) : p.pauseVideo(); } catch {}
    }
    $('#sideA').classList.toggle('on-air', slot === 'a'); $('#sideB').classList.toggle('on-air', slot === 'b');
  }
  function stopAlt() { clearInterval(D.altT); D.altT = null; }

  // ---------- confronto ----------
  function cur() { return [st.cur[st.i], st.cur[st.i + 1]]; }
  async function duel(push) {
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
    $('#voteBtn').classList.toggle('hidden', !LIVE);
    $('#voteBtn').textContent = 'Abrir votação';
    $('#feed').classList.toggle('hidden', !LIVE);
    $('#ring').classList.toggle('hidden', !LIVE);
    if (LIVE && !lv.es.length && !lv.sim) liveStart();   // conexão com o chat fica aberta durante a Copa
    await yt();
    if (D.a !== a) return;                               // trocou de confronto enquanto carregava
    player('a', SONGS[a].yt, cfg.start, true);
    player('b', SONGS[b].yt, cfg.start, 'cue');
    $('#sideA').classList.add('on-air'); D.playing = 'a';
    if (cfg.alt) { let s = 'a'; D.altT = setInterval(() => { s = s === 'a' ? 'b' : 'a'; hear(s); }, 15000); }
    if (LIVE) openVote();
  }
  function hint(txt) {
    $('#vsHint').innerHTML = txt || (LIVE
      ? (D.open ? 'Digite <b>1</b> ou <b>2</b> no chat' : 'Abra a votação para o chat escolher')
      : 'Escolha a sua favorita');
  }
  function openVote() {
    if (D.decided) return;
    D.open = true; D.votes = new Map(); D.dur = cfg.time; simBias = .25 + Math.random() * .5; D.t0 = Date.now(); D.seen.clear();
    $('#voteBtn').textContent = 'Encerrar votação';
    clearInterval(D.tick); D.tick = setInterval(ring, 250); ring(); meters(); hint();
  }
  function closeVote() {
    if (!D.open) return;
    D.open = false; clearInterval(D.tick); ring();
    $('#voteBtn').textContent = 'Reabrir votação';
    const [va, vb] = counts();
    if (va === vb) { hint(va ? '<b>Empate!</b> Escolha você qual passa, ou reabra a votação.' : 'Ninguém votou. Escolha você qual passa, ou reabra a votação.'); return; }
    decide(va > vb ? 'a' : 'b');
  }
  function counts() { let a = 0, b = 0; for (const v of D.votes.values()) v === 1 ? a++ : b++; return [a, b]; }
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
  }
  let feedRaf = 0, simBias = .5;
  window.copaSim = () => {                             // canal "teste": chat de mentira vota 1 ou 2
    if ($('#scrDuel').classList.contains('hidden')) return undefined;
    return Math.random() < simBias ? 1 : 2;
  };
  window.copaVote = (id, u, n) => {                    // chamado pelo modo live (app.js) a cada mensagem com número
    if (!$('#scrDuel') || $('#scrDuel').classList.contains('hidden')) return false;
    if (!D.open || (n !== 1 && n !== 2)) return true;
    if (id) { if (D.seen.has(id)) return true; D.seen.add(id); }
    D.votes.delete(u); D.votes.set(u, n);              // vale o último voto de cada pessoa
    D.feed.unshift([u, n]); if (D.feed.length > 9) D.feed.length = 9;
    if (!feedRaf) feedRaf = requestAnimationFrame(() => {
      feedRaf = 0; meters();
      $('#feed').innerHTML = D.feed.map(([u, n]) => `<li class="v${n}"><span>${esc(u)}</span><b>${n}</b></li>`).join('');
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
    const last = st.i >= st.cur.length;
    if (last && st.next.length === 1) st.champ = w;
    save();
    hint(`<b>${esc(SONGS[w].t)}</b> segue na Copa${LIVE && va + vb ? ` com ${fmtPct(100 * Math.max(va, vb) / (va + vb))} dos votos` : ''}`);
    $('#voteBtn').classList.add('hidden');
    const nb = $('#nextDuel'); nb.classList.remove('hidden');
    nb.textContent = st.champ != null ? 'Ver a campeã →' : last ? `Fim da ${ROUND[st.cur.length]} →` : 'Próximo confronto →';
    if (cfg.auto) { clearTimeout(D.autoT); D.autoT = setTimeout(() => nb.click(), 6000); }
  }
  function advance() {
    clearTimeout(D.autoT);
    if (st.champ != null) return end(true);
    if (st.i >= st.cur.length) return roundDone();
    duel(false);
  }
  function roundDone() {
    leaveDuel(true);
    const n = st.cur.length, w = st.next.slice();
    $('#crBadge').textContent = ROUND[n] + ' encerrada';
    $('#crTitle').textContent = `${w.length} músicas seguem na Copa`;
    $('#crSub').textContent = `Agora começa a ${NEXT[n]}. Os confrontos continuam escondidos até a hora.`;
    const H = st.hist.filter(h => h.n === n);
    $('#crGrid').innerHTML = H.map(h => {
      const i = h.w, o = h.w === h.a ? h.b : h.a, mine = h.w === h.a ? h.va : h.vb, tot = h.va + h.vb;
      return `<div class="cr-item"><img src="${thumb(SONGS[i].yt)}" alt="" loading="lazy"><div><b>${esc(SONGS[i].t)}</b><span>${esc(SONGS[i].a)}</span><span class="cr-vs">x ${esc(SONGS[o].t)}${h.chat && tot ? ` · <em>${fmtPct(100 * mine / tot)}</em>` : ''}</span></div></div>`;
    }).join('');
    $('#crNext').textContent = `Começar ${NEXT[n]} →`;
    $('#crNext').onclick = () => { st.cur = st.next; st.next = []; st.i = 0; save(); duel(true); };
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
  $('#voteBtn').onclick = () => (D.open ? closeVote() : openVote());
  $('#nextDuel').onclick = advance;
  $('#duelExit').onclick = () => lobby(true);
  document.addEventListener('keydown', e => {
    if ($('#scrDuel').classList.contains('hidden') || /input|textarea/i.test(e.target.tagName)) return;
    if (e.key === '1') decide('a');
    else if (e.key === '2') decide('b');
    else if (e.key === 'q' || e.key === 'Q') { stopAlt(); hear('a'); }
    else if (e.key === 'w' || e.key === 'W') { stopAlt(); hear('b'); }
    else if (e.key === ' ' && LIVE && !D.decided) { e.preventDefault(); D.open ? closeVote() : openVote(); }
    else if (e.key === 'Enter' && D.decided) advance();
  });
})();
