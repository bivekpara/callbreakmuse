'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../engine.js');
const AI = require('../ai.js');
const c = (suit, rank) => ({ suit, rank });

test('deck and deal: 52 unique cards, 13 each', () => {
  const hands = E.deal(42);
  assert.equal(hands.length, 4);
  hands.forEach(h => assert.equal(h.length, 13));
  const ids = new Set(hands.flat().map(E.cardId));
  assert.equal(ids.size, 52);
});

test('nepali must-win: must beat led suit if able', () => {
  const hand = [c('H', 5), c('H', 12), c('S', 14)];
  const trick = [{ player: 1, card: c('H', 10) }];
  assert.deepEqual(E.legalMoves(hand, trick, 'nepali').map(E.cardId), ['H12']);
  assert.ok(E.illegalReason(c('H', 5), hand, trick, 'nepali').match(/must play higher/));
});

test('nepali must-win: void must trump, and over-trump if able', () => {
  const hand = [c('D', 14), c('S', 4), c('S', 12)];
  let trick = [{ player: 1, card: c('H', 10) }];
  assert.deepEqual(E.legalMoves(hand, trick, 'nepali').map(E.cardId).sort(), ['S12', 'S4']);
  trick = [{ player: 1, card: c('H', 10) }, { player: 2, card: c('S', 9) }];
  assert.deepEqual(E.legalMoves(hand, trick, 'nepali').map(E.cardId), ['S12']);
  // Cannot over-trump -> free discard allowed
  const weak = [c('D', 14), c('S', 4)];
  assert.equal(E.legalMoves(weak, trick, 'nepali').length, 2);
});

test('nepali: cannot beat winner in suit -> duck in suit; trump winner -> follow low', () => {
  const hand = [c('H', 5), c('H', 8), c('S', 14)];
  assert.deepEqual(E.legalMoves(hand, [{ player: 1, card: c('H', 13) }], 'nepali').map(E.cardId).sort(), ['H5', 'H8']);
  const trick = [{ player: 1, card: c('H', 10) }, { player: 2, card: c('S', 3) }];
  assert.deepEqual(E.legalMoves(hand, trick, 'nepali').map(E.cardId).sort(), ['H5', 'H8']);
});

test('standard mode: follow suit only', () => {
  const hand = [c('H', 5), c('H', 12), c('S', 14)];
  const trick = [{ player: 1, card: c('H', 10) }];
  assert.deepEqual(E.legalMoves(hand, trick, 'standard').map(E.cardId).sort(), ['H12', 'H5']);
});

test('trick winner: trump beats led suit, higher trump wins', () => {
  const trick = [
    { player: 0, card: c('H', 14) }, { player: 1, card: c('S', 2) },
    { player: 2, card: c('H', 13) }, { player: 3, card: c('S', 5) },
  ];
  assert.equal(trick[E.trickWinnerIndex(trick)].player, 3);
});

test('counting: 13 - played - mine, master ladder', () => {
  const played = [c('S', 14), c('S', 13), c('H', 14)];
  const mine = [c('S', 12), c('H', 13), c('H', 2)];
  const s = E.suitStats(played, mine);
  assert.equal(s.S.playedCount, 2); assert.equal(s.S.unseenCount, 10);
  assert.equal(s.S.masterRemaining.rank, 12); assert.ok(s.S.iHoldMaster);
  assert.equal(s.S.masterUnseen.rank, 11);
  assert.equal(s.H.masterUnseen.rank, 12);
  assert.equal(s.D.unseenCount, 13); assert.equal(s.D.masterRemaining.rank, 14);
});

test('void inference from failure to follow suit', () => {
  const plays = [
    { player: 0, card: c('H', 10) }, { player: 1, card: c('S', 2) },
    { player: 2, card: c('H', 5) }, { player: 3, card: c('D', 7) },
  ];
  const voids = E.inferVoids(plays);
  assert.ok(voids[1].H); assert.ok(voids[3].H); assert.ok(!voids[2].H);
});

test('scoring: make = call + 0.1/extra, fail = -call', () => {
  assert.deepEqual(
    E.scoreRound([{ call: 4, tricks: 6 }, { call: 5, tricks: 3 }, { call: 3, tricks: 3 }, { call: 1, tricks: 0 }]),
    [4.2, -5, 3, -1]);
});

