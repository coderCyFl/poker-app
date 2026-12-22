import test from "node:test";
import assert from "node:assert/strict";
import { chooseBotAction, chooseDiscards } from "./bots";
import { mulberry32, type Card } from "./cards";
import { applyAction, maxRaiseTo, minRaiseTo, potTotal } from "./game";
import { createTable } from "./rounds";
import { variants } from "./variants";
const cards = (s: string): Card[] =>
  s
    .split(" ")
    .map((c) => ({ rank: "--23456789TJQKA".indexOf(c[0]), suit: c[1] as "s" }));
test("draw pat, break pairs, flush, straight and high ace, keep a strong three-card low", () => {
  for (const [s, n] of [
    ["7h 5d 4s 3h 2c", 0],
    ["7h 5d 4s 3h 3c", 1],
    ["7h 5h 4h 3h 2h", 1],
    ["6s 5h 4c 3h 2h", 1],
    ["As 5h 4c 3h 2h", 1],
    ["As Qh 4c 3h 2h", 2],
  ] as const) {
    assert.equal(chooseDiscards(cards(s)).length, n, s);
  }
});
test("all difficulty levels use legal bets at every street and ignore hidden cards", () => {
  for (const difficulty of ["easy", "normal", "hard"] as const)
    for (const variant of variants) {
      const rng = mulberry32(96),
        policy = mulberry32(512);
      for (let n = 0; n < 15; n++) {
        let g = createTable(variant, false, undefined, 10, rng, {
          difficulty,
          buyIn: 50,
        });
        for (let i = 0; g.toAct !== null && i < 120; i++) {
          const id = g.toAct,
            seed = Math.floor(policy() * 1e6);
          const a = chooseBotAction(g, id, mulberry32(seed));
          const masked = {
            ...g,
            deck: [],
            players: g.players.map((p) => ({
              ...p,
              hole: p.hole.map((c, i) =>
                p.id === id || (variant === "stud" && i >= 2 && i < 6)
                  ? c
                  : { rank: 14, suit: "h" as const },
              ),
            })),
          };
          assert.deepEqual(chooseBotAction(masked, id, mulberry32(seed)), a);
          if ("amount" in a) {
            assert.ok(a.amount <= maxRaiseTo(g, id));
            assert.ok(
              a.amount >= minRaiseTo(g) ||
                a.amount === g.players[id].stack + g.players[id].bet,
            );
          }
          const after = applyAction(g, id, a, rng, "bot");
          assert.notEqual(after, g);
          g = after;
          assert.equal(
            g.players.reduce((sum, p) => sum + p.stack, potTotal(g)),
            30000,
          );
        }
        assert.equal(g.street, "showdown");
      }
    }
});
test("coordinated Omaha two pair can still call a low price", () => {
  const g = createTable("omaha", false, undefined, 1, mulberry32(10));
  g.board = cards("9h 8h 7h Ks 3c");
  g.street = "river";
  g.toAct = 1;
  g.players[1].hole = cards("9c 8s 5d 2d");
  g.pot = 2000;
  g.players.forEach((p) => (p.bet = 0));
  g.players[2].bet = g.currentBet = 100;
  assert.equal(chooseBotAction(g, 1, () => 0.5).type, "call");
  g.players[2].bet = g.currentBet = 2000;
  assert.equal(chooseBotAction(g, 1, () => 0.5).type, "fold");
});

test("a Stud pair can call a small price and release to substantial seventh street pressure", () => {
  const g = createTable("stud", false, undefined, 1, mulberry32(17), {
    opponents: 1,
  });
  g.street = "seventh";
  g.toAct = 0;
  g.players[0].hole = cards("2h 2c 8s Jc 4s 7h Ks");
  g.players[1].hole = cards("Kh Ad 3s 5d Qh 9c 7s");
  g.pot = 1200;
  g.players[0].bet = 0;
  g.currentBet = g.players[1].bet = 100;
  assert.equal(chooseBotAction(g, 0, () => 0.5).type, "call");
  g.currentBet = g.players[1].bet = 900;
  assert.equal(chooseBotAction(g, 0, () => 0.5).type, "fold");
});
