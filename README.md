# ♠ Call Break Trainer — Nepali Rules Simulator

A visual **Nepali-style Call Break** simulator and professional trainer. You play against
three AI opponents, see only your own 13 cards, and train the skill that actually decides
Call Break: **counting cards and breaking other players' calls**.

Dependency-free static web app (HTML/CSS/vanilla JS) — works offline and on GitHub Pages.

## Play it

- **Locally:** open `index.html` in a browser, or serve the folder:
  ```bash
  python3 -m http.server 8000   # then visit http://localhost:8000
  ```
- **GitHub Pages:** repo → **Settings → Pages → Build and deployment → Deploy from a branch**,
  choose `main` / `/ (root)`, save. The app will be live at
  `https://bivekpara.github.io/callbreakmuse/`.

## Rules implemented

- 4 players, 52 cards, 13 each. **Spades ♠ are always trump.** 5-round match, dealer rotates.
- Each round everyone **calls** (bids) 1–13 tricks, starting left of the dealer, who also leads
  the first trick.
- **Nepali must-win rule (default):** if you can beat the current winning card you **must** —
  follow suit higher if able; if void in the led suit you must trump, over-trumping if able.
  Only when you cannot beat the winner may you duck in suit or discard.
  A **Standard follow-suit** mode is available in the Rules selector for comparison.
- **Scoring:** make your call → `+call + 0.1` per extra trick; fail → `−call`.
  (So breaking a call of 5 swings 10 points — hence the name *Call Break*.)

## The counting strategy (what the trainer teaches)

1. **Trumps first, always.** There are 13 spades. After every trick, update
   *played → unseen*, and always know the senior-most spade still out.
2. **Master ladder.** In every suit walk A → K → Q → J …: the highest card not yet played is
   the boss ("master"). If you hold it, that suit is a certain trick unless trumped.
3. **`unseen = 13 − played − mine`.** That tells you exactly how many of a suit the opponents
   still hold. When unseen hits 0 the suit is finished — leading it forces trumps/discards.
4. **Void flags.** A player who fails to follow suit is void there. Under must-win rules they
   will be forced to trump that suit's leads — predict it, exploit it, don't feed your master
   into it.
5. **Call-pressure arithmetic.** Always know who needs how many of the remaining tricks.
   A rival who needs exactly 1 late must be broken *now*; a rival who must win every remaining
   trick can be beaten by taking any single one.
6. **Win cheap, lose cheaper.** Must-win forces you to beat cards — beat them with the cheapest
   card that does the job. When you can't win, shed your lowest card, ideally creating a void.
7. **Bid honestly.** Count sure tricks (aces, guarded kings, high trumps) + ~0.4 per small
   trump/void. Over-calling costs your whole call; extra tricks pay only +0.1. Torn? Call one less.


## The 20 professional ground rules

These are not game rules — they are habits professional players use to break
calls. With the **Pro rules** toggle on (default), every rule genuinely
affects play: the AI scores its moves by them, the coach names them in its
reasoning (e.g. *"Rule 1: Don't lead the Ace — lead 10♥ to extract J/Q/K"*),
and grading flags violations by number. Turn Pro rules off for the simpler
pre-rules AI/coach.

**Leading**
1. **Don't lead the Ace** — AI/coach lead the 10/J under a side Ace to extract
   J/Q/K; the Ace is cashed early only when the suit is long and void-trump
   risk is high, when desperate, or in the endgame. Grading flags Ace leads
   when an extraction card was available.
2. **Honor-extraction lead** — 10/J from K-J-x and Q from A-Q-x are preferred leads.
3. **Lead low from a short suit** — singleton/doubleton lows are led to create voids.
4. **Lead trump when long** — 5+ spades: small/mid trump leads drain opponents.
5. **Never lead trump when short** — 2–3 spades: A/K♠ leads are heavily penalised.
6. **Lead through the target** — high leads into the seat before the target are bonused;
   leading a suit the target is void in is penalised (it feeds their trump).

**Following**
7. **Win as cheaply as possible** — cheapest beating card bonused, overpaying
   penalised and flagged in grading.