test('hand evaluation: monster hand calls high, trash calls 1', () => {
  const monster = [c('S', 14), c('S', 13), c('S', 12), c('S', 11), c('S', 9), c('H', 14), c('H', 13), c('D', 14), c('D', 13), c('C', 14), c('C', 3), c('D', 2), c('H', 2)];
  const trash = [c('S', 2), c('H', 3), c('H', 4), c('H', 5), c('D', 3), c('D', 4), c('D', 6), c('C', 3), c('C', 4), c('C', 5), c('C', 7), c('H', 7), c('D', 8)];
  assert.ok(E.evaluateHand(monster).suggested >= 7);
  assert.equal(E.evaluateHand(trash).suggested, 1);
});

test('call pressure flags must-win-every and broken', () => {
  const p = E.callPressure([{ call: 5, tricks: 3 }, { call: 6, tricks: 1 }], 2);
  assert.ok(p[0].mustWinEvery); assert.ok(p[1].broken);
});

test('full AI-vs-AI round: legal play, 13 tricks, scores sum sensibly', () => {
  for (const mode of ['nepali', 'standard']) {
    for (const seed of [1, 7, 99, 2026]) {
      const hands = E.deal(seed);
      const players = hands.map(h => ({ call: AI.aiCall(h, 'professional', E.rng(seed)), tricks: 0 }));
      const played = [], plays = [];
      let leader = 0;
      for (let t = 0; t < 13; t++) {
        const trick = [];
        for (let k = 0; k < 4; k++) {
          const p = (leader + k) % 4;
          const state = { hands, players, trick, played, plays, mode };
          const card = AI.chooseCard(state, p, 'professional');
          assert.ok(E.legalMoves(hands[p], trick, mode).some(x => E.sameCard(x, card)),
            `illegal ${E.cardName(card)} mode=${mode} seed=${seed}`);
          hands[p] = hands[p].filter(x => !E.sameCard(x, card));
          trick.push({ player: p, card }); played.push(card); plays.push({ player: p, card });
        }
        leader = trick[E.trickWinnerIndex(trick)].player;
        players[leader].tricks++;
      }
      assert.equal(players.reduce((a, p) => a + p.tricks, 0), 13);
      assert.equal(played.length, 52);
      const scores = E.scoreRound(players);
      scores.forEach((s, i) => assert.equal(s, players[i].tricks >= players[i].call
        ? Math.round((players[i].call + 0.1 * (players[i].tricks - players[i].call)) * 10) / 10
        : -players[i].call));
    }
  }
});

test('coach recommends cheapest winning card when breaking a call', () => {
  // Player 1 led H10 and needs 1 more; I hold HQ and HA — coach should say HQ.
  const hands = [[c('H', 12), c('H', 14), c('D', 2)], [], [], []];
  const state = {
    hands, mode: 'nepali',
    players: [{ call: 3, tricks: 1 }, { call: 4, tricks: 3 }, { call: 3, tricks: 0 }, { call: 3, tricks: 0 }],
    trick: [{ player: 1, card: c('H', 10) }], played: [c('H', 10)], plays: [{ player: 1, card: c('H', 10) }],
  };
  const hint = AI.coach(state, 0);
  assert.equal(E.cardId(hint.card), 'H12');
  assert.ok(hint.reasons.join(' ').match(/break/i));
  const grade = AI.gradePlay(state, 0, c('H', 14));
  assert.notEqual(grade.grade, 'optimal');
});

/* ---- Professional ground rules 1–20 ---- */
const P = a => a.map(([call, tricks]) => ({ call, tricks }));
const baseState = (hand, players, extra = {}) => ({
  hands: [hand, [], [], []], players, trick: [], played: [], plays: [], mode: 'nepali', ...extra,
});

