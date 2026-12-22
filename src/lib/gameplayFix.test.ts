import test from "node:test";
import assert from "node:assert/strict";
import { createTable, advancePoker } from "./rounds";
import { enroll, net, requestExit, soloStep } from "./ledger";
import { applyAction, startHand, toCallAmount, type GameState } from "./game";
import { casinoAction, casinoTick, type Move } from "./casino";
import { packPractice, unpackPractice } from "./practiceSave";
import { turnId } from "./turn";
import { sizing, validBet, preAction } from "./betting";
import { freshDeck, mulberry32, shuffle } from "./cards";
import { openingStrength } from "./bots";

function reload(g: GameState) {
  const text = packPractice(g, { key: turnId(g), left: 7050 })!;
  assert.doesNotMatch(text, /"deck"|"hole"/);
  const loaded = unpackPractice(text);
  assert.equal(loaded.clock!.left, 7050);
  assert.deepEqual(loaded.game, JSON.parse(JSON.stringify(g)));
  return loaded.game;
}
for (const v of ["holdem", "omaha", "draw", "stud", "mixed"] as const) {
  test(
    v +
      " reload preserves each live decision, identical settlement and next hand",
    () => {
      let g = createTable(v);
      enroll(g, 1);
      while (g.toAct !== null) {
        const seat = g.toAct;
        g = reload(g);
        const next = applyAction(
          g,
          seat,
          g.street === "draw"
            ? { type: "draw", discard: [3, 1] }
            : { type: toCallAmount(g, seat) ? "call" : "check" },
        );
        assert.notEqual(next, g);
        g = soloStep(g, next, 2);
      }
      assert.equal(reload(g).ledger!.recent.length, 1);
      g = reload(soloStep(g, advancePoker({ ...g, deadline: 5 }, 6, true), 6));
      assert.equal(g.handNo, 2);
      assert.equal(g.ledger!.recent.length, 1);
    },
  );
}
test("corrupt, obsolete and network games cannot resume as solo", () => {
  const g = createTable("stud");
  enroll(g, 1);
  const parsed = JSON.parse(packPractice(g)!);
  assert.throws(() => unpackPractice("bad"));
  assert.throws(() =>
    unpackPractice(JSON.stringify({ ...parsed, version: 0 })),
  );
  parsed.state.players[2].stack++;
  assert.throws(() => unpackPractice(JSON.stringify(parsed)));
  g.ledger!.online = true;
  assert.equal(packPractice(g), undefined);
  assert.equal(packPractice(createTable("holdem", true)), undefined);
});
test("Blackjack doubled win and single loss carry across reload, rebet and final receipt", () => {
  let g = createTable("blackjack", false, undefined, 100);
  enroll(g, 100);
  const session = g.ledger!.id;
  const act = (move: Move) => {
    g = soloStep(
      g,
      casinoAction(g, 0, move, g.casino!.serial, g.deadline! - 1, true),
      g.deadline! - 1,
    );
  };
  const deal = () => act({ type: "bet", amount: 100, side: "player" });
  // 9+2 vs 8+10, double draws 10. Then 6+2 vs 8+A.
  g.deck = shuffle(
    Array.from({ length: 6 }, () => freshDeck()).flat(),
    mulberry32(856),
  );
  g.practice!.seed = 856;
  assert.equal(g.players[0].stack, 5000);
  deal();
  g = reload(g);
  act({ type: "double" });
  assert.equal(g.players[0].stack, 5200);
  g = soloStep(g, casinoTick(g, g.deadline!));
  g = reload(g);
  assert.equal(g.players[0].stack, 5200);
  deal();
  act({ type: "stand" });
  g = reload(g);
  assert.equal(g.players[0].stack, 5100);
  assert.deepEqual(
    g.ledger!.recent.map((h) => h.rows[0].delta),
    [200, -100],
  );
  requestExit(g, 0, true, 123456);
  assert.equal(g.ledger!.id, session);
  const row = g.ledger!.people[0];
  assert.equal(net(row), 100);
  assert.equal(row.out, 5100);
  assert.equal(row.played, 2);
  assert.equal(row.rebuys.length, 0);
});
test("Baccarat gives 15 seconds then counts only settled rounds", () => {
  let g = createTable("baccarat", false, undefined, 500);
  enroll(g, 500);
  assert.equal(g.deadline, 15500);
  g = soloStep(
    g,
    casinoAction(
      g,
      0,
      { type: "bet", amount: 100, side: "banker" },
      0,
      1000,
      true,
    ),
  );
  g = reload(g);
  g = soloStep(g, casinoTick(g, g.deadline!));
  g = soloStep(g, casinoTick(g, g.deadline!));
  assert.equal(g.handNo, 2);
  requestExit(g, 0, true, 99999);
  assert.equal(g.ledger!.people[0].played, 1);
});
test("zero stacks receive no blind or cards, even after rotation, and one survivor cannot start", () => {
  let g = createTable("holdem");
  g.handNo = 11;
  g.players[2].stack = 0;
  for (const hand of [12, 13]) {
    g = startHand(g);
    assert.equal(g.handNo, hand);
    assert.equal(g.players[2].hole.length, 0);
    assert.ok(![g.sbSeat, g.bbSeat, g.toAct, g.dealer].includes(2));
  }
  g.players.slice(1).forEach((p) => (p.stack = 0));
  assert.equal(startHand(g).handNo, 13);
});
test("open sizes, fractions after calling, no duplicates or invalid clamping", () => {
  const g = createTable("omaha");
  assert.deepEqual(
    [...sizing(g, 3).targets.keys()].sort((a, b) => a - b),
    [200, 225, 250, 267, 288, 300, 350],
  );
  for (const bad of ["250.5", "99,999", "", "-20", "199", "351", "1e2"])
    assert.equal(validBet(bad, 200, 350), false);
  g.players[3].stack = 150;
  const range = sizing(g, 3);
  assert.equal(range.min, 150);
  assert.equal(range.max, 150);
  assert.equal(validBet("150", range.min, range.max), true);
  assert.equal(preAction(g, 3, "check", 150), undefined);
  assert.equal(preAction(g, 3, "checkFold", 150)?.type, "fold");
  assert.equal(preAction(g, 3, "call", 149), undefined);
  assert.equal(preAction(g, 3, "call", 150)?.type, "call");
});
test("Omaha rewards two suits, connectedness, nut redraws, penalizes danglers", () => {
  const score = (ranks: number[], suits: string) =>
    openingStrength(ranks.map((rank, i) => ({ rank, suit: suits[i] as "s" })));
  assert.ok(score([9, 10, 11, 13], "shsh") > score([9, 10, 11, 13], "shdc"));
  assert.ok(score([9, 10, 11, 13], "shdc") > score([7, 7, 10, 2], "shdc"));
  assert.ok(score([14, 14, 10, 11], "shsh") > score([3, 3, 9, 5], "shdc"));
});

