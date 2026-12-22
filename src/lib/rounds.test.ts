import test from "node:test";
import assert from "node:assert/strict";
import { createTable, advancePoker } from "./rounds";
import { applyAction, type GameState } from "./game";
import { defaultMix } from "./mixed";
import { mulberry32 } from "./cards";
import { initialCards, variants } from "./variants";
function finish(g: GameState) {
  while (g.toAct !== null) g = applyAction(g, g.toAct, { type: "fold" });
  return g;
}
for (const v of variants)
  test(v + " five seconds, pause, insufficient seats and zero balance", () => {
    const done = finish(createTable(v));
    const wait = advancePoker(done, 10, true);
    assert.equal(wait.deadline, 5010);
    assert.equal(advancePoker(wait, 5009, true), wait);
    assert.equal(
      advancePoker({ ...wait, paused: true }, 5010, true).deadline,
      undefined,
    );
    const dealt = advancePoker(wait, 5010, true);
    assert.equal(dealt.handNo, 2);
    assert.notEqual(dealt.dealer, done.dealer);
    assert.equal(advancePoker(dealt, 9010, true), dealt);
    wait.players[0].stack = 0;
    assert.equal(advancePoker(wait, 5010, true).handNo, 1);
    for (const p of wait.players.slice(1, 5)) p.stack = 0;
    assert.equal(advancePoker(wait, 5010, false).handNo, 1);
  });
test("ordered, random and orbit mixed games keep session history and balances", () => {
  const rng = mulberry32(42);
  for (const length of [1, 3, 6, "orbit"] as const) {
    let g = createTable("mixed", false, { ...defaultMix, length }, 1, rng);
    const n = length === "orbit" ? 6 : length;
    assert.equal(g.mix!.limit, n);
    for (let i = 0; i < 4 * n; i++) {
      assert.equal(g.variant, variants[Math.floor(i / n)]);
      assert.equal(g.players[0].hole.length, initialCards[g.variant]);
      const done = finish(g);
      const before = done.players.map((p) => p.stack);
      g = advancePoker(advancePoker(done, 0, true), 5000, true, rng);
      assert.deepEqual(
        g.players.map((p) => p.stack + p.committed),
        before,
      );
      assert.equal(g.history?.length, i + 1);
      assert.equal(g.startedAt, 1);
    }
  }
  const g = createTable(
    "mixed",
    false,
    { ...defaultMix, length: 1, random: true },
    0,
    () => 0.99,
  );
  assert.equal(g.mix!.next, "draw");
  assert.equal(
    advancePoker({ ...finish(g), deadline: 1 }, 1, true).variant,
    "draw",
  );
});
