# P.K gameplay verification

The starting point was `c72f773` on `codex/revamp-phenom-ui` plus the existing local Crystal service work. The checks below cover the local working tree with Next.js 16.5.1. The public site and production balances were untouched. All chips, accounts and rooms used in the tests were synthetic.

## Results by priority

| Priority | Status | Finding and verification |
| --- | --- | --- |
| 1. Solo setup | Fixed | All four poker variants and Mixed start with one player and five active bots. Six pre-posting buy-ins of 10,000 total 60,000. Heads-up, short stacks, exclusion, manual rebuys and six five-card draws passed. |
| 2. Turns and numbering | Fixed panel progression and disconnected-player fallback. Unreproduced solo auto-fold and counter jump. | The old solo timeout advanced the next deal. There was no timed solo fold or keyboard Fold shortcut. Panels left bots and deals running. The old Mixed header showed rotation progress without the global hand. The new timer and hand identity passed clock, duplicate and reconnect checks. |
| 3. Log and history | Fixed | Results opens the current or previous action log. History expands completed hands after reload. Shared events have sequence, session, hand, street, source, actor and contribution data, plus the resulting pot. Only board and exposed Stud values enter those events. |
| 4. Bot decisions | Changed and measured | Seeded comparisons are below. All 180 full-hand policy runs across three difficulties and four variants ended legally with the original table total. Decisions were unchanged when hidden cards were replaced and the deck removed. |
| 5. Information and navigation | Fixed UI and exit gaps. Settlement accounting and ties already worked. | Tested live draw labels, visible-card zoom, Chips/BB, confirmations, ledger snapshots, queued departure, inactive wallet controls, active local transfers and the invite QR. |

## Reproduction notes

All cases below use the same baseline and local build identified above. Times refer to the game clock or the stated synthetic test clock.

| Mode and point in the hand | Steps and observations |
| --- | --- |
| Solo Hold’em, Omaha, Stud, Draw and Mixed at first deal | Start a new game with empty preferences and open Results. The previous code assigned the player 11,325 and left Viper, Wes and Ken sitting out. The new stack selector multiplies 50, 100 or 200 by the game BB of 100. Standalone Stud lists chips, ante 10 and bring-in 50. Mixed carries one chip stack across changes. Unused seats have no buy-in or cards. |
| Heads-up and six-handed Draw | Start with one opponent, check the dealer posts the small blind and acts first before the draw, then check that rotation skips eliminated seats. With six players, replace five cards at each seat. Earlier discards replenish the stub only on exhaustion. The original hand of the current drawer and all held cards are excluded. No duplicate live cards were found. |
| Solo Hold’em, opening turn and settlement | Choose one opponent and 30 seconds. Open Results at seven seconds, advance the fake clock by 20 seconds and open Log. Repeat with Chat, Settings → Appearance, manual Pause, rapid opens and closes and synthetic page hide/show. Seven seconds remained. Five seconds triggered the warning. The timeout folded once when facing a bet. The notice survived the automatic deal. A held deal also resumed from its remaining time. Unlimited remains the default. |
| Solo Draw and Mixed over 24 hands each | Use seeded deals, call or check and stand pat. At each street compare the global hand number, last settled hand and history. Pause during the countdown. Both sequences ran 1–24, with a single settlement per deal. The tests also cover failed deals, all four deal delays, stale turns, the check fallback and an all-in draw standing pat. No original solo numbering skip was reproduced. |
| Friends Hold’em, guest heartbeat absent for 25 seconds | Have the host call to the guest big blind and stop the guest heartbeat. The old host forced a fold even with a free check. The host now checks, folds against a raise, or stands pat on a draw, and records the cause. Connected friends have unlimited decisions. Their information panels keep the shared game running. |
| Solo Hold’em, blind before settlement | Open Results before the first action. Behind plus committed equals buy-in. The legacy examples 5,149 + 50 and 3,901 + 100 give 5,199 and 4,001. Net stays zero before settlement. Net uses settled chips plus chips taken out minus all buy-ins. The exact-net test for +300, +100, +100, −500 returned ranks 1, 2, 2, 4. |
| Hold’em, all-in and multiway settlement | With 50 already in and 10,100 behind, the unit fixture gives 10,100 added, 10,150 total, zero behind. The browser uses the fresh 10,000 stack and shows 9,950 to add. Other cases check short calls, Omaha caps, folds without showdown, a 300 main award, a split 200 side pot and a 100 uncalled return. Historical rows separate gross payout and net. |
| All poker variants at settlement and refresh | Open Results → Action log, finish the hand, reload, then open History → session → hand. The old ledger held financial summaries only. The browser recovered a detailed hand and then displayed the unavailable-details message for a simulated old row. Unit fixtures covered every variant, before/after Draw, returns and split pots. |
| Stud and Mixed, two browsers | Create a practice room and re-open Invite on the live table. Decode the generated SVG and check the link uses `/poker-app/?room=` plus only the six-character code. Check both players on third to seventh street, reload the guest on fifth, inspect the room payload, active log, zoom and accessible card names, then reach showdown and fold the next hand. Both players saw the exposed cards and backs before showdown. No private card values were found in the other player’s log or zoom. |
| Mixed, Stud → Draw → exit | Fold in Stud, let the deal timer run, call/check, draw one card per player, then open each log. Six accepted events covered the two posts, two bets or checks and two draws. No card values appeared in the shared Draw log. Both local caches had separate before/after cards. The guest navigated to the lobby, the host applied the legal action, and one receipt was produced. |
| Hold’em, Omaha and Stud with cards still to come | Test overlapping straight and flush outs, river suppression, two private cards in Omaha and four visibly unavailable Stud outs. These are single-card improvements. The calculation uses visible information, so unseen cards may still be unavailable. |
| Wallet, default build and separate loopback build | The default build shows the existing coin artwork and removes unusable controls. Deposit and Withdraw were absent. Two local verified accounts with matching names tested a dropped transfer reply, one receipt, one credit, a daily refill, joining a Stud table, reconnecting without a second debit, and two returns totalling 25,000. Server tests cover insufficient funds, six seats, a refused seventh seat, stale requests, rollback and offline handling. Practice chips never fund a wallet. |

