import test from "node:test";
import assert from "node:assert/strict";
import { createTable } from "./rounds";
import { BB, startHand, buyBack, potTotal } from "./game";
import { enroll, soloStep, net } from "./ledger";
import { variants, initialCards } from "./variants";
import { mulberry32 } from "./cards";

for (const v of [...variants, "mixed"] as const)
  test(v + " starts six-handed with equal buy-ins and no wallet", () => {
    const s = createTable(v);
    enroll(s, 1);
    assert.equal(s.ledger!.online, false);
    assert.deepEqual(
      s.ledger!.people.map((r) => r.start),
      Array(6).fill(10000),
    );
    assert.equal(
      s.players.reduce((n, p) => n + p.stack, potTotal(s)),
      60000,
    );
    assert.ok(
      s.players.every(
        (p) =>
          p.stack + p.committed === BB * 100 &&
          p.hole.length === initialCards[s.variant],
      ),
    );
    assert.ok(s.ledger!.people.every((r) => net(r) === 0));
  });
test("heads up button posts small blind, skips unused seats and rebuys only on request", () => {
  const s = createTable("draw", false, undefined, 1, mulberry32(5), {
    opponents: 1,
    buyIn: 200,
  });
  enroll(s, 1);
  assert.equal(s.ledger!.people.length, 2);
  assert.deepEqual([s.dealer, s.sbSeat, s.bbSeat, s.toAct], [0, 0, 1, 0]);
  assert.ok(
    s.players.slice(2).every((p) => p.sittingOut && !p.hole.length && !p.stack),
  );
  s.street = "showdown";
  s.players[0].stack = 0;
  s.ledger!.people[0].stack = 0;
  assert.equal(startHand(s).handNo, 1);
  const paid = soloStep(s, buyBack(s, 0));
  assert.equal(paid.ledger!.people[0].rebuys[0].amount, 20000);
  const next = startHand(paid);
  assert.deepEqual(
    [next.dealer, next.sbSeat, next.bbSeat, next.toAct],
    [1, 1, 0, 1],
  );
});
test("rooms and casinos retain independent 5000 funding", () => {
  for (const g of [
    createTable("holdem", true),
    createTable("blackjack"),
    createTable("baccarat"),
  ]) {
    assert.equal(g.solo, undefined);
    assert.ok(g.players.every((p) => p.stack === 5000));
  }
});
