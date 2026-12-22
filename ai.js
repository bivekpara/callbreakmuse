/* AI opponents + coach. Both use the same counting-based evaluation;
   the coach simply explains the professional choice. No peeking: decisions
   use only the player's own hand, played cards, inferred voids and calls. */
(function (root, factory) {
  const E = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.CBEngine;
  const api = factory(E);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CBAI = api;
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  const { SUIT_NAME, SUIT_SYMBOL, TRUMP } = E;
  const name = E.cardName;

  function evaluateMoves(state, me) {
    const hand = state.hands[me];
    const trick = state.trick || [];
    const mode = state.mode || 'nepali';
    const legal = E.legalMoves(hand, trick, mode);
    const stats = E.suitStats(state.played || [], hand);
    const voids = E.inferVoids(state.plays || []);
    const tricksRemaining = hand.length; // includes current trick
    const pressure = E.callPressure(state.players, tricksRemaining);
    const myP = pressure[me];
    const needRatio = myP.needed === 0 ? 0 : myP.needed / Math.max(1, tricksRemaining);
    const desperate = myP.mustWinEvery;
    const madeAlready = myP.made;
    const trumpsLeft = stats[TRUMP].unseenCount;
    const myTrumps = hand.filter(c => c.suit === TRUMP).length;

    const winnerIdx = trick.length ? E.trickWinnerIndex(trick) : -1;
    const winnerPlay = winnerIdx >= 0 ? trick[winnerIdx] : null;
    const winnerP = winnerPlay ? pressure[winnerPlay.player] : null;
    const lastToPlay = trick.length === 3;
    // A rival who makes their call by winning this trick must be broken.
    const breakTarget = winnerPlay && winnerP.needed === 1 && !winnerP.made;

    const suitLen = s => hand.filter(c => c.suit === s).length;

    return legal.map(card => {
      let score = 0; const reasons = [];
      const st = stats[card.suit];
      const isTrump = card.suit === TRUMP;
      const isMaster = st.masterRemaining && st.masterRemaining.rank === card.rank;
      const higherUnseen = st.masterUnseen && st.masterUnseen.rank > card.rank;
      const cost = (card.rank / 14) * (isTrump ? 2.2 : 1) + (isMaster && !isTrump ? 1.1 : 0) + (isTrump && card.rank >= 13 ? 1.2 : 0);

      if (!trick.length) {
        /* ---------- Leading ---------- */
        if (isMaster && !isTrump) {
          score += 3.2 + (desperate ? 2 : 0);
          reasons.push(`Lead the master ${name(card)} — senior-most ${SUIT_NAME[card.suit]} left (${st.playedCount} played, ${st.unseenCount} unseen). It cannot be beaten in suit.`);
          // But don't feed a void opponent who will trump it.
          const voidOpp = [0, 1, 2, 3].filter(p => p !== me && voids[p][card.suit]);
          if (voidOpp.length && trumpsLeft > 0) { score -= 2.6; reasons.push(`Careful: an opponent is void in ${SUIT_NAME[card.suit]} and may trump it (${trumpsLeft} spades unseen).`); }
        }
        if (isTrump) {
          if (myTrumps >= 5 && (desperate || needRatio > 0.45)) { score += 2.4; reasons.push(`Lead trump with ${myTrumps} spades to drain opponents' trumps (${trumpsLeft} unseen) and take control.`); }
          else if (card.rank >= 13) { score += desperate ? 1.6 : -0.6; reasons.push(desperate ? 'You must win every remaining trick — cash the high trump.' : 'Leading a high trump early usually wastes trump control.'); }
          else { score -= 1.4; reasons.push('Leading a small trump gives away control cheaply.'); }
        }
        if (!isTrump && !isMaster) {
          if (card.rank === 14) { score += 2.6; reasons.push(`Cash the ${name(card)} while it is boss.`); }
          else if (suitLen(card.suit) === 1) { score += 1.5; reasons.push(`Lead your singleton ${name(card)} to create a void, then trump ${SUIT_NAME[card.suit]} leads.`); }
          else if (card.rank <= 6 && suitLen(card.suit) >= 4) { score += 0.9; reasons.push(`Low lead from length in ${SUIT_NAME[card.suit]} (${st.unseenCount} unseen) to develop the suit.`); }
          else if (card.rank >= 12 && higherUnseen) { score -= 1.8; reasons.push(`${name(card)} is not master — ${name(st.masterUnseen)} is still unseen. Don't lead into it.`); }
          else score += 0.2;
        }
        // Attack the player who must be broken: lead a suit they are void in is
        // wrong (they trump); lead their long/weak suit is unknowable — instead
        // favour cashing winners when a rival is one trick from home.
        const threat = pressure.find((p, i) => i !== me && p.needed === 1 && tricksRemaining <= 5);
        if (threat && isMaster) { score += 1.2; reasons.push(`A rival needs just 1 more trick — cash winners now to break their call.`); }
        if (madeAlready && !desperate) { score -= cost * 0.7; reasons.push('Your call is made; extra tricks are only +0.1, so preserve strength to break others.'); }
      } else {
        /* ---------- Following ---------- */
        const wouldWin = E.beats(card, winnerPlay.card, trick[0].card.suit);
        const cheaperWinner = legal.some(c => E.beats(c, winnerPlay.card, trick[0].card.suit) && c.rank < card.rank && c.suit === card.suit);
        if (wouldWin) {
          let value = 2.2 + needRatio * 4 + (desperate ? 5 : 0);
          if (breakTarget) { value += 4.5; reasons.push(`Winning breaks the current winner's call — they need exactly this trick to make it. This is Call Break.`); }
          if (winnerP && winnerP.made) value -= 0.8;
          if (madeAlready) { value -= 1.6; reasons.push('Your call is already made — this trick is worth only +0.1 to you.'); }
          if (lastToPlay) value += 0.8; // certain outcome, no over-trump risk
          if (!lastToPlay && isTrump && card.rank <= 8 && trumpsLeft >= 4) { value -= 1.2; reasons.push(`${trumpsLeft} spades are still unseen — a small trump may be over-trumped behind you.`); }
          score += value - cost * 1.5;
          if (!cheaperWinner) { score += 1.4; reasons.push(`Cheapest way to win this trick with ${name(card)}.`); }
          else { score -= 1.6; reasons.push(`A cheaper card also wins — ${name(card)} overpays (wasteful overkill).`); }
          if (isTrump && trick[0].card.suit !== TRUMP) reasons.push(`Trump in: ${stats[TRUMP].playedCount} spades played, ${trumpsLeft} unseen, you hold ${myTrumps}.`);
          if (isMaster && !isTrump && card.rank >= 13 && !breakTarget && !desperate && needRatio < 0.4)
            reasons.push(`That spends the master ${name(card)}; check whether a cheaper win exists.`);
        } else {
          // Ducking / discarding
          let value = 1.6 - cost * 1.7;
          if (desperate) { value -= 6; reasons.push('You must win every remaining trick — ducking breaks your own call.'); }
          else if (breakTarget) { value -= 4.5; reasons.push(`Ducking lets the current winner make their call. Break it instead.`); }
          else reasons.push(`Duck cheaply with ${name(card)} and preserve strength.`);
          if (!isTrump && suitLen(card.suit) === 1 && card.suit !== trick[0].card.suit) { value += 1.3; reasons.push(`Discarding your last ${SUIT_NAME[card.suit]} creates a void — future ${SUIT_NAME[card.suit]} leads can be trumped.`); }
          if (isTrump) { value -= 2.2; reasons.push('Throwing trump away without winning is usually wasteful.'); }
          if (isMaster) { value -= 2.4; reasons.push(`Never throw the master ${name(card)} under a trick.`); }
          if (madeAlready) value += 0.7;
          score += value;
        }
      }
      return { card, score: Math.round(score * 100) / 100, reasons };
    }).sort((a, b) => b.score - a.score);
  }

  function chooseCard(state, me, difficulty, rand) {
    const ranked = evaluateMoves(state, me);
    if (!ranked.length) return null;
    const r = rand || Math.random;
    if (difficulty === 'casual') {
      // Picks among the top few, sometimes blunders — beatable, still legal.
      const pool = ranked.slice(0, Math.min(3, ranked.length));
      if (r() < 0.35) return pool[Math.floor(r() * pool.length)].card;
      return ranked[0].card;
    }
    if (difficulty === 'sharp' && ranked.length > 1 && r() < 0.12) return ranked[1].card;
    return ranked[0].card; // professional: always the counting-optimal card
  }

  function coach(state, me) {
    const ranked = evaluateMoves(state, me);
    if (!ranked.length) return null;
    const best = ranked[0];
    const stats = E.suitStats(state.played || [], state.hands[me]);
    const countLine = `Count: ♠ ${stats.S.playedCount} played / ${stats.S.unseenCount} unseen (master ${stats.S.masterUnseen ? name(stats.S.masterUnseen) : 'gone'}); ` +
      ['H', 'D', 'C'].map(s => `${SUIT_SYMBOL[s]} master ${stats[s].masterUnseen ? name(stats[s].masterUnseen) : 'gone'}, ${stats[s].unseenCount} unseen`).join('; ') + '.';
    return { card: best.card, reasons: [...best.reasons, countLine], ranked };
  }

  /** Efficiency feedback on a card the user just played. */
  function gradePlay(stateBefore, me, playedCard) {
    const ranked = evaluateMoves(stateBefore, me);
    const mine = ranked.find(r => E.sameCard(r.card, playedCard));
    if (!mine || !ranked.length) return null;
    const best = ranked[0];
    const diff = Math.round((best.score - mine.score) * 100) / 100;
    let grade = 'optimal';
    if (diff > 2.2) grade = 'wasteful'; else if (diff > 0.7) grade = 'acceptable';
    let note;
    if (grade === 'optimal') note = `Optimal — ${name(playedCard)} is the counting play. ${best.reasons[0] || ''}`;
    else if (grade === 'acceptable') note = `Acceptable. Coach preferred ${name(best.card)}: ${best.reasons[0] || ''}`;
    else note = `Wasteful. Coach wanted ${name(best.card)}: ${best.reasons[0] || ''} ${mine.reasons.find(x => /overpay|waste|Never|lets|must win/i.test(x)) || ''}`;
    return { grade, diff, best: best.card, note: note.trim() };
  }

  function aiCall(hand, difficulty, rand) {
    const ev = E.evaluateHand(hand);
    const r = rand || Math.random;
    let call = ev.suggested;
    if (difficulty === 'casual') call += Math.floor(r() * 3) - 1;
    else if (difficulty === 'professional' && ev.expected - Math.floor(ev.expected) > 0.65) call += 1; // press thin edges
    return Math.min(13, Math.max(1, call));
  }

  return { evaluateMoves, chooseCard, coach, gradePlay, aiCall };
});