import { highDescription } from "./information";
import { position, tableInfo, stats, exportHands } from "./tableInfo";
import {
  chargeReserve,
  scheduleTurn,
  configureRoom,
  defaults,
} from "./practiceRules";
import { minRaiseTo, maxRaiseTo, canRaise } from "./game";
import { topUp, rabbit, playOut } from "./exit";

test("board pair is distinct from playing the board, including Omaha", () => {
  const g = createTable("holdem");
  const cards = (ranks: number[]) =>
    ranks.map((rank, i) => ({
      rank,
      suit: ["s", "d", "c", "h"][i % 4] as "s",
    }));
  g.players[0].hole = cards([9, 7]);
  g.board = cards([10, 10, 6]);
  g.street = "flop";
  assert.match(highDescription(g, 0, false), /^Pair on board/);
  g.board = cards([10, 11, 12, 13, 14]);
  g.street = "river";
  assert.match(highDescription(g, 0, false), /Board plays/);
  g.variant = "omaha";
  g.players[0].hole = cards([9, 7, 4, 2]);
  assert.doesNotMatch(highDescription(g, 0, false), /Board plays/);
});
test("positions, price, contested pots, stats and redacted history", () => {
  let g = createTable("holdem");
  enroll(g, 100);
  assert.deepEqual(
    g.players.map((p) => position(g, p.id)),
    ["BTN", "SB", "BB", "UTG", "HJ", "CO"],
  );
  assert.equal(tableInfo(g, 3).price, 40);
  const id = g.ledger!.people[4].id;
  g = applyAction(g, 3, { type: "raise", amount: 300 });
  g = applyAction(g, 4, { type: "raise", amount: 1000 });
  while (g.toAct !== null)
    g = soloStep(g, applyAction(g, g.toAct, { type: "fold" }));
  const rows = g.ledger!.recent;
  assert.deepEqual(stats(rows, id), {
    sample: 1,
    vpip: "100%",
    pfr: "100%",
    opportunities: 1,
    three: "100%",
    af: "—",
    aggressive: 0,
    calls: 0,
    rate: "450.0",
  });
  assert.equal(rows[0].rows.find((r) => r.id === id)!.delta, 450);
  assert.equal(rows[0].rows.find((r) => r.id === id)!.payout, 750);
  rows[0].events![0].cards = g.players[2].hole;
  assert.doesNotMatch(
    JSON.stringify(exportHands(rows, id)),
    /participant|deck|name|hole|cards|session/,
  );
});
test("room limits apply only before seating, clock consumes a single reserve", () => {
  let g = createTable("holdem", true);
  configureRoom(g, {
    ...defaults,
    blind: 200,
    stack: 10000,
    seats: 2,
    turn: 30,
    bank: 10,
  });
  g.players[1].sittingOut = false;
  g = startHand(g);
  assert.equal(position(g, 0), "BTN/SB");
  assert.equal(g.players[0].stack, 9900);
  assert.equal(minRaiseTo(g), 400);
  scheduleTurn(g, 1);
  assert.equal(g.deadline, 40001);
  chargeReserve(g, 36001);
  scheduleTurn(g, 50001);
  assert.equal(g.deadline, 84001);
  configureRoom(g, defaults);
  assert.equal(g.rules?.blind, 200);
});
test("optional fixed Stud completes to 100 then caps at four bets, later streets double", () => {
  let g = createTable("stud");
  assert.equal(minRaiseTo(g), 150);
  g.fixedStud = true;
  for (const target of [100, 200, 300, 400]) {
    const id = g.toAct!;
    assert.equal(minRaiseTo(g), target);
    assert.equal(maxRaiseTo(g, id), target);
    assert.equal(applyAction(g, id, { type: "raise", amount: target + 1 }), g);
    g = applyAction(g, id, { type: "raise", amount: target });
  }
  assert.equal(canRaise(g, g.toAct!), false);
  while (g.street !== "fifth")
    g = applyAction(g, g.toAct!, {
      type: toCallAmount(g, g.toAct!) ? "call" : "check",
    });
  assert.equal(minRaiseTo(g), 200);
  assert.equal(maxRaiseTo(g, g.toAct!), 200);
});
test("late surrender is opt-in and never allowed after a hit or dealer blackjack", () => {
  const g = createTable("blackjack", false, undefined, 100);
  enroll(g, 100);
  g.deck = shuffle(
    Array.from({ length: 6 }, () => freshDeck()).flat(),
    mulberry32(856),
  );
  const start = () =>
    casinoAction(
      g,
      0,
      { type: "bet", amount: 100, side: "player" },
      0,
      101,
      true,
    );
  const cancel = (s: GameState) =>
    casinoAction(s, 0, { type: "surrender" }, s.casino!.serial, 102, true);
  const off = start();
  assert.equal(cancel(off), off);
  g.casino!.surrender = true;
  const first = start();
  const paid = soloStep(first, cancel(first));
  assert.equal(paid.players[0].stack, 4950);
  const hit = casinoAction(first, 0, { type: "hit" }, 1, 102, true);
  assert.equal(cancel(hit), hit);
  g.deck[g.deck.length - 2].rank = 10;
  g.deck[g.deck.length - 4].rank = 14;
  const dealer = start();
  assert.equal(dealer.casino!.phase, "settled");
  assert.equal(cancel(dealer), dealer);
});
test("fast fold runs one hand, solo top-up is recorded, rabbit draw leaves ledger and stub intact", () => {
  const g = createTable("holdem", false, undefined, 123, undefined, {
    opponents: 1,
  });
  enroll(g, 1);
  const done = playOut(soloStep(g, applyAction(g, 0, { type: "fold" })), 2);
  assert.equal(done.ledger!.recent.length, 1);
  const before = structuredClone(done);
  assert.equal(rabbit(done).length, 5);
  assert.deepEqual(done, before);
  const paid = soloStep(done, topUp(done));
  assert.equal(paid.ledger!.people[0].rebuys[0].amount, 50);
  assert.equal(net(paid.ledger!.people[0]), -50);
  paid.ledger!.online = true;
  assert.deepEqual(rabbit(paid), []);
  assert.equal(topUp(paid), paid);
});

