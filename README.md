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

## Trainer features

- **Counting dashboard** (toggleable): per suit — played count, your count, unseen count,
  senior-most remaining card, best unseen card, and the full list of played ranks.
- **Call-pressure panel:** who needs what, who is broken/made, who must be broken now.
- **Void & inference tracker:** proven voids per opponent and whether they can still hold trump.
- **Coach:** suggested call with reasoning during bidding; a hint button on your turn that
  recommends a card and explains it using counts, masters and call pressure; and instant
  efficiency feedback after every card you play (optimal / acceptable / wasteful).
- **Memory quiz:** counters blur out and you're quizzed from memory — spades unseen, master of
  a suit, who is void where — with score and streak tracking.
- **Trick log & review**, strategy guide panel, difficulty selector
  (Casual / Sharp / Professional), AI speed, rules toggle, counter/coach toggles.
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
hand evaluation, call pressure, full AI-vs-AI rounds in both rule modes (legal play,
13 tricks, correct scoring), and coach/grading behaviour.
