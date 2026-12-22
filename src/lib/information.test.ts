import { test } from "node:test";
import assert from "node:assert/strict";
import { commitment, units, highDescription } from "./information";
import { createTable } from "./rounds";
import { type Card, mulberry32 } from "./cards";
import { enroll, net, standings } from "./ledger";
import { applyAction, maxRaiseTo, startHand } from "./game";
import { exitSolo } from "./exit";
import { variants } from "./variants";
const cards = (s: string): Card[] =>
  s
    .split(" ")
    .map((c) => ({ rank: "--23456789TJQKA".indexOf(c[0]), suit: c[1] as "s" }));
test("made and live draws include overlap and stop on river or dead cards", () => {
  const g = createTable("holdem");
  g.street = "flop";
  g.players[0].hole = cards("9h 8h");
  g.board = cards("7h 6h 9s");
  assert.equal(
    highDescription(g, 0, false),
    "One pair · Straight draw · Flush draw",
  );
  assert.equal(highDescription(g, 0, true), "一對 · 順子聽牌 · 同花聽牌");
  g.board.push(...cards("2d 3s"));
  g.street = "river";
  assert.equal(highDescription(g, 0, false), "One pair");
  const stud = createTable("stud");
  stud.players[0].hole = cards("2s 4h 5d 6c 9h Qs");
  stud.street = "sixth";
  for (const [i, s] of ["3d", "3h", "3s", "3c"].entries())
    stud.players[i + 1].hole = cards("Ac Ad " + s);
  assert.equal(highDescription(stud, 0, false), "High card");
});
test("Omaha requires exactly two private and three board cards even for draws", () => {
  const g = createTable("omaha");
  g.street = "flop";
  g.players[0].hole = cards("Ah Qc 7s 2d");
  g.board = cards("Kh 8h 3h");
  assert.ok(!highDescription(g, 0, false).includes("Flush draw"));
  g.players[0].hole = cards("Ah Qh 7s 2d");
  g.board = cards("Kh 8h 3d");
  assert.ok(highDescription(g, 0, false).includes("Flush draw"));
  g.players[0].hole = cards("Ad Ah 4c 2c");
  g.board = cards("8h 9s Tc Js");
  assert.ok(!highDescription(g, 0, false).includes("Straight draw"));
});
test("confirmed totals separate earlier streets, short calls, pot caps and BB units", () => {
  const g = createTable("holdem"),
    p = g.players[1];
  p.bet = 50;
  p.committed = 450;
  p.stack = 10100;
  assert.deepEqual(commitment(g, 1, { type: "raise", amount: 10150 }), {
    prior: 400,
    street: 50,
    add: 10100,
    total: 10150,
    left: 0,
  });
  p.stack = 10;
  assert.deepEqual(commitment(g, 1, { type: "call" }), {
    prior: 400,
    street: 50,
    add: 10,
    total: 60,
    left: 0,
  });
  const o = createTable("omaha"),
    i = o.toAct!;
  assert.equal(
    commitment(o, i, { type: "raise", amount: maxRaiseTo(o, i) }).left,
    9650,
  );
  assert.equal(units(o, "bb")(5199), "51.99 BB");
  assert.equal(units(createTable("stud"), "bb")(5199), "5,199");
});
test("buy-in includes forced bets, rankings are exact competition ranks", () => {
  let g = createTable("holdem");
  g.players[1].stack = 5149;
  g.players[2].stack = 3901;
  enroll(g, 1);
  const people = g.ledger!.people;
  assert.deepEqual(
    people.slice(1, 3).map((p) => p.start),
    [5199, 4001],
  );
  assert.ok(people.every((p) => !net(p)));
  const sorted = standings(
    people
      .slice(0, 4)
      .map((p, i) => ({ ...p, stack: p.start + [100, 300, -500, 100][i] })),
  );
  assert.deepEqual(
    sorted.map((x) => [x.rank, net(x.player)]),
    [
      [1, 300],
      [2, 100],
      [2, 100],
      [4, -500],
    ],
  );
  g = exitSolo(g, 2, mulberry32(10));
  assert.equal(
    g.ledger!.people.reduce((n, r) => n + net(r), 0),
    0,
  );
});
for (const v of variants)
  test(v + " immediate exit waits its turn and preserves all-in claims", () => {
    const rng = mulberry32(11);
    const g = createTable(v, false, undefined, 1, rng);
    enroll(g, 1);
    const result = exitSolo(g, 2, rng);
    assert.ok(result.ledger!.ended);
    assert.ok(result.ledger!.people.every((p) => p.left === 2));
    assert.equal(result.ledger!.recent.length, 1);
    assert.equal(
      result.ledger!.people.reduce((n, r) => n + net(r), 0),
      0,
    );
    assert.equal(exitSolo(result, 3), result);
  });
test("short blind all-in and a pending draw can never be forced to fold on exit", () => {
  const g = createTable("draw", false, undefined, 1, Math.random, {
    opponents: 1,
  });
  g.players[1].stack = 30;
  g.players[0].stack = 5000;
  const hand = startHand(g);
  enroll(hand, 1);
  assert.ok(hand.players[1].allIn);
  const done = exitSolo(hand, 2);
  assert.ok(!done.players[1].folded);
  assert.equal(done.ledger!.recent.length, 1);
  const h = createTable("draw", false, undefined, 1, Math.random, {
    opponents: 1,
  });
  enroll(h, 1);
  const all = applyAction(h, 0, { type: "raise", amount: 10000 });
  const draw = applyAction(all, 1, { type: "call" });
  const end = exitSolo(draw, 3);
  assert.ok(!end.players[0].folded);
  assert.equal(end.players[0].drew, 0);
  assert.equal(
    end.ledger!.people.reduce((n, p) => n + net(p), 0),
    0,
  );
});