test('strategy catalogue: all 20 rules, grouped', () => {
  assert.equal(E.STRATEGIES.length, 20);
  assert.deepEqual(E.STRATEGIES.map(r => r.n), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.ok(E.STRATEGIES.every(r => r.title && r.text && r.group));
});

test('Rule 1: coach does not lead side Ace when 10/J extraction exists', () => {
  const hand = [c('H', 14), c('H', 10), c('H', 3), c('D', 5), c('D', 6), c('C', 7), c('C', 8), c('S', 4), c('D', 9), c('C', 9)];
  const state = baseState(hand, P([[3, 0], [3, 0], [3, 0], [3, 0]]));
  const hint = AI.coach(state, 0);
  assert.equal(E.cardId(hint.card), 'H10');
  assert.ok(hint.reasons.join(' ').match(/Rule 1/));
  // Grading flags leading the Ace by name.
  const grade = AI.gradePlay(state, 0, c('H', 14));
  assert.ok(grade.violations.join(' ').match(/Rule 1 violated/));
  assert.notEqual(grade.grade, 'optimal');
  // Pro rules off: simpler coach just cashes the Ace.
  const off = AI.coach({ ...state, professional: false }, 0);
  assert.equal(E.cardId(off.card), 'H14');
});

test('Rule 2/3: honor-extraction and singleton leads', () => {
  const kj = baseState([c('H', 13), c('H', 11), c('H', 3), c('D', 5), c('D', 6), c('C', 7), c('C', 8), c('S', 4), c('D', 9), c('C', 9)], P([[3, 0], [3, 0], [3, 0], [3, 0]]));
  assert.equal(E.cardId(AI.coach(kj, 0).card), 'H11');
  const single = baseState([c('D', 4), c('H', 9), c('H', 3), c('C', 7), c('C', 8), c('S', 4), c('S', 6), c('C', 9), c('H', 8), c('C', 5)], P([[3, 0], [3, 0], [3, 0], [3, 0]]));
  const hint = AI.coach(single, 0);
  assert.equal(E.cardId(hint.card), 'D4');
  assert.ok(hint.reasons.join(' ').match(/Rule 3/));
});

test('Rule 7/13: win cheaply with lowest beating card / smallest trump', () => {
  const state = baseState([c('H', 12), c('H', 14), c('D', 2)], P([[3, 1], [4, 3], [3, 0], [3, 0]]),
    { trick: [{ player: 1, card: c('H', 10) }], played: [c('H', 10)], plays: [{ player: 1, card: c('H', 10) }] });
  const hint = AI.coach(state, 0);
  assert.equal(E.cardId(hint.card), 'H12');
  assert.ok(hint.reasons.join(' ').match(/Rule 7/));
  assert.ok(AI.gradePlay(state, 0, c('H', 14)).violations.join(' ').match(/Rule 7 violated/));
  // Void: smallest trump steals the trick, A♠ is preserved.
  const ruff = baseState([c('S', 14), c('S', 3), c('D', 2)], P([[3, 1], [4, 3], [3, 0], [3, 0]]),
    { trick: [{ player: 1, card: c('H', 10) }], played: [c('H', 10)], plays: [{ player: 1, card: c('H', 10) }] });
  assert.equal(E.cardId(AI.coach(ruff, 0).card), 'S3');
});

test('Rules 4/5: long trump leads trump, short trump preserves A/K♠', () => {
  const long = baseState([c('S', 2), c('S', 3), c('S', 5), c('S', 7), c('S', 9), c('S', 11), c('H', 13), c('H', 4), c('D', 6), c('C', 8)], P([[4, 0], [3, 0], [3, 0], [3, 0]]));
  const lh = AI.coach(long, 0);
  assert.equal(lh.card.suit, 'S');
  assert.ok(lh.card.rank <= 11);
  assert.ok(lh.reasons.join(' ').match(/Rule 4/));
  const short = baseState([c('S', 14), c('S', 13), c('H', 10), c('H', 3), c('D', 5), c('D', 6), c('C', 7), c('C', 8), c('D', 9), c('C', 9)], P([[3, 0], [3, 0], [3, 0], [3, 0]]));
  const sh = AI.coach(short, 0);
  assert.notEqual(sh.card.suit, 'S');
  const trumpScores = AI.evaluateMoves(short, 0).filter(r => r.card.suit === 'S');
  assert.ok(trumpScores.every(r => r.reasons.join(' ').match(/Rule 5/)));
});

test('Rule 18: table total over 13 identifies a victim; under 13 shows spares', () => {
  const over = E.tableTotal(P([[3, 2], [5, 3], [4, 3], [3, 3]]), 3);
  assert.equal(over.total, 15); assert.equal(over.state, 'over'); assert.equal(over.excess, 2);
  assert.ok(over.victim === 1 || over.victim === 2); // needs 2 or 1 of 3, highest pressure
  assert.ok(over.note.match(/someone must break/));
  const under = E.tableTotal(P([[2, 0], [2, 0], [3, 0], [2, 0]]), 13);
  assert.equal(under.state, 'under'); assert.equal(under.excess, -4);
  assert.ok(under.note.match(/spare/));
});

test('Rules 16/17: attack leader through target; feed the broken player', () => {
  // Me made, target (player 1) sits second and needs 1 of 3: extraction lead through them.
  const attack = baseState([c('H', 14), c('H', 10), c('D', 2)], P([[2, 2], [4, 3], [2, 2], [5, 0]]));
  const ah = AI.coach(attack, 0);
  assert.equal(E.cardId(ah.card), 'H10');
  assert.ok(ah.reasons.join(' ').match(/Rule 6|Rule 16/));
  // Broken player winning, target needs 1: duck and feed the broken player (standard mode).
  const feed = baseState([c('H', 12), c('H', 2), c('D', 3)], P([[2, 2], [5, 1], [3, 2], [2, 2]]),
    { mode: 'standard', trick: [{ player: 1, card: c('H', 10) }], played: [c('H', 10)], plays: [{ player: 1, card: c('H', 10) }] });
  const fh = AI.coach(feed, 0);
  assert.equal(E.cardId(fh.card), 'H2');
  assert.ok(fh.reasons.join(' ').match(/Rule 17/));
});

test('Rule 10: do not burn K♠ over-trumping a broken winner', () => {
  const state = baseState([c('S', 13), c('D', 3), c('C', 4)], P([[2, 2], [3, 2], [6, 0], [3, 2]]),
    { mode: 'standard', trick: [{ player: 1, card: c('H', 10) }, { player: 2, card: c('S', 5) }],
      played: [c('H', 10), c('S', 5)], plays: [{ player: 1, card: c('H', 10) }, { player: 2, card: c('S', 5) }] });
  assert.notEqual(E.cardId(AI.coach(state, 0).card), 'S13');
  assert.ok(AI.gradePlay(state, 0, c('S', 13)).violations.join(' ').match(/Rule 10 violated/));
});

test('Rules 11/12: discard to create void; lead into known void to burn trumps', () => {
  const discard = baseState([c('D', 3), c('C', 7), c('C', 8), c('C', 9)], P([[2, 0], [3, 1], [3, 1], [3, 1]]),
    { mode: 'standard', trick: [{ player: 1, card: c('H', 14) }], played: [c('H', 14)], plays: [{ player: 1, card: c('H', 14) }] });
  assert.equal(E.cardId(AI.coach(discard, 0).card), 'D3');
  const plays = [{ player: 0, card: c('H', 14) }, { player: 1, card: c('S', 2) }, { player: 2, card: c('H', 3) }, { player: 3, card: c('H', 4) }];
  const burn = baseState([c('H', 13), c('H', 5), c('D', 4), c('D', 6), c('C', 7), c('C', 8), c('S', 4), c('D', 9)],
    P([[3, 1], [3, 1], [3, 1], [3, 1]]), { played: plays.map(p => p.card), plays });
  const bh = AI.coach(burn, 0);
  assert.equal(bh.card.suit, 'H'); // attack the void suit
  assert.ok(bh.reasons.join(' ').match(/Rule 12/));
});

test('Rule 19: bidding floor — singleton King counts zero, calls round down', () => {
  const hand = [c('H', 13), c('S', 3), c('S', 4), c('D', 4), c('D', 5), c('C', 4), c('C', 6), c('D', 7), c('C', 8), c('D', 2), c('C', 2), c('D', 3), c('C', 3)];
  const ev = E.evaluateHand(hand);
  assert.equal(ev.sure, 0);
  assert.equal(ev.suggested, 1);
  assert.ok(ev.reasons.join(' ').match(/Singleton K♥ counts as 0/));
  assert.equal(AI.aiCall(hand, 'professional'), 1);
  // A hand worth ~3.5 expected calls 3 (floor), not 4.
  const mid = [c('S', 14), c('S', 5), c('S', 4), c('H', 14), c('H', 3), c('D', 13), c('D', 4), c('D', 5), c('C', 9), c('C', 6), c('C', 3), c('H', 6), c('D', 8)];
  const mev = E.evaluateHand(mid);
  assert.equal(mev.suggested, Math.max(1, Math.floor(mev.expected)));
  assert.ok(mev.reasons[0].match(/Rule 19 floor/));
});

test('Rule 20: endgame exact count flags must-win-every and broken', () => {
  const eg = E.endgameAnalysis(P([[2, 2], [4, 2], [5, 0], [3, 3]]),
    [c('S', 14), c('H', 14)], [c('S', 13), c('D', 4)], []);
  assert.ok(eg.isEndgame);
  assert.equal(eg.tricksRemaining, 2);
  assert.equal(eg.trumpsUnseen, 11);
  assert.ok(eg.pressure[1].mustWinEvery);
  assert.ok(eg.pressure[2].broken);
  assert.ok(eg.lines.join(' ').match(/must win EVERY/));
});
