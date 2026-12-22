import test from "node:test";
import assert from "node:assert/strict";
import { SoloClock, resolveSolo, turnId, soloTask } from "./turn";
import { createTable, advancePoker } from "./rounds";
import { applyAction, toCallAmount, type GameState } from "./game";
import { enroll, soloStep } from "./ledger";
import { defaultMix } from "./mixed";
import { mulberry32 } from "./cards";
test("panels, nested overlays, manual pause and visibility leave seven seconds intact", () => {
  const clock = new SoloClock();
  const sync = (now: number, frozen = false) =>
    clock.sync("a", 30000, frozen, now);
  sync(0);
  assert.equal(sync(23000, true), 7000);
  assert.equal(sync(43000, true), 7000);
  assert.equal(sync(44000, true), 7000);
  assert.equal(sync(64000), 7000);
  sync(64000, true);
  sync(64000);
  assert.equal(clock.expired("a", 70999), false);
  assert.equal(clock.expired("a", 71000), true);
  assert.equal(clock.expired("stale", 71000), false);
  assert.equal(clock.sync("b", 5000, false, 71001), 5000);
  assert.equal(clock.sync("b", 5000, true, 72001), 4000);
  assert.equal(clock.sync("b", 5000, false, 172001), 4000);
});
test("one accepted decision wins expiry race, legal check/fold/pat, notice survives next deal", () => {
  const fresh = () =>
    createTable("draw", false, undefined, 1, mulberry32(123), {
      opponents: 1,
      turnSeconds: 30,
    });
  const g = fresh(),
    key = turnId(g);
  assert.equal(soloTask(g, "normal")!.ms, 30000);
  const folded = resolveSolo(g, key, 1);
  assert.equal(folded.notice?.action, "fold");
  assert.equal(resolveSolo(folded, key, 1), folded);
  const next = resolveSolo(folded, turnId(folded), 5001);
  assert.equal(next.notice?.hand, 1);
  assert.equal(next.handNo, 2);
  const called = applyAction(g, 0, { type: "call" });
  assert.equal(resolveSolo(called, key, 1), called);
  let h = applyAction(called, 1, { type: "check" });
  h = applyAction(h, 1, { type: "draw", discard: [] });
  const held = h.players[0].hole;
  h.players[0].allIn = true;
  const pat = resolveSolo(h, turnId(h), 2);
  assert.equal(pat.notice?.action, "standpat");
  assert.deepEqual(pat.players[0].hole, held);
  assert.ok(!pat.players[0].folded);
  const free = { ...g, currentBet: g.players[0].bet };
  assert.equal(resolveSolo(free, turnId(free), 1).notice?.action, "check");
  const unlimited = createTable("draw", false, undefined, 1, Math.random, {
    opponents: 1,
  });
  assert.equal(soloTask(unlimited, "fast"), undefined);
});
for (const mode of ["draw", "mixed"] as const)
  test(
    mode +
      " continuous numbering, no extra deals on pause, duplicates or street changes",
    () => {
      const rng = mulberry32(12);
      let g: GameState = createTable(
        mode,
        false,
        { ...defaultMix, length: 1 },
        1,
        rng,
      );
      enroll(g, 1);
      const session = g.ledger!.id;
      for (let n = 1; n <= 24; n++) {
        while (g.toAct !== null) {
          assert.equal(g.handNo, n);
          const i = g.toAct;
          g = soloStep(
            g,
            applyAction(
              g,
              i,
              g.street === "draw"
                ? { type: "draw", discard: [] }
                : { type: toCallAmount(g, i) ? "call" : "check" },
            ),
          );
        }
        assert.equal(g.ledger!.last, n);
        assert.equal(g.ledger!.id, session);
        assert.equal(g.ledger!.recent.length, n);
        const ready = advancePoker(g, 1, true);
        assert.equal(
          advancePoker({ ...ready, paused: true }, 6000, true).handNo,
          n,
        );
        g = soloStep(ready, advancePoker(ready, 5001, true, rng));
        assert.equal(g.handNo, n + 1);
      }
    },
  );

test("only a real deal resets the session clock and all configured pauses are independent of the decision limit", () => {
  for (const delay of [3, 5, 8, 12]) {
    const g = createTable("holdem", false, undefined, 5, mulberry32(5), {
      opponents: 1,
      turnSeconds: 30,
    });
    g.dealSeconds = delay;
    assert.equal(soloTask(g, "fast")!.ms, 30000);
    const done = applyAction(g, 0, { type: "fold" });
    assert.equal(soloTask(done, "fast")!.ms, delay * 1000);
    const fresh = resolveSolo(done, turnId(done), 5000);
    assert.equal(fresh.handNo, 2);
    assert.equal(resolveSolo(fresh, turnId(done), 6000), fresh);
  }
});
