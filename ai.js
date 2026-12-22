/* AI opponents + coach. Both use the same counting-based evaluation;
   the coach simply explains the professional choice. No peeking: decisions
   use only the player's own hand, played cards, inferred voids and calls.

   Professional ground rules 1–20 (see engine STRATEGIES) are baked into the
   scoring below: each rule moves the score and, when it matters, adds a
   named reason ("Rule 1: Don't lead the Ace — …") that the coach shows and
   grading uses to flag violations. Set state.professional = false for the
   simpler pre-rules AI/coach. */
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
    const pro = state.professional !== false; // professional rules on by default
    const legal = E.legalMoves(hand, trick, mode);
    const stats = E.suitStats(state.played || [], hand);
    const voids = E.inferVoids(state.plays || []);
    const tricksRemaining = hand.length; // includes current trick
    const pressure = E.callPressure(state.players, tricksRemaining);
    const table = E.tableTotal(state.players, tricksRemaining);
    const myP = pressure[me];
    const needRatio = myP.needed === 0 ? 0 : myP.needed / Math.max(1, tricksRemaining);
    const desperate = myP.mustWinEvery;
    const madeAlready = myP.made;
    const endgame = tricksRemaining <= 4;
    const trumpsLeft = stats[TRUMP].unseenCount;
    const myTrumps = hand.filter(c => c.suit === TRUMP);
    const suitCards = s => hand.filter(c => c.suit === s);
    const suitLen = s => suitCards(s).length;
    const holds = (s, r) => hand.some(c => c.suit === s && c.rank === r);
    const nextPlayer = (me + 1) % 4;

    /* Who are we trying to break? (Rules 15–18)
       Priority: a rival who needs exactly 1 / must win every trick, then
       the table-total victim (calls > 13), then the round leader once our
       own call is banked. Before our call is safe we mostly hunt ourselves. */
    const rivals = pressure.filter((p, i) => i !== me && p.call != null && !p.made && !p.broken && p.needed > 0);
    let target = null;
    const urgent = rivals.filter(p => p.needed === 1 || p.mustWinEvery)
      .sort((a, b) => b.call - a.call)[0];
    if (urgent) target = urgent.player;
    else if (pro && table.state === 'over' && table.victim != null && table.victim !== me) target = table.victim;
    else if ((madeAlready || needRatio < 0.35) && table.leader != null && table.leader !== me) target = table.leader;
    const targetP = target != null ? pressure[target] : null;
    const brokenRivals = pressure.filter((p, i) => i !== me && p.broken).map(p => p.player);

    const winnerIdx = trick.length ? E.trickWinnerIndex(trick) : -1;
    const winnerPlay = winnerIdx >= 0 ? trick[winnerIdx] : null;
    const winnerP = winnerPlay ? pressure[winnerPlay.player] : null;
    const lastToPlay = trick.length === 3;
    const breakTarget = winnerPlay && winnerP.needed === 1 && !winnerP.made;
    const winnerIsTarget = winnerPlay && target != null && winnerPlay.player === target;
    const winnerBroken = winnerPlay && winnerP.broken;
    const targetStillToPlay = target != null && !trick.some(t => t.player === target);

    return legal.map(card => {
      let score = 0; const reasons = [];
      // add(points, reason, ruleNo): rule points/reasons only count in pro mode.
      const add = (pts, reason, rule) => {
        if (rule && !pro) return;
        score += pts;
        if (reason) reasons.push(rule ? `Rule ${rule}: ${reason}` : reason);
      };
      const st = stats[card.suit];
      const isTrump = card.suit === TRUMP;
      const isMaster = st.masterRemaining && st.masterRemaining.rank === card.rank;
      const higherUnseen = st.masterUnseen && st.masterUnseen.rank > card.rank;
      const len = suitLen(card.suit);
      const voidOpps = [0, 1, 2, 3].filter(p => p !== me && voids[p][card.suit]);
      const cost = (card.rank / 14) * (isTrump ? 2.2 : 1) + (isMaster && !isTrump ? 1.1 : 0) + (isTrump && card.rank >= 13 ? 1.2 : 0);

      if (!trick.length) {
        /* ================= Leading ================= */
        if (!isTrump) {
          const extractionCard = (card.rank === 10 || card.rank === 11) && len >= 2;
          if (extractionCard && holds(card.suit, 14)) {
            // Rules 1+2: lead 10/J under your Ace; next player wastes J/Q/K.
            add(4.6, `Don't lead the Ace — lead ${name(card)} to extract J/Q/K; the next player must beat it and waste an honor, your A${SUIT_SYMBOL[card.suit]} wins later.`, 1);
          } else if (extractionCard && holds(card.suit, 13)) {
            add(3.6, `Honor-extraction lead: ${name(card)} from K-${E.rankLabel(card.rank)} forces out the Ace/Queen before your King is committed.`, 2);
          } else if (card.rank === 12 && holds(card.suit, 14) && len >= 2) {
            add(3.2, `Honor-extraction lead: ${name(card)} under your Ace forces the King out cheaply.`, 2);
          }
          if (card.rank === 14) {
            const hasExtraction = hand.some(c => c.suit === card.suit && (c.rank === 10 || c.rank === 11));
            const voidRisk = len >= 4 && tricksRemaining >= 9 && st.playedCount === 0;
            if (desperate || tricksRemaining <= 2) {
              add(3.4, `Cash the ${name(card)} — ${desperate ? 'you must win every remaining trick' : 'endgame, no later chance'}.`, 15);
            } else if (voidRisk && !hasExtraction) {
              add(2.2, `Cash the ${name(card)} early: a ${len}-card suit is likely to meet a void trump later — the Rule 1 exception.`, 1);
            } else {
              add(-3.8, `Don't lead the Ace: ${name(card)} is a sure winner — hold it, let others lead ${SUIT_NAME[card.suit]} or extract honors with a 10/J first.`, 1);
              if (!pro) score += 2.6; // simple mode just cashes aces
            }
          }
          // Rule 3: empty a short suit to trump it later.
          if (len <= 2 && card.rank < 12 && card.rank === Math.min(...suitCards(card.suit).map(c => c.rank))) {
            add(len === 1 ? 2.6 : 1.7, `Lead low from your ${len === 1 ? 'singleton' : 'doubleton'} ${SUIT_NAME[card.suit]} to create a void, then trump ${SUIT_NAME[card.suit]} leads with a small spade.`, 3);
          }
          // Rule 8: shed a hopeless loser from a long weak suit.
          if (card.rank <= 6 && len >= 4 && !suitCards(card.suit).some(c => c.rank >= 12)) {
            add(1.4, `Play a loser while you still have a choice — ${name(card)} will never win; shed it before must-beat forces honors out.`, 8);
          } else if (card.rank <= 6 && len >= 4) {
            add(0.7, `Low lead from length in ${SUIT_NAME[card.suit]} (${st.unseenCount} unseen) to develop the suit.`);
          }
          // Rule 9: don't lead an unpromoted honor into the master.
          if (card.rank >= 12 && card.rank < 14 && higherUnseen && !holds(card.suit, 14)) {
            add(-2.4, `Don't waste a master-in-waiting: ${name(card)} is not boss while ${name(st.masterUnseen)} is unseen — wait for promotion.`, 9);
          }
          if (isMaster && card.rank < 14) {
            // Promoted master (A/K gone): cashing is good unless a void trumps it.
            add(desperate || needRatio > 0.4 ? 3.4 : 2.2,
              `Lead the promoted master ${name(card)} — senior-most ${SUIT_NAME[card.suit]} left (${st.playedCount} played, ${st.unseenCount} unseen).`);
            if (voidOpps.length && trumpsLeft > 0 && !voidOpps.every(p => pressure[p].broken)) {
              add(-2.8, `Careful: an opponent is void in ${SUIT_NAME[card.suit]} and may trump it (${trumpsLeft} spades unseen) — attack that void first (Rule 14).`, 14);
            }
          }
          // Rules 12+14: lead into a known void to burn their trumps —
          // unless that void player is our target who needs the trick.
          const voidBurners = voidOpps.filter(p => p !== target || pressure[p].broken);
          if (voidBurners.length && trumpsLeft > 0) {
            add(1.6 + card.rank / 14 * 1.6,
              `Force void players to burn big trumps: an opponent is void in ${SUIT_NAME[card.suit]}, so leading ${name(card)} makes them trump${card.rank >= 11 ? ' high' : ''} — repeat to exhaust their spades before cashing masters.`, 12);
          }
          if (target != null && voids[target][card.suit] && targetP.needed > 0 && !targetP.broken) {
            add(-3.0, `Do not feed the target: they are void in ${SUIT_NAME[card.suit]} and would trump this and take a trick they need.`, 16);
          }
          // Rule 6: lead through the target sitting second.
          if (target != null && nextPlayer === target && card.rank >= 9 && !voids[target][card.suit]) {
            add(2.2, `Lead through the target: they sit second and must commit a high ${SUIT_NAME[card.suit]} before the table reacts.`, 6);
          }
          // Rule 17: feed a broken player sitting before the target.
          if (madeAlready && brokenRivals.includes(nextPlayer) && target != null && card.rank <= 8) {
            add(2.4, `Feed the broken player: lead low ${name(card)} — the broken player after you must beat it and can steal a trick your target needs, while you preserve strength.`, 17);
          }
        } else {
          /* Leading trump: Rules 4, 5, 13 */
          if (myTrumps.length >= 5) {
            add(card.rank <= 11 ? 3.8 : 1.2,
              `Lead trump when long: ${myTrumps.length} spades vs ${trumpsLeft} unseen — drain opponents' trumps and protect your side winners${card.rank >= 13 ? ' (but a small trump does it cheaper, Rule 13)' : ''}.`, 4);
          } else if (myTrumps.length <= 3) {
            add(card.rank >= 13 ? -4.2 : -2.4,
              `Never lead trump when short: only ${myTrumps.length} spade(s) — preserve ${name(card)} to break a call or control the endgame.`, 5);
            if (desperate) add(5.5, 'You must win every remaining trick — cashing trump is forced.', 15);
          } else {
            add(card.rank >= 13 ? -1.2 : 0.4,
              card.rank >= 13 ? 'Save A/K♠ for breaking a call (Rule 13).' : 'A mid trump lead can probe who holds the masters.', 13);
          }
          if (endgame && isMaster) add(2.6, `Endgame exact count: ${name(card)} is the master trump, ${trumpsLeft} spades unseen — draw them out.`, 20);
        }
        /* Table-level leading adjustments: Rules 15–18, 20 */
        if (!madeAlready && needRatio > 0.45 && isMaster) {
          add(1.8, 'Bank your call first: cash a sure winner while you still need tricks.', 15);
        }
        if (madeAlready && target != null && isMaster && (targetP.needed === 1 || targetP.mustWinEvery)) {
          add(2.6, `Once safe, attack the leader: cashing ${name(card)} starves the target who needs ${targetP.needed} of ${tricksRemaining}.`, 16);
        }
        if (madeAlready && !target) {
          score -= cost * 0.7;
          add(0.4, 'Your call is made; extra tricks are only +0.1, so preserve strength to break others.', 15);
        }
        if (pro && table.state === 'over' && target != null && !isTrump && card.rank >= 10) {
          add(0.9, `Read the table total: calls total ${table.total} for 13 tricks — someone must break, squeeze the victim with high leads.`, 18);
        }
        if (pro && table.state === 'under' && madeAlready && isMaster) {
          add(1.0, `Read the table total: calls total ${table.total}, spare tricks exist — collect this master safely.`, 18);
        }
        if (endgame && pro) {
          add(isMaster ? 1.2 : 0, `Endgame exact count: ${tricksRemaining} tricks left, ${trumpsLeft} spades unseen, masters ${E.SUITS.map(s => stats[s].masterUnseen ? name(stats[s].masterUnseen) : 'gone').join(' ')}.`, 20);
        }
      } else {
        /* ================= Following ================= */
        const wouldWin = E.beats(card, winnerPlay.card, trick[0].card.suit);
        const winningCards = legal.filter(c => E.beats(c, winnerPlay.card, trick[0].card.suit));
        const cheaperWinner = winningCards.some(c => c.suit === card.suit && c.rank < card.rank);
        const cheapestWinner = winningCards.length
          ? winningCards.slice().sort((a, b) => (a.suit === TRUMP) - (b.suit === TRUMP) || a.rank - b.rank)[0] : null;
        if (wouldWin) {
          let value = 2.2 + needRatio * 4 + (desperate ? 5 : 0);
          if (breakTarget) { value += 4.5; add(0, `Winning breaks the current winner's call — they need exactly this trick. This is Call Break.`, 16); }
          else if (winnerIsTarget) { value += 2.6; add(0, 'Winning denies your target a trick they need.', 16); }
          if (winnerP.made) value -= 0.8;
          if (madeAlready && !winnerIsTarget && !breakTarget) {
            value -= 1.6; add(0, 'Your call is banked — this trick is only +0.1 to you; hunt the leader instead.', 15);
          }
          if (lastToPlay) value += 0.8;
          if (!lastToPlay && isTrump && card.rank <= 8 && trumpsLeft >= 4) {
            value -= 1.2; reasons.push(`${trumpsLeft} spades are still unseen — a small trump may be over-trumped behind you.`);
          }
          // Rule 10: irrelevant over-trump / overkill vs a broken winner.
          const irrelevant = winnerBroken && !breakTarget && (target == null || !targetStillToPlay || targetP.needed > 1);
          if (isTrump && card.rank >= 11 && irrelevant) {
            add(-3.6, `Don't over-trump irrelevant tricks: a broken player already wins this and your target cannot use it — burning ${name(card)} gains only +0.1.`, 10);
          }
          if (winnerBroken && targetStillToPlay && targetP && targetP.needed === 1) {
            add(-3.2, 'Feed the broken player instead: winning this rescues your target, who still has to beat the broken winner.', 17);
          }
          score += value - cost * 1.5;
          // Rule 7: cheapest win.
          if (cheapestWinner && E.sameCard(card, cheapestWinner)) {
            add(1.8, `Win as cheaply as possible: ${name(card)} is the lowest card that beats ${name(winnerPlay.card)}${lastToPlay ? ' (last to play — certain)' : ''}.`, 7);
          } else if (cheaperWinner) {
            add(-2.2, `Win as cheaply as possible: a cheaper card also beats ${name(winnerPlay.card)} — ${name(card)} overpays.`, 7);
          }
          // Rule 13: trump economy.
          if (isTrump && trick[0].card.suit !== TRUMP) {
            if (card.rank >= 13 && !breakTarget && !desperate && !endgame) {
              add(-2.0, `Small trump, big purpose: save ${name(card)} for breaking a call/endgame; a small spade steals this trick.`, 13);
            } else {
              add(0.8, `Trump in cheaply: ${stats[TRUMP].playedCount} spades played, ${trumpsLeft} unseen, you hold ${myTrumps.length}.`, 13);
            }
            // Rule 12: a high trump now forces a void player behind to over-trump.
            const behind = [1, 2, 3].map(k => (me + k) % 4).filter(p => !trick.some(t => t.player === p));
            if (behind.some(p => voids[p][trick[0].card.suit] && p !== target)) {
              add(1.2, 'A player behind you is void in the led suit — your trump forces them to over-trump and burn a bigger spade.', 12);
            }
          }
          // Rule 9: volunteering an unpromoted honor.
          if (!isTrump && card.rank >= 12 && higherUnseen && !lastToPlay && !breakTarget && needRatio < 0.4) {
            add(-1.6, `Don't waste a master-in-waiting: ${name(st.masterUnseen)} is still unseen behind you.`, 9);
          }
          if (endgame && pro && (breakTarget || winnerIsTarget || desperate)) {
            add(1.4, `Endgame exact count: ${tricksRemaining} left, target needs ${targetP ? targetP.needed : '?'} — this denial is decisive.`, 20);
          }
        } else {
          /* Ducking / discarding: Rules 8, 9, 10, 11, 13, 17 */
          let value = 1.6 - cost * 1.7;
          if (desperate) { value -= 6; add(0, 'You must win every remaining trick — ducking breaks your own call.', 15); }
          else if (breakTarget) { value -= 4.5; add(0, `Ducking lets the current winner make their call. Break it instead.`, 16); }
          else if (winnerBroken && targetP && targetP.needed === 1) {
            value += 2.6; add(0, 'Feed the broken player: ducking lets them keep a trick your target desperately needs.', 17);
          } else if (winnerBroken) {
            value += 1.4; add(0, `Don't over-trump irrelevant tricks: a broken player wins this — duck cheaply and preserve strength.`, 10);
          } else {
            reasons.push(`Duck cheaply with ${name(card)} and preserve strength.`);
          }
          if (card.rank <= 7 && !isTrump) {
            add(1.1, `Play losers while you still have a choice: shed ${name(card)} now before must-beat forces an honor out.`, 8);
          }
          if (!isTrump && card.suit !== trick[0].card.suit && len === 1) {
            add(1.8, `Discard to create a void: throwing your last ${SUIT_NAME[card.suit]} lets you trump ${SUIT_NAME[card.suit]} leads later.`, 11);
          } else if (!isTrump && card.suit !== trick[0].card.suit && len === 2 && card.rank <= 9) {
            add(0.9, `Discard from your shortest suit (${SUIT_NAME[card.suit]}) to head toward a void.`, 11);
          }
          if (isTrump) add(-2.2, 'Throwing trump away without winning is usually wasteful — small trumps steal tricks later.', 13);
          if (isMaster || card.rank === 14) add(-2.8, `Don't waste a master: never throw ${name(card)} under a trick.`, 9);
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
      const pool = ranked.slice(0, Math.min(3, ranked.length));
      if (r() < 0.35) return pool[Math.floor(r() * pool.length)].card;
      return ranked[0].card;
    }
    if (difficulty === 'sharp' && ranked.length > 1 && r() < 0.12) return ranked[1].card;
    return ranked[0].card;
  }

  function coach(state, me) {
    const ranked = evaluateMoves(state, me);
    if (!ranked.length) return null;
    const best = ranked[0];
    const hand = state.hands[me];
    const stats = E.suitStats(state.played || [], hand);
    const countLine = `Count: ♠ ${stats.S.playedCount} played / ${stats.S.unseenCount} unseen (master ${stats.S.masterUnseen ? name(stats.S.masterUnseen) : 'gone'}); ` +
      ['H', 'D', 'C'].map(s => `${SUIT_SYMBOL[s]} master ${stats[s].masterUnseen ? name(stats[s].masterUnseen) : 'gone'}, ${stats[s].unseenCount} unseen`).join('; ') + '.';
    const extra = [countLine];
    if (state.professional !== false) {
      const table = E.tableTotal(state.players, hand.length);
      if (table.allCalled) extra.push(`Rule 18: ${table.note}`);
      if (hand.length <= 4) {
        const eg = E.endgameAnalysis(state.players, state.played || [], hand, state.plays || []);
        extra.push(`Rule 20 endgame: ${eg.tricksRemaining} tricks left, ${eg.trumpsUnseen} spades unseen. ` +
          eg.pressure.map((p, i) => `P${i + 1} ${p.broken ? 'broken' : p.made ? 'made' : `needs ${p.needed}`}`).join(' · ') + '.');
      }
    }
    return { card: best.card, reasons: [...best.reasons, ...extra], ranked };
  }

  /** Named professional-rule violations in a played card (for grading). */
  function ruleViolations(stateBefore, me, playedCard) {
    if (stateBefore.professional === false) return [];
    const hand = stateBefore.hands[me];
    const trick = stateBefore.trick || [];
    const out = [];
    const pressure = E.callPressure(stateBefore.players, hand.length);
    if (!trick.length) {
      if (playedCard.suit !== TRUMP && playedCard.rank === 14 &&
          hand.some(c => c.suit === playedCard.suit && (c.rank === 10 || c.rank === 11))) {
        out.push(`Rule 1 violated: led the Ace while a 10/J extraction lead was available in ${SUIT_NAME[playedCard.suit]}.`);
      }
      const trumps = hand.filter(c => c.suit === TRUMP);
      if (playedCard.suit === TRUMP && trumps.length <= 3 && playedCard.rank >= 13 && !pressure[me].mustWinEvery) {
        out.push(`Rule 5 violated: led ${name(playedCard)} with only ${trumps.length} spade(s) — preserve high trump.`);
      }
      if (playedCard.suit === TRUMP && trumps.length >= 5 && playedCard.rank >= 13 &&
          trumps.some(c => c.rank <= 11)) {
        out.push('Rule 13 violated: drained trumps with a high spade when a small one does the same job.');
      }
    } else {
      const winner = trick[E.trickWinnerIndex(trick)];
      const legal = E.legalMoves(hand, trick, stateBefore.mode || 'nepali');
      const cheaper = legal.filter(c => E.beats(c, winner.card, trick[0].card.suit) &&
        c.suit === playedCard.suit && c.rank < playedCard.rank);
      if (E.beats(playedCard, winner.card, trick[0].card.suit) && cheaper.length) {
        out.push(`Rule 7 violated: ${name(cheaper[0])} also won the trick — ${name(playedCard)} overpaid.`);
      }
      if (playedCard.suit === TRUMP && playedCard.rank >= 13 && pressure[winner.player].broken) {
        out.push(`Rule 10 violated: burned ${name(playedCard)} on a trick a broken player was already winning.`);
      }
      const stats = E.suitStats(stateBefore.played || [], hand);
      if (!E.beats(playedCard, winner.card, trick[0].card.suit) &&
          (playedCard.rank === 14 || (stats[playedCard.suit].masterRemaining &&
           stats[playedCard.suit].masterRemaining.rank === playedCard.rank))) {
        out.push(`Rule 9 violated: threw the master ${name(playedCard)} under a trick.`);
      }
      if (!E.beats(playedCard, winner.card, trick[0].card.suit) &&
          pressure[winner.player].needed === 1 && !pressure[winner.player].made &&
          legal.some(c => E.beats(c, winner.card, trick[0].card.suit))) {
        out.push(`Rule 16 violated: ducked and let the winner make their call instead of breaking it.`);
      }
    }
    return out;
  }

  /** Efficiency feedback on a card the user just played. */
  function gradePlay(stateBefore, me, playedCard) {
    const ranked = evaluateMoves(stateBefore, me);
    const mine = ranked.find(r => E.sameCard(r.card, playedCard));
    if (!mine || !ranked.length) return null;
    const best = ranked[0];
    const diff = Math.round((best.score - mine.score) * 100) / 100;
    const violations = ruleViolations(stateBefore, me, playedCard);
    let grade = 'optimal';
    if (diff > 2.2) grade = 'wasteful'; else if (diff > 0.7) grade = 'acceptable';
    if (violations.length && grade === 'optimal') grade = 'acceptable';
    let note;
    if (grade === 'optimal') note = `Optimal — ${name(playedCard)} is the counting play. ${best.reasons[0] || ''}`;
    else if (grade === 'acceptable') note = `Acceptable. Coach preferred ${name(best.card)}: ${best.reasons[0] || ''}`;
    else note = `Wasteful. Coach wanted ${name(best.card)}: ${best.reasons[0] || ''}`;
    if (violations.length) note += ' ' + violations.join(' ');
    return { grade, diff, best: best.card, violations, note: note.trim() };
  }

  function aiCall(hand, difficulty, rand) {
    // Rule 19: call the floor. Casual AI still misjudges sometimes.
    const ev = E.evaluateHand(hand);
    const r = rand || Math.random;
    let call = ev.suggested;
    if (difficulty === 'casual') call += Math.floor(r() * 3) - 1;
    return Math.min(13, Math.max(1, call));
  }

  return { evaluateMoves, chooseCard, coach, gradePlay, ruleViolations, aiCall };
});
