/* Call Break engine — pure logic, no DOM. Works in browser (window.CBEngine) and Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CBEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_NAME = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
  const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  const TRUMP = 'S';

  const rankLabel = r => RANK_LABEL[r] || String(r);
  const cardName = c => rankLabel(c.rank) + SUIT_SYMBOL[c.suit];
  const cardId = c => c.suit + c.rank;
  const sameCard = (a, b) => a && b && a.suit === b.suit && a.rank === b.rank;

  function createDeck() {
    const deck = [];
    for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ suit, rank });
    return deck;
  }
  // Deterministic RNG (mulberry32) so tests / replays are reproducible.
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(deck, rand) {
    const d = deck.slice(); const r = rand || Math.random;
    for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    return d;
  }
  function sortHand(hand) {
    const order = { S: 0, H: 1, D: 2, C: 3 };
    return hand.slice().sort((a, b) => order[a.suit] - order[b.suit] || b.rank - a.rank);
  }
  function deal(seed) {
    const deck = shuffle(createDeck(), seed == null ? Math.random : rng(seed));
    const hands = [[], [], [], []];
    deck.forEach((c, i) => hands[i % 4].push(c));
    return hands.map(sortHand);
  }

  /* ---- Trick rules ---- */
  function beats(card, current, ledSuit) {
    if (card.suit === current.suit) return card.rank > current.rank;
    return card.suit === TRUMP && current.suit !== TRUMP;
  }
  function trickWinnerIndex(trick) { // trick: [{player, card}] -> index into trick
    if (!trick.length) return -1;
    let best = 0;
    for (let i = 1; i < trick.length; i++) if (beats(trick[i].card, trick[best].card, trick[0].card.suit)) best = i;
    return best;
  }

  /**
   * Legal moves.
   * mode 'nepali' (default, strict must-win): if you can beat the current
   * winning card you MUST. Follow suit higher if able; if void in the led
   * suit you must trump, over-trumping if able. Only when you cannot beat
   * the winner may you duck / discard.
   * mode 'standard': follow suit if able, otherwise anything.
   */
  function legalMoves(hand, trick, mode) {
    if (!trick.length) return hand.slice();
    const led = trick[0].card.suit;
    const winner = trick[trickWinnerIndex(trick)].card;
    const follow = hand.filter(c => c.suit === led);
    if (mode === 'standard') return follow.length ? follow : hand.slice();
    if (follow.length) {
      if (winner.suit === led) {
        const higher = follow.filter(c => c.rank > winner.rank);
        return higher.length ? higher : follow; // must beat if able, else duck in suit
      }
      return follow; // winner is a trump; led suit cannot beat it — follow low
    }
    // Void in led suit.
    const trumps = hand.filter(c => c.suit === TRUMP);
    if (winner.suit === TRUMP) {
      const over = trumps.filter(c => c.rank > winner.rank);
      return over.length ? over : hand.slice(); // must over-trump if able, else free discard
    }
    return trumps.length ? trumps : hand.slice(); // must trump in if able
  }
  function illegalReason(card, hand, trick, mode) {
    if (legalMoves(hand, trick, mode).some(c => sameCard(c, card))) return null;
    if (!trick.length) return null;
    const led = trick[0].card.suit;
    const winner = trick[trickWinnerIndex(trick)].card;
    if (mode === 'standard') return `You must follow ${SUIT_NAME[led]} if you can.`;
    if (card.suit !== led && hand.some(c => c.suit === led))
      return `You hold ${SUIT_NAME[led]} — you must follow suit${winner.suit === led ? ' and beat ' + cardName(winner) + ' if you can' : ''}.`;
    if (card.suit === led && winner.suit === led && card.rank < winner.rank)
      return `Nepali must-win: you can beat ${cardName(winner)}, so you must play higher.`;
    if (card.suit !== TRUMP && hand.some(c => c.suit === TRUMP))
      return `You are void in ${SUIT_NAME[led]} and hold trump — you must trump in to try to win.`;
    if (card.suit === TRUMP && winner.suit === TRUMP && card.rank < winner.rank)
      return `You can over-trump ${cardName(winner)} — Nepali rules say you must.`;
    return 'That card is not legal here.';
  }

  /* ---- Counting: the heart of the trainer ---- */
  /**
   * suitStats(playedCards, myHand)
   * For every suit: played count/list, cards in my hand, unseen (in opponents'
   * hands), senior-most card not yet played ("master remaining"), and the
   * senior-most unseen card an opponent could hold.
   * The counting method taught in-app: unseen = 13 − played − mine.
   */
  function suitStats(playedCards, myHand) {
    const stats = {};
    for (const suit of SUITS) {
      const played = playedCards.filter(c => c.suit === suit).sort((a, b) => b.rank - a.rank);
      const mine = (myHand || []).filter(c => c.suit === suit).sort((a, b) => b.rank - a.rank);
      const gone = new Set(played.map(c => c.rank));
      const myRanks = new Set(mine.map(c => c.rank));
      let masterRemaining = null, masterUnseen = null;
      for (let r = 14; r >= 2; r--) {
        if (!gone.has(r) && masterRemaining === null) masterRemaining = { suit, rank: r };
        if (!gone.has(r) && !myRanks.has(r) && masterUnseen === null) masterUnseen = { suit, rank: r };
      }
      stats[suit] = {
        suit, played, playedCount: played.length, mine, myCount: mine.length,
        unseenCount: 13 - played.length - mine.length,
        masterRemaining, masterUnseen,
        iHoldMaster: !!(masterRemaining && myRanks.has(masterRemaining.rank)),
      };
    }
    return stats;
  }
  /** Infer voids from completed/current trick history: [{player,card,ledSuit}] plays in order, grouped by trick size 4 (last may be partial). */
  function inferVoids(plays) {
    const voids = [{}, {}, {}, {}]; // voids[player][suit] = true
    for (let i = 0; i < plays.length; i += 4) {
      const trick = plays.slice(i, i + 4);
      if (!trick.length) break;
      const led = trick[0].card.suit;
      for (const p of trick) if (p.card.suit !== led) voids[p.player][led] = true;
    }
    return voids;
  }
  function callPressure(players, tricksRemaining) {
    // players: [{call, tricks}] ; tricksRemaining includes current trick
    return players.map((p, i) => {
      const needed = Math.max(0, (p.call || 0) - p.tricks);
      return {
        player: i, call: p.call, tricks: p.tricks, needed,
        tricksRemaining,
        made: p.call != null && p.tricks >= p.call,
        broken: p.call != null && needed > tricksRemaining,
        mustWinEvery: p.call != null && needed > 0 && needed === tricksRemaining,
        danger: p.call != null && needed === 1 && tricksRemaining <= 4, // one away, late: break them now
        slack: tricksRemaining - needed,
      };
    });
  }

  /* ---- Hand evaluation / bidding (Rule 19: call the floor) ---- */
  /**
   * Sure tricks + half the maybes, rounded DOWN. Side Aces are discounted
   * (a void opponent must trump them, likelier the longer the suit), a
   * singleton King counts as zero (must-beat forces it under the Ace),
   * and trump length is valued because small spades win late.
   */
  function evaluateHand(hand) {
    const bySuit = {}; SUITS.forEach(s => bySuit[s] = hand.filter(c => c.suit === s).sort((a, b) => b.rank - a.rank));
    let sure = 0, maybe = 0; const reasons = [];
    for (const suit of SUITS) {
      const cards = bySuit[suit]; const ranks = new Set(cards.map(c => c.rank));
      const name = SUIT_NAME[suit]; const len = cards.length;
      if (suit === TRUMP) {
        if (ranks.has(14)) { sure += 1; reasons.push('A♠ is a certain trick'); }
        if (ranks.has(13)) { if (ranks.has(14) || len >= 2) { sure += 0.9; reasons.push('K♠ guarded'); } else reasons.push('Singleton K♠ counts as 0 (Rule 19)'); }
        if (ranks.has(12)) maybe += (ranks.has(14) && ranks.has(13)) ? 0.9 : len >= 3 ? 0.6 : 0.25;
        if (ranks.has(11)) maybe += len >= 4 ? 0.5 : 0.2;
        // Trump length: 5th/6th spades become winners once rivals run dry.
        if (len >= 5) { maybe += (len - 4) * 0.7; reasons.push(`${len} spades — trump length wins late (Rules 4/19)`); }
        const small = cards.filter(c => c.rank < 11).length;
        maybe += Math.min(small, 3) * 0.35;
        if (len <= 2) { maybe -= 0.4; reasons.push(`Only ${len} spade(s) — weak trump control`); }
        if (len === 0) maybe -= 0.6;
      } else {
        if (ranks.has(14)) {
          const v = len >= 5 ? 0.75 : len === 4 ? 0.85 : 1;
          sure += v;
          reasons.push(v < 1 ? `${name} Ace discounted to ${v} — long suit, void-trump risk (Rule 19)` : `${name} Ace is a near-certain trick`);
        }
        if (ranks.has(13)) {
          if (ranks.has(14)) sure += 0.95;
          else if (len === 1) reasons.push(`Singleton K${SUIT_SYMBOL[suit]} counts as 0 — must-beat forces it under the Ace (Rule 19)`);
          else { maybe += 0.8; reasons.push(`${name} King guarded (a maybe)`); }
        }
        if (ranks.has(12)) maybe += (ranks.has(14) && ranks.has(13)) ? 0.85 : len >= 3 ? 0.45 : 0.15;
        if (ranks.has(11)) maybe += len >= 4 ? 0.35 : 0.1;
        if (len === 0) { maybe += 0.9; reasons.push(`Void in ${name} — trump their leads`); }
        else if (len === 1 && !ranks.has(14) && !ranks.has(13)) { maybe += 0.4; reasons.push(`Singleton ${name} can become a void (Rule 3)`); }
        if (len >= 5 && !ranks.has(14)) maybe += 0.25;
      }
    }
    const expected = Math.max(0, sure + maybe / 2);
    // Rule 19: floor, not ceiling. Missing by one costs the whole call.
    const suggested = Math.min(10, Math.max(1, Math.floor(expected) || 1));
    return {
      expected: Math.round(expected * 10) / 10,
      sure: Math.round(sure * 10) / 10, maybe: Math.round(maybe * 10) / 10,
      suggested, low: suggested, high: Math.min(13, suggested + 1),
      trumpCount: bySuit[TRUMP].length, bySuit,
      reasons: [`Rule 19 floor: ${Math.round(sure * 10) / 10} sure + half of ${Math.round(maybe * 10) / 10} maybes = ${Math.round(expected * 10) / 10} → call ${suggested}`, ...reasons].slice(0, 6),
    };
  }

  /* ---- Rule 18: read the table total ---- */
  /**
   * Total calls vs the 13 tricks that exist. Over 13 someone MUST break;
   * identify the likely victim (highest need relative to tricks left,
   * then highest call). Under 13 there are spare tricks to collect safely.
   */
  function tableTotal(players, tricksRemaining) {
    const called = players.filter(p => p.call != null);
    const total = called.reduce((a, p) => a + p.call, 0);
    const remaining = tricksRemaining == null ? 13 : tricksRemaining;
    const pressure = callPressure(players, remaining);
    let victim = null, victimScore = -Infinity;
    pressure.forEach(p => {
      if (p.call == null || p.made || p.broken || p.needed === 0) return;
      const score = (p.needed / Math.max(1, remaining)) * 10 + p.call * 0.3 - p.slack * 0.2;
      if (score > victimScore) { victimScore = score; victim = p.player; }
    });
    // Round leader to attack once safe (Rule 16): biggest live call / need.
    let leader = null, leaderScore = -Infinity;
    pressure.forEach(p => {
      if (p.call == null || p.broken || p.needed === 0) return;
      const score = p.call + (p.needed === 1 ? 2 : 0) + (p.mustWinEvery ? 3 : 0);
      if (score > leaderScore) { leaderScore = score; leader = p.player; }
    });
    return {
      total, excess: total - 13, allCalled: called.length === 4,
      state: total > 13 ? 'over' : total < 13 ? 'under' : 'exact',
      victim, leader, pressure,
      note: total > 13
        ? `Calls total ${total} for 13 tricks — ${total - 13} trick(s) too many, someone must break. Squeeze the likely victim.`
        : total < 13
          ? `Calls total ${total} for 13 tricks — ${13 - total} spare trick(s). Bank your call, then collect extras safely.`
          : 'Calls total exactly 13 — every trick is spoken for; stealing one breaks somebody.',
    };
  }

  /* ---- Rule 20: endgame exact count ---- */
  function endgameAnalysis(players, playedCards, myHand, plays, tricksRemainingOverride) {
    const tricksRemaining = tricksRemainingOverride != null ? tricksRemainingOverride : (myHand ? myHand.length : 13);
    const stats = suitStats(playedCards || [], myHand || []);
    const voids = inferVoids(plays || []);
    const pressure = callPressure(players, tricksRemaining);
    const lines = pressure.map(p => {
      if (p.call == null) return `Player ${p.player + 1}: yet to call.`;
      if (p.broken) return `Player ${p.player + 1}: BROKEN — needs ${p.needed} of ${tricksRemaining}, impossible. Feed them tricks to starve others (Rule 17).`;
      if (p.made) return `Player ${p.player + 1}: call made — extra tricks only +0.1, hunt the leader (Rule 16).`;
      if (p.mustWinEvery) return `Player ${p.player + 1}: must win EVERY remaining trick — taking any one breaks them.`;
      if (p.needed === 1) return `Player ${p.player + 1}: needs exactly 1 of ${tricksRemaining} — deny every trick you can.`;
      return `Player ${p.player + 1}: needs ${p.needed} of ${tricksRemaining} (slack ${p.slack}).`;
    });
    return {
      isEndgame: tricksRemaining <= 4, tricksRemaining, pressure, voids,
      trumpsUnseen: stats[TRUMP].unseenCount,
      masters: Object.fromEntries(SUITS.map(s => [s, stats[s].masterRemaining])),
      mastersUnseen: Object.fromEntries(SUITS.map(s => [s, stats[s].masterUnseen])),
      lines,
    };
  }

  /* ---- The 20 professional ground rules (catalogue for UI/README) ---- */
  const STRATEGIES = [
    { n: 1, group: 'Leading', title: "Don't lead the Ace", text: 'Hold a side Ace and lead the 10/J: the next player must waste J/Q/K to beat it, your Ace still wins later. Cash it early only if the suit is long and void-trump risk is high.' },
    { n: 2, group: 'Leading', title: 'Honor-extraction lead', text: 'Lead 10/J from A-10-x or K-J-x to force out higher honors cheaply before your master is played.' },
    { n: 3, group: 'Leading', title: 'Lead low from a short suit', text: 'Empty a singleton/doubleton early so your small spades can trump that suit later.' },
    { n: 4, group: 'Leading', title: 'Lead trump when long', text: 'With 5+ spades lead trump early to drain opponents and protect side winners.' },
    { n: 5, group: 'Leading', title: 'Never lead trump when short', text: 'With 2–3 spades, especially A/K♠, preserve them for breaking a call or the endgame.' },
    { n: 6, group: 'Leading', title: 'Lead through the target', text: 'Lead a suit where the player you want to break sits second, forcing them to commit high first.' },
    { n: 7, group: 'Following', title: 'Win as cheaply as possible', text: 'Lowest card that beats the current winner, especially last to play. Never A over J if Q wins.' },
    { n: 8, group: 'Following', title: 'Play losers while you have a choice', text: 'Shed hopeless cards early; must-beat later forces your honors out.' },
    { n: 9, group: 'Following', title: "Don't waste a master", text: 'Do not volunteer Q/J while A/K of the suit are still out unless forced or it breaks a call. Wait for promotion.' },
    { n: 10, group: 'Following', title: "Don't over-trump irrelevant tricks", text: 'Do not burn a big spade when a broken/safe player already wins and your target cannot take the trick.' },
    { n: 11, group: 'Following', title: 'Discard to create a void', text: 'Throw losers from your shortest suit, never a potential master, so you can trump that suit next time.' },
    { n: 12, group: 'Trump & void', title: 'Force void players to burn big trumps', text: 'Lead high in a suit a known-void opponent must trump — and over-trump if a trump is already down.' },
    { n: 13, group: 'Trump & void', title: 'Small trump, big purpose', text: 'Smallest spade to steal side tricks; save A/K♠ for breaking calls and the endgame.' },
    { n: 14, group: 'Trump & void', title: 'Attack the void, protect the master', text: 'Repeatedly lead suits where opponents are void to exhaust their trumps before cashing masters elsewhere.' },
    { n: 15, group: 'Breaking calls', title: 'Bank your call first, then hunt', text: 'Extra tricks pay 0.1, a miss costs the whole call. Secure yours before chasing anyone.' },
    { n: 16, group: 'Breaking calls', title: 'Once safe, attack the leader', text: 'Direct every lead at denying the round leader / highest caller the tricks they need.' },
    { n: 17, group: 'Breaking calls', title: 'Feed the broken player', text: 'Let an already-broken player win a trick if it steals one your target desperately needs.' },
    { n: 18, group: 'Breaking calls', title: 'Read the table total', text: 'Calls over 13 mean someone must break — find the likely victim and squeeze. Under 13, collect spare tricks safely.' },
    { n: 19, group: 'Bidding & endgame', title: 'Call the floor, not the ceiling', text: 'Sure tricks + half the maybes, rounded down. Discount side Aces, singleton King = 0, value trump length.' },
    { n: 20, group: 'Bidding & endgame', title: 'Endgame exact count', text: 'Last 4 tricks: exact trumps, masters, voids and who must win what. No guessing.' },
  ];

  function scoreRound(players) {
    // make call: +call + 0.1/extra ; fail: −call
    return players.map(p => p.tricks >= p.call
      ? Math.round((p.call + 0.1 * (p.tricks - p.call)) * 10) / 10
      : -p.call);
  }

  return {
    SUITS, SUIT_NAME, SUIT_SYMBOL, TRUMP, rankLabel, cardName, cardId, sameCard,
    createDeck, rng, shuffle, sortHand, deal, beats, trickWinnerIndex,
    legalMoves, illegalReason, suitStats, inferVoids, callPressure,
    evaluateHand, scoreRound, tableTotal, endgameAnalysis, STRATEGIES,
  };
});