8. **Play losers while you have a choice** — low hopeless cards are shed early.
9. **Don't waste a master** — unpromoted Q/J/K are not volunteered into unseen
   A/K; throwing a master under a trick is flagged.
10. **Don't over-trump irrelevant tricks** — big spades on tricks a broken/safe
    player already wins are penalised and flagged.
11. **Discard to create a void** — discards come from the shortest suit, never masters.

**Trump & void**
12. **Force void players to burn big trumps** — leads into known voids are bonused
    (higher card, bigger bonus); trumping in front of a void player forces an over-trump.
13. **Small trump, big purpose** — smallest spade steals side tricks; A/K♠ are
    preserved for breaking calls/endgame.
14. **Attack the void, protect the master** — void suits are attacked repeatedly;
    leading a promoted master into a known void is cautioned.

**Breaking calls**
15. **Bank your call first, then hunt** — winning value scales with how much you
    still need; once made, cheap tricks are devalued (+0.1).
16. **Once safe, attack the leader** — a target (urgent needer → table-total
    victim → round leader) is chosen and leads/wins that deny them are bonused;
    ducking into their made call is flagged.
17. **Feed the broken player** — ducking to a broken winner, and low leads to a
    broken player seated before the target, are bonused when it starves the target.
18. **Read the table total** — `tableTotal()` in the engine plus a UI panel:
    calls over 13 name a likely victim to squeeze; under 13 shows spare tricks.

**Bidding & endgame**
19. **Call the floor, not the ceiling** — hand evaluation counts sure tricks +
    half the maybes, rounded down; side Aces discounted in long suits, singleton
    King = 0, trump length valued. AI calls use the same floor.
20. **Endgame exact count** — last 4 tricks: an endgame panel (exact trumps,
    masters, voids, who must win what) and coach lines with the forced arithmetic.

## Trainer features

- **Counting dashboard** (toggleable): per suit — played count, your count, unseen count,
  senior-most remaining card, best unseen card, and the full list of played ranks.
- **Call-pressure panel:** who needs what, who is broken/made, who must be broken now.
- **Void & inference tracker:** proven voids per opponent and whether they can still hold trump.
- **Coach:** suggested call with reasoning during bidding; a hint button on your turn that
  recommends a card and explains it using counts, masters and call pressure; and instant
  efficiency feedback after every card you play (optimal / acceptable / wasteful).
- **Table-total panel (Rule 18)** and **endgame panel (Rule 20, last 4 tricks)**, plus a
  **Pro rules toggle** and the full 20-rule strategy guide in the sidebar.
- **Memory quiz:** counters blur out and you're quizzed from memory — spades unseen, master of
  a suit, who is void where — with score and streak tracking.
- **Trick log & review**, strategy guide panel, difficulty selector
  (Casual / Sharp / Professional), AI speed, rules toggle, counter/coach/Pro-rules toggles.
- Match and settings persist in `localStorage`.

The AI opponents use the same counting evaluation as the coach (played cards, masters,
inferred voids, call pressure) — they never peek at your hand. Professional AI always plays
the counting-optimal card; Casual sometimes blunders so you can learn.

## Project layout

| File | Purpose |
|---|---|
| `index.html` | Page structure |
| `styles.css` | Card-table design, CSS playing cards |
| `engine.js` | Pure game logic: deck, legal moves (Nepali/standard), counting, voids, call pressure, hand evaluation, scoring |
| `ai.js` | Counting-based AI opponents + coach + play grading |
| `app.js` | UI, match flow, trainer panels, quiz, persistence |
| `tests/engine.test.js` | Automated tests (Node's built-in test runner, no dependencies) |

## Tests

```bash
node --test tests/engine.test.js
```

Covers dealing, Nepali must-win legality (beat in suit, trump in, over-trump, duck when
unable), standard mode, trick winners, counting/master ladder, void inference, scoring,
hand evaluation (Rule 19 floor, singleton King = 0), call pressure, table total (Rule 18),
endgame analysis (Rule 20), targeted professional-rule scenarios (Rules 1–17: extraction
leads, cheap wins, trump length, feeding the broken player, void attacks, violation
grading, Pro-rules toggle), and full AI-vs-AI rounds in both rule modes (legal play,
13 tricks, correct scoring). 24 tests in total.
