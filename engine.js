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

  /* ---- Hand evaluation / bidding ---- */
  function evaluateHand(hand) {
    const bySuit = {}; SUITS.forEach(s => bySuit[s] = hand.filter(c => c.suit === s).sort((a, b) => b.rank - a.rank));
    let score = 0; const reasons = [];
    for (const suit of SUITS) {
      const cards = bySuit[suit]; const ranks = new Set(cards.map(c => c.rank));
      const name = SUIT_NAME[suit];
      if (ranks.has(14)) { score += 1; reasons.push(`${name} Ace is a near-certain trick`); }
      if (ranks.has(13)) { score += ranks.has(14) || cards.length >= 2 ? 0.85 : 0.45; if (cards.length >= 2) reasons.push(`${name} King guarded`); }
      if (ranks.has(12)) score += (ranks.has(14) && ranks.has(13)) ? 0.8 : cards.length >= 3 ? 0.45 : 0.2;
      if (ranks.has(11)) score += cards.length >= 4 ? 0.35 : 0.1;
      if (suit !== TRUMP) {
        if (cards.length === 0) { score += 0.7; reasons.push(`Void in ${name} — trump their leads`); }
        else if (cards.length === 1 && !ranks.has(14)) { score += 0.3; reasons.push(`Singleton ${name} can become a void`); }
        if (cards.length >= 5) score += 0.4;
      }
    }
    const trumps = bySuit[TRUMP];
    // Small trumps beyond the honours counted above still win tricks by ruffing.
    const smallTrumps = trumps.filter(c => c.rank < 11).length;
    score += Math.min(smallTrumps, 4) * 0.38;
    if (trumps.length >= 5) { score += 0.5; reasons.push(`${trumps.length} spades — trump control`); }
    else if (trumps.length <= 2) { score -= 0.4; reasons.push(`Only ${trumps.length} spade(s) — weak trump control`); }
    if (trumps.length === 0) score -= 0.6;
    const expected = Math.max(0, score);
    const suggested = Math.min(10, Math.max(1, Math.round(expected)));
    return {
      expected: Math.round(expected * 10) / 10, suggested,
      low: Math.max(1, suggested - 1), high: Math.min(13, suggested + 1),
      trumpCount: trumps.length, bySuit, reasons: reasons.slice(0, 5),
    };
  }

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
    evaluateHand, scoreRound,
  };
});