test("a single short all-in does not reopen action, a full raise does", () => {
  const start = createTable("holdem", false, undefined, 20, mulberry32(9), {
    opponents: 2,
  });
  const open = applyAction(start, 0, { type: "raise", amount: 300 });
  for (const amount of [450, 500]) {
    const g = structuredClone(open);
    g.players[1].stack = amount - 50;
    const next = applyAction(g, 1, { type: "raise", amount });
    const called = applyAction(next, 2, { type: "call" });
    assert.equal(called.toAct, 0);
    assert.equal(canRaise(called, 0), amount === 500);
    if (amount === 450)
      assert.equal(
        applyAction(called, 0, { type: "raise", amount: 800 }),
        called,
      );
  }
});
test("Stud low door tie breaks by suit, shortened final stub deals one shared seventh card", () => {
  let g = createTable("stud", false, undefined, 1, mulberry32(182));
  for (let i = 0; i < 500; i++) {
    const low = Math.min(...g.players.map((p) => p.hole[2].rank));
    const ties = g.players.filter((p) => p.hole[2].rank === low);
    if (ties.length > 1) {
      const order = "cdhs";
      ties.sort(
        (a, b) => order.indexOf(a.hole[2].suit) - order.indexOf(b.hole[2].suit),
      );
      assert.equal(g.bringInSeat, ties[0].id);
      break;
    }
    assert.ok(i < 499);
    g = createTable("stud", false, undefined, 1, mulberry32(i + 5));
  }
  while (g.street !== "sixth")
    g = applyAction(g, g.toAct!, {
      type: toCallAmount(g, g.toAct!) ? "call" : "check",
    });
  g.deck = g.deck.slice(0, 1);
  const common = g.deck[0];
  while (g.street === "sixth") g = applyAction(g, g.toAct!, { type: "check" });
  assert.deepEqual(g.board, [common]);
  assert.ok(g.players.every((p) => p.hole.length === 6));
  while (g.toAct !== null) g = applyAction(g, g.toAct, { type: "check" });
  assert.ok(g.winners.length);
  assert.equal(
    g.players.reduce((n, p) => n + p.stack, 0),
    60000,
  );
});
test("Blackjack recovery reconstitutes the reserved hole card after split and hit", () => {
  for (const seed of [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  ]) {
    let g = createTable("blackjack", false, undefined, 1);
    g.practice!.seed = seed;
    g.deck = shuffle(
      Array.from({ length: 6 }, () => freshDeck()).flat(),
      mulberry32(seed),
    );
    enroll(g, 1);
    const move = (a: Move) => {
      g = soloStep(g, casinoAction(g, 0, a, g.casino!.serial, 100, true));
      g = reload(g);
    };
    move({ type: "bet", amount: 100, side: "player" });
    if (g.casino!.phase === "insurance") move({ type: "insurance" });
    if (g.casino!.phase === "playing") {
      move({ type: "split" });
      move({ type: "hit" });
    }
    while (g.casino!.phase === "playing") move({ type: "stand" });
    assert.equal(g.ledger!.people[0].played, 1);
  }
});
