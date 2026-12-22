/* Call Break Trainer UI. Game logic lives in engine.js, AI/coach in ai.js. */
(function () {
  'use strict';
  const E = window.CBEngine, AI = window.CBAI;
  const NAMES = ['You', 'Maya', 'Rohan', 'Sita'];
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const STORE = 'callbreak-trainer-v1';

  let timer = null, timerToken = 0;
  let S = null;

  function settings() {
    return {
      difficulty: $('difficulty').value, mode: $('rulesMode').value,
      speed: Number($('speed').value), counters: $('showCounters').checked, coach: $('showCoach').checked,
      professional: $('showProfessional').checked,
    };
  }
  function applySettings(s) {
    if (!s) return;
    $('difficulty').value = s.difficulty || 'sharp'; $('rulesMode').value = s.mode || 'nepali';
    $('speed').value = String(s.speed || 800); $('showCounters').checked = s.counters !== false;
    $('showCoach').checked = s.coach !== false;
    $('showProfessional').checked = s.professional !== false; // old saves: pro rules on
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify({ settings: settings(), state: S })); } catch (e) { /* private mode */ }
  }
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; }
  }
  function later(fn, ms) {
    const token = ++timerToken;
    clearTimeout(timer);
    timer = setTimeout(() => { if (token === timerToken) fn(); }, ms);
  }
  function aiState() {
    return { hands: S.hands, players: S.players, trick: S.trick, played: S.played, plays: S.plays, mode: settings().mode, professional: settings().professional };
  }
  function tricksRemaining() {
    const completed = (S.plays.length - S.trick.length) / 4;
    return 13 - completed;
  }
  function log(msg) { S.log.unshift(msg); S.log = S.log.slice(0, 140); }

  /* ---------------- Match / round flow ---------------- */
  function newMatch() {
    timerToken++;
    S = {
      phase: 'bidding', round: 1, dealer: 3, scores: [0, 0, 0, 0],
      hands: [[], [], [], []], players: NAMES.map(n => ({ name: n, call: null, tricks: 0 })),
      trick: [], played: [], plays: [], leader: 0, turn: 0, bidOrder: [], bidIdx: 0,
      log: [], hintCard: null, feedback: '', feedbackClass: '',
      quiz: { asked: 0, correct: 0, streak: 0, best: 0 },
    };
    log('New 5-round match. Spades ♠ are trump. Break their calls!');
    startRound();
  }
  function startRound() {
    S.hands = E.deal();
    S.players = NAMES.map(n => ({ name: n, call: null, tricks: 0 }));
    S.trick = []; S.played = []; S.plays = []; S.hintCard = null;
    S.feedback = ''; S.feedbackClass = '';
    S.phase = 'bidding';
    S.bidOrder = [0, 1, 2, 3].map(i => (S.dealer + 1 + i) % 4);
    S.bidIdx = 0; S.turn = S.bidOrder[0];
    log(`— Round ${S.round} of 5 · Dealer: ${NAMES[S.dealer]} · ${NAMES[S.bidOrder[0]]} calls & leads first —`);
    $('roundModal').classList.add('hidden');
    render(); processBid();
  }
  function processBid() {
    if (S.phase !== 'bidding') return;
    if (S.bidIdx >= 4) {
      S.phase = 'playing'; S.leader = S.bidOrder[0]; S.turn = S.leader;
      log(`Calls: ${S.players.map((p, i) => `${NAMES[i]} ${p.call}`).join(' · ')} (total ${S.players.reduce((a, p) => a + p.call, 0)} of 13 tricks)`);
      render(); processTurn(); return;
    }
    const p = S.bidOrder[S.bidIdx]; S.turn = p; render();
    if (p !== 0) {
      later(() => {
        S.players[p].call = AI.aiCall(S.hands[p], settings().difficulty);
        log(`${NAMES[p]} calls ${S.players[p].call}.`);
        S.bidIdx++; render(); processBid();
      }, Math.min(settings().speed, 700));
    }
  }
  function placeMyCall(n) {
    if (S.phase !== 'bidding' || S.bidOrder[S.bidIdx] !== 0) return;
    const ev = E.evaluateHand(S.hands[0]);
    S.players[0].call = n;
    log(`You call ${n} (coach suggested ${ev.suggested}, range ${ev.low}–${ev.high}).`);
    S.bidIdx++; render(); processBid();
  }
  function processTurn() {
    if (S.phase !== 'playing') return;
    render();
    if (S.trick.length === 4) { later(resolveTrick, Math.max(settings().speed, 950)); return; }
    if (S.turn !== 0) {
      later(() => {
        const card = AI.chooseCard(aiState(), S.turn, settings().difficulty);
        if (card) playCard(S.turn, card);
      }, settings().speed);
    }
  }
  function playCard(p, card) {
    const hand = S.hands[p];
    if (!E.legalMoves(hand, S.trick, settings().mode).some(c => E.sameCard(c, card))) return false;
    if (p === 0 && settings().coach) {
      const g = AI.gradePlay(aiState(), 0, card);
      if (g) { S.feedback = `${g.grade === 'optimal' ? '✅' : g.grade === 'acceptable' ? '🟡' : '🔴'} ${g.note}`; S.feedbackClass = g.grade; }
    }
    S.hands[p] = hand.filter(c => !E.sameCard(c, card));
    S.trick.push({ player: p, card }); S.played.push(card); S.plays.push({ player: p, card });
    S.hintCard = null; $('coachBox').classList.add('hidden');
    if (S.trick.length === 4) { S.turn = -1; render(); later(resolveTrick, Math.max(settings().speed, 1100)); }
    else { S.turn = (p + 1) % 4; render(); processTurn(); }
    save(); return true;
  }
  function resolveTrick() {
    if (S.trick.length !== 4) return;
    const win = S.trick[E.trickWinnerIndex(S.trick)];
    S.players[win.player].tricks++;
    const trickNo = S.plays.length / 4;
    log(`Trick ${trickNo}: ${S.trick.map(t => `${NAMES[t.player]} ${E.cardName(t.card)}`).join(' → ')} · ${NAMES[win.player]} wins.`);
    S.trick = []; S.leader = win.player; S.turn = win.player;
    if (S.hands[0].length === 0) { endRound(); return; }
    render(); processTurn(); save();
  }
  function endRound() {
    const delta = E.scoreRound(S.players);
    S.scores = S.scores.map((s, i) => Math.round((s + delta[i]) * 10) / 10);
    S.phase = S.round >= 5 ? 'matchEnd' : 'roundEnd';
    log(`Round ${S.round} scores: ${delta.map((d, i) => `${NAMES[i]} ${d > 0 ? '+' : ''}${d}`).join(' · ')}`);
    $('roundModalTitle').textContent = S.phase === 'matchEnd' ? '🏆 Match result' : `Round ${S.round} complete`;
    const rows = S.players.map((p, i) =>
      `<tr><td>${NAMES[i]}</td><td>${p.call}</td><td>${p.tricks}</td><td>${p.tricks >= p.call ? '✅ Made' : '💥 Broken'}</td>
       <td>${delta[i] > 0 ? '+' : ''}${delta[i]}</td><td><strong>${S.scores[i]}</strong></td></tr>`).join('');
    let extra = '';
    if (S.phase === 'matchEnd') {
      const best = Math.max(...S.scores);
      extra = `<p><strong>Winner: ${S.scores.map((s, i) => s === best ? NAMES[i] : null).filter(Boolean).join(' & ')}</strong> with ${best} points.</p>`;
    }
    $('roundModalBody').innerHTML =
      `<table class="data"><thead><tr><th>Player</th><th>Call</th><th>Tricks</th><th>Result</th><th>Round</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>${extra}`;
    $('roundModalBtn').textContent = S.phase === 'matchEnd' ? 'Play a new match' : `Start round ${S.round + 1}`;
    $('roundModal').classList.remove('hidden');
    render(); save();
  }

  /* ---------------- Rendering ---------------- */
  function cardHTML(card, cls, title) {
    const red = card.suit === 'H' || card.suit === 'D';
    const label = E.rankLabel(card.rank), sym = E.SUIT_SYMBOL[card.suit];
    return `<div class="card ${red ? 'red' : 'black'} ${card.suit === 'S' ? 'trump' : ''} ${cls || ''}" ${title ? `title="${esc(title)}"` : ''}>
      <div class="corner">${label}<br>${sym}</div><div class="pip">${sym}</div>
      <div class="corner br">${label}<br>${sym}</div></div>`;
  }
  function render() {
    const cfg = settings();
    $('ruleBanner').innerHTML = cfg.mode === 'nepali'
      ? '🇳🇵 <strong>Nepali must-win:</strong> if you can beat the current winning card you <strong>must</strong> — follow suit higher, or trump / over-trump when void. Only when you cannot beat it may you duck or discard. ♠ Spades are trump.'
      : '<strong>Standard mode:</strong> follow suit if you can; otherwise play anything. No obligation to win the trick. ♠ Spades are trump.';
    // Score strip + seats
    $('scoreStrip').innerHTML = S.players.map((p, i) =>
      `<div class="score-card ${i === 0 ? 'me' : ''}"><span class="total">${S.scores[i]}</span>
       <div class="nm">${NAMES[i]}</div><div class="nums">Round ${S.round}/5 · Call ${p.call == null ? '—' : p.call} · Tricks ${p.tricks}</div></div>`).join('');
    for (let i = 0; i < 4; i++) {
      const seat = $('seat-' + i);
      seat.className = 'seat ' + ['seat-bottom', 'seat-left', 'seat-top', 'seat-right'][i] +
        (S.turn === i && (S.phase === 'playing' || S.phase === 'bidding') ? ' turn' : '') + (S.dealer === i ? ' dealer' : '');
      const backs = i === 0 ? '' : `<div class="backs">${'<div class="back"></div>'.repeat(Math.min(S.hands[i].length, 13))}</div>`;
      seat.innerHTML = `${backs}<div class="who">${NAMES[i]} <span class="sub">call ${S.players[i].call == null ? '—' : S.players[i].call} · won ${S.players[i].tricks} · ${S.hands[i].length} cards</span></div>`;
    }
    // Trick
    const winIdx = S.trick.length ? E.trickWinnerIndex(S.trick) : -1;
    document.querySelectorAll('.trick-slot').forEach(slot => {
      const p = Number(slot.dataset.slot);
      const idx = S.trick.findIndex(t => t.player === p);
      slot.innerHTML = idx >= 0
        ? cardHTML(S.trick[idx].card, idx === winIdx ? 'winning' : '') + `<div class="by">${NAMES[p]}${idx === winIdx ? ' · winning' : ''}</div>`
        : '';
    });
    $('trickCenter').style.visibility = S.trick.length ? 'hidden' : 'visible';
    // Status
    let status = '';
    if (S.phase === 'bidding') status = S.bidOrder[S.bidIdx] === 0 ? '🗣️ Your call — study your hand, then pick a number below.' : `🗣️ ${NAMES[S.turn]} is calling…`;
    else if (S.phase === 'playing') {
      if (S.trick.length === 4) status = `🏅 ${NAMES[S.trick[winIdx].player]} takes the trick with ${E.cardName(S.trick[winIdx].card)}.`;
      else if (S.turn === 0) status = S.trick.length
        ? `👉 Your turn. ${NAMES[S.trick[winIdx].player]} is winning with ${E.cardName(S.trick[winIdx].card)} — green cards are legal.`
        : '👉 Your lead. Green cards are legal (leading: anything goes).';
      else status = `⏳ ${NAMES[S.turn]} to play…`;
    } else status = S.phase === 'matchEnd' ? 'Match finished.' : 'Round finished.';
    $('statusBar').textContent = status;
    renderBid(cfg); renderHand(cfg); renderPanels(cfg);
    $('feedback').textContent = S.feedback || '';
    $('feedback').className = 'feedback ' + (S.feedbackClass || '');
    $('logList').innerHTML = S.log.map(m => `<li>${esc(m)}</li>`).join('');
    $('hintBtn').style.display = cfg.coach ? '' : 'none';
    save();
  }
  function renderBid(cfg) {
    const mine = S.phase === 'bidding' && S.bidOrder[S.bidIdx] === 0;
    $('bidPanel').classList.toggle('hidden', !mine);
    if (!mine) return;
    const ev = E.evaluateHand(S.hands[0]);
    $('bidAdvice').innerHTML = cfg.coach
      ? `💡 Coach: expected <strong>~${ev.expected}</strong> tricks → call <strong>${ev.suggested}</strong> (sensible range ${ev.low}–${ev.high}). ${esc(ev.reasons.join('; '))}. Rule 19: call the floor, not the ceiling — failing costs your whole call, extra tricks pay only +0.1.`
      : 'Coach is off — count your sure tricks, high trumps and voids, then call.';
    $('bidButtons').innerHTML = Array.from({ length: 13 }, (_, i) => i + 1)
      .map(n => `<button type="button" class="bid-btn ${cfg.coach && n === ev.suggested ? 'suggested' : ''}" data-call="${n}" title="${cfg.coach && n === ev.suggested ? 'Coach suggestion' : ''}">${n}</button>`).join('');
    $('bidButtons').querySelectorAll('button').forEach(b => b.addEventListener('click', () => placeMyCall(Number(b.dataset.call))));
  }
  function renderHand(cfg) {
    const hand = E.sortHand(S.hands[0]);
    $('handCount').textContent = `(${hand.length} cards · ${hand.filter(c => c.suit === 'S').length} spades ♠)`;
    const myTurn = S.phase === 'playing' && S.turn === 0 && S.trick.length < 4;
    const legal = myTurn ? E.legalMoves(S.hands[0], S.trick, cfg.mode) : [];
    $('myHand').innerHTML = hand.map(card => {
      const isLegal = legal.some(c => E.sameCard(c, card));
      const cls = myTurn ? (isLegal ? 'legal' : 'illegal') : '';
      const hinted = S.hintCard && E.sameCard(S.hintCard, card) ? ' hinted' : '';
      const reason = myTurn && !isLegal ? E.illegalReason(card, S.hands[0], S.trick, cfg.mode) : E.cardName(card);
      return `<div data-card="${E.cardId(card)}" role="button" aria-label="${E.cardName(card)}">${cardHTML(card, cls + hinted, reason)}</div>`;
    }).join('') || '<p class="muted">No cards left this round.</p>';
    $('myHand').querySelectorAll('[data-card]').forEach(el => el.addEventListener('click', () => {
      const card = S.hands[0].find(c => E.cardId(c) === el.dataset.card);
      if (!card) return;
      if (!(S.phase === 'playing' && S.turn === 0)) { S.feedback = 'Not your turn yet — watch the table and count.'; S.feedbackClass = 'acceptable'; render(); return; }
      if (!playCard(0, card)) {
        S.feedback = '🚫 ' + (E.illegalReason(card, S.hands[0], S.trick, settings().mode) || 'Illegal card.');
        S.feedbackClass = 'wasteful'; render();
      }
    }));
  }
  function renderPanels(cfg) {
    ['countPanel', 'pressurePanel', 'voidPanel', 'tableTotalPanel'].forEach(id => $(id).classList.toggle('hidden', !cfg.counters));
    renderTableTotalEndgame(cfg);
    if (!cfg.counters) return;
    const stats = E.suitStats(S.played, S.hands[0]);
    $('countTable').innerHTML = `<table class="data"><thead><tr><th>Suit</th><th>Played</th><th>Mine</th><th>Unseen</th><th>Master left</th><th>Played cards</th></tr></thead><tbody>${
      E.SUITS.map(s => { const st = stats[s]; return `<tr>
        <td class="suit-${s}"><strong>${E.SUIT_SYMBOL[s]} ${E.SUIT_NAME[s]}${s === 'S' ? ' (trump)' : ''}</strong></td>
        <td>${st.playedCount}</td><td>${st.myCount}</td><td><strong>${st.unseenCount}</strong></td>
        <td>${st.masterRemaining ? E.cardName(st.masterRemaining) : '—'}${st.iHoldMaster ? ' <span class="badge safe">you hold it</span>' : ''}<br><span class="muted small">best unseen: ${st.masterUnseen ? E.cardName(st.masterUnseen) : 'none'}</span></td>
        <td class="played-list">${st.played.map(c => E.rankLabel(c.rank)).join(' ') || '—'}</td></tr>`; }).join('')
    }</tbody></table>`;
    const pressure = E.callPressure(S.players, tricksRemaining());
    $('pressureTable').innerHTML = `<table class="data"><thead><tr><th>Player</th><th>Call</th><th>Won</th><th>Needs</th><th>Status</th></tr></thead><tbody>${
      pressure.map((p, i) => {
        let badge = '<span class="badge warn">in the hunt</span>';
        if (S.players[i].call == null) badge = '<span class="badge warn">yet to call</span>';
        else if (p.broken) badge = '<span class="badge danger">💥 BROKEN</span>';
        else if (p.made) badge = '<span class="badge safe">✅ made (+0.1/extra)</span>';
        else if (p.mustWinEvery) badge = '<span class="badge danger">must win EVERY trick</span>';
        else if (p.danger && i !== 0) badge = '<span class="badge danger">🎯 BREAK THEM — 1 away</span>';
        else if (p.slack >= 4) badge = '<span class="badge safe">comfortable</span>';
        return `<tr><td><strong>${NAMES[i]}</strong></td><td>${p.call == null ? '—' : p.call}</td><td>${p.tricks}</td>
          <td>${p.call == null ? '—' : p.needed} <span class="muted small">of ${p.tricksRemaining} left</span></td><td>${badge}</td></tr>`;
      }).join('')}</tbody></table>`;
    const voids = E.inferVoids(S.plays);
    $('voidTable').innerHTML = `<table class="data"><thead><tr><th>Opponent</th><th>Known void in</th><th>Trumps ♠</th></tr></thead><tbody>${
      [1, 2, 3].map(i => {
        const v = E.SUITS.filter(s => voids[i][s]);
        return `<tr><td><strong>${NAMES[i]}</strong></td>
          <td>${v.length ? v.map(s => `<span class="badge void">${E.SUIT_SYMBOL[s]} ${E.SUIT_NAME[s]}</span>`).join(' ') : '<span class="muted">nothing proven yet</span>'}</td>
          <td>${voids[i].S ? '<span class="badge safe">void — no trump!</span>' : `unknown (≤${stats.S.unseenCount} unseen)`}</td></tr>`;
      }).join('')}</tbody></table>`;
  }


  function renderTableTotalEndgame(cfg) {
    const remaining = tricksRemaining();
    const table = E.tableTotal(S.players, remaining);
    const victimName = table.victim != null ? NAMES[table.victim] : '—';
    const leaderName = table.leader != null ? NAMES[table.leader] : '—';
    $('tableTotalBody').innerHTML = table.allCalled
      ? `<p class="method"><strong>Calls total ${table.total}</strong> for 13 tricks
         <span class="badge ${table.state === 'over' ? 'danger' : 'safe'}">${table.state === 'over' ? `${table.excess} too many — someone must break` : table.state === 'under' ? `${-table.excess} spare trick(s)` : 'exactly spoken for'}</span></p>
         <p class="method">${esc(table.note)}</p>
         <p class="method">🎯 Likely victim: <strong>${victimName}</strong> · Round leader to attack once safe (Rule 16): <strong>${leaderName}</strong></p>`
      : `<p class="method">Calls so far total <strong>${table.total}</strong>. Once everyone has called,
         compare with 13: over means someone must break (find the victim), under means spare tricks.</p>`;
    const eg = E.endgameAnalysis(S.players, S.played, S.hands[0], S.plays, remaining);
    const showEg = cfg.counters && eg.isEndgame && S.phase === 'playing';
    $('endgamePanel').classList.toggle('hidden', !showEg);
    if (showEg) {
      const voids = eg.voids;
      $('endgameBody').innerHTML =
        `<p class="method"><strong>${eg.tricksRemaining} tricks left</strong> · ${eg.trumpsUnseen} spades unseen ·
         masters left: ${E.SUITS.map(su => eg.masters[su] ? E.cardName(eg.masters[su]) : '—').join(' · ')}</p>
         <ul class="endgame-lines">${eg.pressure.map((p, i) => {
           const v = E.SUITS.filter(su => voids[i][su]);
           let line;
           if (p.broken) line = '💥 BROKEN — feed them tricks to starve the target (Rule 17)';
           else if (p.made) line = '✅ made — hunt the leader (Rule 16)';
           else if (p.mustWinEvery) line = `must win EVERY trick — taking any one breaks ${NAMES[i]}`;
           else if (p.needed === 1) line = `needs exactly 1 of ${eg.tricksRemaining} — deny every trick`;
           else line = `needs ${p.needed} of ${eg.tricksRemaining} (slack ${p.slack})`;
           return `<li><strong>${NAMES[i]}</strong>: ${line}${v.length ? ` · void: ${v.map(su => E.SUIT_SYMBOL[su]).join(' ')}` : ''}</li>`;
         }).join('')}</ul>`;
    }
  }

  function renderStrategyGuide() {
    const groups = [];
    for (const r of E.STRATEGIES) {
      let g = groups.find(x => x.name === r.group);
      if (!g) { g = { name: r.group, rules: [] }; groups.push(g); }
      g.rules.push(r);
    }
    $('strategyGuide').innerHTML = groups.map(g =>
      `<h3 class="guide-group">${esc(g.name)}</h3><ol class="strategy-list">${g.rules.map(r =>
        `<li value="${r.n}"><strong>Rule ${r.n}: ${esc(r.title)}.</strong> ${esc(r.text)}</li>`).join('')}</ol>`).join('');
  }

  /* ---------------- Coach hint ---------------- */
  $('hintBtn').addEventListener('click', () => {
    if (S.phase !== 'playing' || S.turn !== 0) {
      $('coachBox').innerHTML = '💡 Hints appear on your turn. Meanwhile: count the spades that have fallen and name the master of each suit.';
      $('coachBox').classList.remove('hidden'); return;
    }
    const hint = AI.coach(aiState(), 0);
    if (!hint) return;
    S.hintCard = hint.card;
    $('coachBox').innerHTML = `<strong>💡 Play ${E.cardName(hint.card)}</strong><ul>${hint.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`;
    $('coachBox').classList.remove('hidden');
    render();
    $('coachBox').classList.remove('hidden'); // render() doesn't clear it, keep visible
  });

  /* ---------------- Memory quiz ---------------- */
  let quiz = null;
  function quizOptions(answer, pool) {
    const opts = new Set([String(answer)]);
    for (const p of pool) { if (opts.size >= 4) break; opts.add(String(p)); }
    let n = 0; while (opts.size < 4) opts.add(String(Number(answer) + (++n) * (n % 2 ? 1 : -1)));
    return [...opts].sort(() => Math.random() - 0.5);
  }
  function newQuizQuestion() {
    const stats = E.suitStats(S.played, S.hands[0]);
    const voids = E.inferVoids(S.plays);
    const kinds = ['trumpsUnseen', 'trumpsPlayed', 'master', 'suitPlayed', 'suitUnseen'];
    const voidPlayers = [1, 2, 3].filter(i => E.SUITS.some(s => voids[i][s] && s !== 'S'));
    if (voidPlayers.length) kinds.push('void');
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    if (kind === 'trumpsUnseen') quiz = { q: 'How many spades ♠ are still unseen (in opponents’ hands)?', a: stats.S.unseenCount, opts: quizOptions(stats.S.unseenCount, [stats.S.unseenCount + 2, stats.S.unseenCount - 1, 13 - stats.S.playedCount]) };
    else if (kind === 'trumpsPlayed') quiz = { q: 'How many spades ♠ have been played so far?', a: stats.S.playedCount, opts: quizOptions(stats.S.playedCount, [stats.S.playedCount + 1, stats.S.playedCount + 3, Math.max(0, stats.S.playedCount - 2)]) };
    else if (kind === 'master') {
      const suits = ['H', 'D', 'C', 'S'].filter(s => stats[s].masterUnseen);
      const s = suits[Math.floor(Math.random() * suits.length)] || 'H';
      const a = stats[s].masterUnseen ? E.cardName(stats[s].masterUnseen) : 'None';
      quiz = { q: `What is the senior-most unseen ${E.SUIT_NAME[s]} card an opponent could hold?`, a,
        opts: quizOptions(a, [14, 13, 12, 11].map(r => E.rankLabel(r) + E.SUIT_SYMBOL[s]).filter(x => x !== a)) };
    } else if (kind === 'void') {
      const p = voidPlayers[Math.floor(Math.random() * voidPlayers.length)];
      const s = E.SUITS.find(x => voids[p][x] && x !== 'S');
      quiz = { q: `Who is known to be void in ${E.SUIT_NAME[s]}?`, a: NAMES[p], opts: quizOptions(NAMES[p], NAMES.slice(1)) };
    } else {
      const s = ['H', 'D', 'C'][Math.floor(Math.random() * 3)];
      if (kind === 'suitPlayed') quiz = { q: `How many ${E.SUIT_NAME[s]} ${E.SUIT_SYMBOL[s]} have been played?`, a: stats[s].playedCount, opts: quizOptions(stats[s].playedCount, [stats[s].playedCount + 2, Math.max(0, stats[s].playedCount - 1), 13 - stats[s].unseenCount]) };
      else quiz = { q: `How many ${E.SUIT_NAME[s]} ${E.SUIT_SYMBOL[s]} are unseen (13 − played − yours)?`, a: stats[s].unseenCount, opts: quizOptions(stats[s].unseenCount, [stats[s].unseenCount + 1, Math.max(0, stats[s].unseenCount - 2), stats[s].playedCount]) };
    }
    $('quizQuestion').textContent = quiz.q;
    $('quizFeedback').textContent = '';
    $('quizNextBtn').classList.add('hidden');
    $('quizOptions').innerHTML = quiz.opts.map(o => `<button type="button" data-opt="${esc(o)}">${esc(o)}</button>`).join('');
    $('quizOptions').querySelectorAll('button').forEach(b => b.addEventListener('click', () => answerQuiz(b)));
    updateQuizScore();
  }
  function updateQuizScore() {
    $('quizScore').textContent = `— ${S.quiz.correct}/${S.quiz.asked} correct · streak ${S.quiz.streak} · best ${S.quiz.best}`;
  }
  function answerQuiz(btn) {
    if (!quiz || quiz.answered) return;
    quiz.answered = true; S.quiz.asked++;
    const right = btn.dataset.opt === String(quiz.a);
    if (right) { S.quiz.correct++; S.quiz.streak++; S.quiz.best = Math.max(S.quiz.best, S.quiz.streak); }
    else S.quiz.streak = 0;
    $('quizOptions').querySelectorAll('button').forEach(b => {
      b.disabled = true;
      if (b.dataset.opt === String(quiz.a)) b.classList.add('correct');
      else if (b === btn) b.classList.add('wrong');
    });
    $('quizFeedback').textContent = right ? '✅ Correct — that is table memory.' : `❌ It was ${quiz.a}. Rebuild the count: 13 − played − mine.`;
    $('quizFeedback').className = 'feedback ' + (right ? 'optimal' : 'wasteful');
    $('quizNextBtn').classList.remove('hidden');
    updateQuizScore(); save();
  }
  $('quizBtn').addEventListener('click', () => {
    $('quizPanel').classList.remove('hidden');
    document.body.classList.add('quiz-active');
    newQuizQuestion();
    $('quizPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('quizNextBtn').addEventListener('click', newQuizQuestion);
  $('quizCloseBtn').addEventListener('click', () => {
    $('quizPanel').classList.add('hidden');
    document.body.classList.remove('quiz-active');
  });

  /* ---------------- Controls / boot ---------------- */
  ['difficulty', 'rulesMode', 'speed', 'showCounters', 'showCoach', 'showProfessional'].forEach(id =>
    $(id).addEventListener('change', () => { render(); save(); }));
  $('newMatchBtn').addEventListener('click', newMatch);
  $('roundModalBtn').addEventListener('click', () => {
    if (S.phase === 'matchEnd') { newMatch(); return; }
    S.round++; S.dealer = (S.dealer + 1) % 4; startRound();
  });

  renderStrategyGuide();
  const saved = load();
  if (saved && saved.state && saved.state.hands && saved.state.phase !== 'matchEnd') {
    applySettings(saved.settings); S = saved.state;
    render();
    if (S.phase === 'bidding') processBid();
    else if (S.phase === 'playing') processTurn();
    else if (S.phase === 'roundEnd') endRoundRestore();
  } else {
    if (saved) applySettings(saved.settings);
    newMatch();
  }
  function endRoundRestore() { /* scores already applied; just offer next round */
    $('roundModalTitle').textContent = `Round ${S.round} complete`;
    $('roundModalBody').innerHTML = `<p>Totals: ${S.scores.map((s, i) => `${NAMES[i]} <strong>${s}</strong>`).join(' · ')}</p>`;
    $('roundModalBtn').textContent = `Start round ${S.round + 1}`;
    $('roundModal').classList.remove('hidden');
  }
})();
