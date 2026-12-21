# Chin’s Poker App

English and Traditional Chinese play-chip tables, built with Next.js static export. Nothing in the app handles cash or redeemable balances.

## Running and publishing

Use Node 22, then run `npm ci`, `npm run dev`, `npm test` and `npm run lint`. A local `npm run build` exports to `out/`. Use `GITHUB_PAGES=true npm run build` to include the existing `/poker-app` base path. The Pages workflow tests, builds and deploys pushes to main. No new dependencies or services are required.

Rooms use the existing Firebase Realtime Database URL. To use a separate test instance set `NEXT_PUBLIC_FIREBASE_DATABASE_URL` before starting or building. Keep listing the rooms collection denied. Individual rooms need the existing read and conditional write access at `/rooms/{code}`. Do not commit credentials. The app uses browser storage and Web Crypto on HTTPS or localhost. Rejoin with the original browser and room code.

## Poker

A completed hand shows gross awards excluding uncalled returns. Uncontested wins keep private hands hidden. After five seconds the next deal rotates the button, preserving balances, session time and the latest 100 completed hands of history. The host or solo player can pause between deals. Guests can sit out or sit in between hands. A zero balance requires an explicit 5,000-chip buy-back. The solo game waits for its human, and no poker game deals with fewer than two funded seats.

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

Only the original host processes queued moves, settles and deals. Keep the host tab active. Closing it suspends processing until it returns. The room holds one deadline and clients estimate clock offset using Firebase server timestamps. Polling and background tab throttling may delay updates. After 25 seconds without a guest heartbeat the host skips that seat on the next deal. A disconnected poker actor folds on a betting turn or stands pat on a draw. Existing casino wagers still settle. Returning players retain their seats. The host bundle encrypts the remaining shoe and dealer hole card. Blackjack player cards are face up. Poker private hands and chat continue to use per-seat encryption.

Conditional writes protect against racing updates in normal clients. The room trusts the host browser and existing Firebase access rules. This is a friends-only play-chip model without a server-side referee or host migration.
