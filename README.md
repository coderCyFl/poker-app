# P.K

English and Traditional Chinese play-chip tables, built with Next.js static export. Nothing in the app handles cash or redeemable balances.

## Running and publishing

Use Node 24.12+ for all local features (the Pages job uses Node 24), then run `npm ci`, `npm run dev`, `npm test` and `npm run lint`. A local `npm run build` exports to `out/`. Use `GITHUB_PAGES=true npm run build` to include the existing `/poker-app` base path. The Pages workflow tests, builds and deploys pushes to main. The default export keeps transfers off. See the [bilingual player guide](WALLET.md), [wallet service and deployment checklist](server/README.md) and [gameplay verification report](GAMEPLAY-QA.md).

Rooms use the existing Firebase Realtime Database URL. To use a separate test instance set `NEXT_PUBLIC_FIREBASE_DATABASE_URL` before starting or building. Keep listing the rooms collection denied. Individual rooms need the existing read and conditional write access at `/rooms/{code}`. Do not commit credentials. The app uses browser storage and Web Crypto on HTTPS or localhost. Rejoin with the original browser and room code.

## Poker

Tap a poker title to change opponents, difficulty, equal buy-in and decision time before playing. Quick play uses the saved settings. The default is five bots, Normal, 100 BB and unlimited decisions. These practice chips stay at the table. Solo timers, bots and automatic deals stop behind information panels or while the page is hidden. The optional 30-second clock checks when possible, folds when facing a bet, and stands pat during the draw. Betting and confirmation controls keep this clock running.

Open Results → Action log for the current or preceding hand. Use History for earlier completed hands. Amounts in the log and confirmations are chips. Settings can switch the table to BB where applicable. Tap or focus and activate revealed cards to enlarge them.

A completed hand shows gross awards excluding uncalled returns. Uncontested wins keep private hands hidden. After five seconds the next deal rotates the button, preserving balances, session time and the latest 100 completed hands of history. The host or solo player can pause between deals. Guests can sit out or sit in between hands. A zero balance requires an explicit buy-back for the original solo amount or 5,000 in a room. The solo game waits for its human, and no poker game deals with fewer than two funded seats.

Custom Mixed Poker uses the existing no-limit Hold’em, pot-limit Omaha high, no-limit seven-card Stud with ante and bring-in, and no-limit 2–7 single draw. Select at least two. The first selected game starts. A rotation lasts one, three or six hands (default six), or one orbit measured by funded active seats at the start of the block. Random selects a different included game for the next block. The host publishes that choice in advance. The button advances across switches, including Stud. See the in-game settings for recent results.

