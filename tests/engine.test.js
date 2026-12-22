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