## Bot comparison

The same six-seat fixtures and seeded cards were fed to the original policy from `c72f773` and the new Normal policy. Run `npm run test:bots` to repeat the new measurements. Seeds are 2401 for deals, 119 for policy decisions and 51 for the Draw sample. The Stud filter uses the best five of seven cards and retains only one pair of sevens or lower. The fixed-board cases repeat a single texture to measure policy variation. These are decision checks, not a measure of win rate.

| Situation | Original | Current |
| --- | ---: | ---: |
| Hold’em, next early seat facing 300 | 500/500 calls (100%) | 42/500 calls (8.4%), 6 raises |
| Hold’em facing a reraise to 1,200 | 29/500 calls (5.8%) | 21/500 calls (4.2%) |
| Flopped set, 1,200 pot, mean size when betting | 8.3% pot, 500 bets | 46.1% pot, 418 bets |
| Omaha two pair, coordinated river, facing 950 into 1,200 | 500/500 calls | 0/500 calls |
| Stud low pair on seventh, facing 900 into 1,200 | 86/86 calls | 0/86 calls |
| 2–7 Draw, cards replaced in 500 hands, counts for 0 / 1 / 2 / 3 / 4 / 5 | 58 / 198 / 174 / 64 / 6 / 0 | 57 / 198 / 243 / 2 / 0 / 0 |

Separate low-price tests call with both vulnerable categories. The six-handed pressure scenarios are deliberately severe. The bot policy is heuristic and may still fold too often in some spots.

## Repeat the checks

With dependencies installed, Chrome available and no Crystal client variables set, run the following from the repository root.

```sh
npm test
npm run lint
node_modules/.bin/tsc --noEmit
npm run build
GITHUB_PAGES=true npm run build
npm run test:bots
npm run test:browser
```

All 102 repository tests passed. Lint, TypeScript and both static builds passed. The Chrome scripts intercept requests and serve the Pages export from the local `out` folder. Friends rooms use an in-memory conditional-write and timestamp simulation. Screenshots go to `build/gameplay` or a directory specified by `PK_SHOTS`. The [local service guide](server/README.md) covers the separate Firebase Auth emulator and SQLite checks.

Browser coverage included English Midnight at 390×844 and 320×568, a 951×585 resize, Traditional Chinese Cloud at 1366×820, and two independent room contexts at 382×585 and 951×585. The tests used simulated page lifecycle events. Physical iPhone hardware, Safari suspension, camera scanning and live network behavior remain unverified. The QR was decoded programmatically. Friends rooms still rely on the original trusted host. Keep the host tab open or resume on the original browser. Private history is local to the browser that saw the cards and cannot recreate missed or erased cards. Clearing local history removes that cache.