* [PokerStars H.O.R.S.E.](https://www.pokerstars.com/poker/games/horse/) uses fixed-limit Hold’em, Omaha high/low, Razz, Stud and Stud high/low.
* [PokerStars 8-Game](https://www.pokerstars.com/poker/games/8-game/) adds limit triple draw, no-limit Hold’em and pot-limit Omaha to those games. Its six-hand cash rotation inspired the default here.
* [WSOP Dealer’s Choice](https://www.wsop.com/news/tournament-director-jack-effel-talks-dealer-s-choice-event/) rotates the right to select the game. Here the host configures a custom schedule before play. The app does not implement those three named formats.

## Casino table rules

Each participant explicitly confirms one wager per betting window. The table waits 15 seconds, renewing an empty window without dealing. Solo blackjack deals immediately on confirmation. Settlement lasts five seconds. No automatic bets are placed. Each balance starts at 5,000. If below the smallest chip, an optional refill adds 5,000 without removing any remainder.

### Blackjack

A six-deck shoe is shuffled before a new deal when fewer than 156 cards remain. The minimum and step are 10 chips. Each player competes independently against a shared dealer. The dealer checks for blackjack before player actions, after offering half-stake insurance against an ace. Insurance pays 2:1. Original two-card blackjack pays 3:2, ordinary wins pay even money and a push returns the bet. The dealer stands on all 17s. Double on any first two cards including after splitting. Split equal ten-values or equal ranks up to four hands, with one extra card per split ace and no resplitting aces. A split 21 is an ordinary win. No surrender. Insurance times out after 15 seconds and declines. A 30-second action timeout stands.

[New York’s published blackjack rules](https://www.law.cornell.edu/regulations/new-york/9-NYCRR-4620.5) cover split aces, insurance and split 21. For doubles and resplits this table uses the more permissive options in [Wizard of Odds’ blackjack variations](https://wizardofodds.com/games/blackjack/rule-variations/) with the requested six decks.

### Punto Banco

Eight decks, no side bets. Wagers use multiples of 20 for exact whole-chip commission. Net odds are 1:1 Player, 0.95:1 Banker and 8:1 Tie. Ties return both main bets. The last digit decides the score. Naturals of eight or nine stop the draw. Otherwise Player draws on 0–5. With Player standing, Banker draws on 0–5. With a third Player card, Banker draws on 0–2, on 3 except against 8, on 4 against 2–7, on 5 against 4–7, and on 6 against 6–7. Banker stands on 7. The app omits the physical burn and cut card ceremony and starts a new shoe below 14 remaining cards.

Bead Plate records every result down six rows. Big Road groups runs, moves right at the bottom or an obstruction and counts ties on the preceding cell. Initial ties attach to the first decisive result. Roads reset each shoe. The recent results list keeps the last 100 rounds. References include [Colorado’s baccarat rules](https://www.law.cornell.edu/regulations/colorado/1-CCR-207-1-28) and [Wizard of Odds’ drawing table](https://wizardofodds.com/games/baccarat/).

## Room synchronization

Only the original host processes queued moves, settles and deals. Keep the host tab active. Closing it suspends processing until it returns. The room holds one deadline and clients estimate clock offset using Firebase server timestamps. Polling and background tab throttling may delay updates. After 25 seconds without a guest heartbeat the host skips that seat on the next deal. A disconnected poker actor checks when free, folds when facing a bet or stands pat on a draw. Immediate exit queues a fold for the next legal betting turn. All-in claims remain eligible. Leaving after the hand keeps decision controls available until settlement. Existing casino wagers still settle. Returning players retain their seats. The host bundle encrypts the remaining shoe and dealer hole card. Blackjack player cards are face up. Poker private hands and chat continue to use per-seat encryption.

Conditional writes protect against racing updates in normal clients. The room trusts the host browser and existing Firebase access rules. This is a friends-only play-chip model without a server-side referee or host migration.

## P.K Orbit

Each browser stores its own appearance, sound, animation and play-speed preferences. The initial deal delay is five seconds. Hosts can select 3, 5, 8 or 12 seconds for subsequent settlements. The game remains a static site. Safe-area insets, viewport height, short-screen side controls and viewport segments adapt the same session when a device resizes. Web browsers cannot directly read native UIKit hinge or camera APIs.

### Results and retention

The host writes the settled balances, hand number, withdrawals and next deadline together using the existing room ETag. Session and participant UUIDs distinguish visits, even with repeated nicknames or seat numbers. Each session and hand number pair identifies one settlement. The ledger starts at actual stacks, including posted chips on an open hand. Older rooms start a marked incomplete ledger at the first known balance. Net equals settled stack plus withdrawals minus starting stack and all refills. During an open hand, no wager is booked as a loss. Poker uses the engine's final stacks, including side pots and unmatched returns. House games use the exact opposite of all participant changes for the house. Ten-chip blackjack and twenty-chip baccarat increments allow exact integer payouts and commissions without rounding.

Results, individual receipts and older history pages use the existing per-seat encryption. The live table keeps up to 24 recent hands and publishes a random page reference only after writing the encrypted previous 20 under a separate `/rooms/pk-{uuid}` object. Reads request just the participant's copy. A newly seated player cannot open archives made before that player joined. If rules block those objects the table keeps the tail in the encrypted room instead. Do not enable collection listing. Keep the trusted-host and invite-code restrictions above. Existing room claims are browser-based, not server-authenticated accounts.

History on this device keeps settlements and their public events in pages of 20. A separate participant and hand record stores your own cards, your pre-draw hand when observed, and cards revealed at showdown. Anyone with access to this browser profile may be able to read this data. Use History to clear it on shared devices. The browser keeps these records until cleared or browser storage is exhausted or removed. Clearing it leaves the shared room, keys and preferences intact. Shared entries have the database's retention lifetime. A former participant gets the exit snapshot, including a pending receipt recovered by reopening the room on the original browser. A host who cashes out can keep the dealer tab open or resume to host again. Closing that tab pauses the room until the host returns. Refreshing solo play preserves the recorded results, but does not restore an unfinished private deal.
