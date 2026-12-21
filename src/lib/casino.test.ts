import test from "node:test";
import assert from "node:assert/strict";
import { createTable } from "./rounds";
import { casinoAction, casinoTick, type Move } from "./casino";
import { bankerDraw, bigRoad, baccaratReturn } from "./baccarat";
import { total, choices } from "./blackjack";
import { type GameState } from "./game";
import { mulberry32 } from "./cards";

function table(mode: "blackjack" | "baccarat", ...ranks: number[]) {
  const s = createTable(mode, false, undefined, 0, mulberry32(10));
  s.deck.push(...ranks.reverse().map((rank) => ({ rank, suit: "s" as const })));
  return s;
}
const bet = { type: "bet", amount: 100, side: "player" } as const;
const move = (s: GameState, m: Move) =>
  casinoAction(s, 0, m, s.casino!.serial, 10, true);
const blackjack = (...r: number[]) => move(table("blackjack", ...r), bet);
test("natural, peek, insurance, push, dealer soft 17 and bust", () => {
  assert.equal(
    total([
      { rank: 14, suit: "h" },
      { rank: 14, suit: "c" },
      { rank: 9, suit: "s" },
    ]),
    21,
  );
  assert.equal(blackjack(14, 9, 13, 8).players[0].stack, 5150);
  assert.equal(blackjack(14, 10, 13, 14).players[0].stack, 5000);
  const s = blackjack(9, 14, 9, 13);
  assert.equal(s.casino!.phase, "insurance");
  assert.equal(s.casino!.dealer.length, 1);
  assert.equal(move(s, { type: "insurance" }).players[0].stack, 5000);
  assert.equal(move(s, { type: "decline" }).players[0].stack, 4900);
  const soft = move(blackjack(10, 14, 8, 6, 4), { type: "insurance" });
  const end = move(soft, { type: "stand" });
  assert.equal(end.casino!.dealer.length, 2);
  assert.equal(end.players[0].stack, 5050);
  assert.equal(
    move(blackjack(10, 9, 8, 8, 10), { type: "hit" }).casino!.bets[0].hands[0]
      .result,
    "bust",
  );
  assert.equal(
    move(blackjack(5, 6, 6, 10, 10, 10), { type: "double" }).players[0].stack,
    5200,
  );
});
test("split aces, split 21 even money, double after split and maximum four hands", () => {
  const aces = move(blackjack(14, 10, 14, 7, 10, 9), { type: "split" });
  assert.equal(aces.players[0].stack, 5200);
  const pair = move(blackjack(8, 10, 8, 8, 3, 10, 10), { type: "split" });
  const doubled = move(pair, { type: "double" });
  assert.equal(move(doubled, { type: "stand" }).players[0].stack, 5200);
  let s = blackjack(8, 9, 8, 9, 8, 8, 8, 8, 8, 8);
  for (let i = 0; i < 3; i++) s = move(s, { type: "split" });
  assert.equal(s.casino!.bets[0].hands.length, 4);
  assert.ok(!choices(s.casino!, s.casino!.bets[0], 5000).includes("split"));
  assert.equal(move(s, { type: "split" }), s);
});
test("six deck shoe, independent seats, stale actions, auto stand and no repeat wagers", () => {
  const s = table("blackjack", 10, 9, 10, 10, 8, 8);
  assert.equal(s.deck.length - 6, 312);
  s.players[1].sittingOut = false;
  const first = casinoAction(s, 0, bet, 0, 0);
  assert.equal(casinoAction(first, 0, bet, 0, 1), first);
  const dealt = casinoTick(casinoAction(first, 1, bet, 1, 5), 15000);
  assert.equal(dealt.toAct, 0);
  const other = casinoTick(dealt, dealt.deadline!);
  assert.equal(other.toAct, 1);
  const done = casinoTick(other, other.deadline!);
  assert.deepEqual(
    done.players.slice(0, 2).map((p) => p.stack),
    [5100, 4900],
  );
  assert.equal(casinoTick(done, done.deadline! - 1), done);
  const next = casinoTick(done, done.deadline!);
  assert.equal(next.casino!.bets.length, 0);
  assert.equal(next.players[0].stack, 5100);
});
test("every banker third-card combination and Player stands", () => {
  const draws = [
    "0123456789",
    "0123456789",
    "0123456789",
    "012345679",
    "234567",
    "4567",
    "67",
    "",
    "",
    "",
  ];
  for (let n = 0; n <= 9; n++) {
    assert.equal(bankerDraw(n), n <= 5);
    for (let j = 0; j <= 9; j++)
      assert.equal(bankerDraw(n, j), draws[n].includes(String(j)));
  }
});
test("eight decks, betting lock, natural, tie, commission and road", () => {
  const s = table("baccarat", 14, 8, 8, 14);
  assert.equal(s.deck.length - 4, 416);
  assert.equal(casinoAction(s, 0, bet, 0, 15000), s);
  const done = casinoTick(move(s, bet), 15000);
  assert.equal(done.casino!.natural, true);
  assert.equal(done.casino!.dealer.length, 2);
  assert.deepEqual(done.casino!.road, ["tie"]);
  assert.equal(done.players[0].stack, 5000);
  assert.equal(baccaratReturn("banker", 20, "banker"), 39);
  assert.equal(baccaratReturn("tie", 100, "tie"), 900);
  assert.equal(baccaratReturn("banker", 100, "tie"), 100);
  const third = casinoTick(move(table("baccarat", 2, 2, 2, 14, 8), bet), 15000);
  assert.equal(third.casino!.player.length, 3);
  assert.equal(third.casino!.dealer.length, 2);
  const cells = bigRoad([
    "tie",
    "player",
    "tie",
    "banker",
    "banker",
    ...Array(5).fill("banker"),
    "player",
  ]);
  assert.equal(cells[0].ties, 2);
  assert.equal(cells[7].y, 5);
  assert.equal(cells[7].x, 2);
  assert.equal(cells[8].x, 2);
  assert.equal(cells[8].y, 0);
});

test("reject unaffordable, fractional, duplicate, late and out-of-turn wagers and decisions", () => {
  const s = table("blackjack", 8, 10, 8, 7, 2, 3);
  for (const amount of [-10, 0, 5, NaN, 1.5, 5010]) {
    assert.equal(move(s, { ...bet, amount }), s);
  }
  const playing = move(s, { ...bet, amount: 5000 });
  assert.equal(move(playing, { type: "double" }), playing);
  assert.equal(move(playing, { type: "split" }), playing);
  assert.equal(move(playing, bet), playing);
  assert.equal(
    casinoAction(playing, 1, { type: "hit" }, playing.casino!.serial, 11),
    playing,
  );
  const drawn = move(playing, { type: "hit" });
  assert.equal(
    casinoAction(drawn, 0, { type: "hit" }, playing.casino!.serial, 12),
    drawn,
  );
  assert.equal(move(drawn, { type: "refill" }), drawn);
  const loss = move(blackjack(10, 10, 9, 10), { type: "stand" });
  assert.equal(loss.players[0].stack, 4900);
});
test("banker commission, persistent history and shoe replacement", () => {
  const s = table("baccarat", 2, 4, 3, 5);
  const round = casinoTick(move(s, { ...bet, side: "banker" }), 15000);
  assert.equal(round.players[0].stack, 5095);
  round.deck.length = 13;
  const next = casinoTick(round, 20000, mulberry32(1));
  assert.equal(next.deck.length, 416);
  assert.deepEqual(next.casino!.road, []);
  assert.deepEqual(next.casino!.records, [
    { round: 1, side: "banker", player: 5, banker: 9 },
  ]);
});
