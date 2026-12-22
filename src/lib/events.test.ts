import assert from "node:assert/strict";
import test from "node:test";
import { applyAction, toCallAmount, type GameState } from "./game";
import { createTable } from "./rounds";
import { mulberry32, type Card } from "./cards";
import { variants, upcards } from "./variants";
import { enroll, soloStep, record } from "./ledger";
import {
  rememberCards,
  ownHand,
  pageOf,
  saveHistory,
  clearHistory,
} from "./history";
import { packRoom } from "./firebaseRoom";

const storage: Record<string, string> = {};
Object.defineProperty(globalThis, "localStorage", {
  value: Object.assign(storage, {
    getItem: (k: string) => storage[k] ?? null,
    setItem: (k: string, v: string) => (storage[k] = v),
    removeItem: (k: string) => delete storage[k],
  }),
});
for (const mode of variants)
  test(
    mode +
      " accepted events once, owner-only private history and public cards by street",
    () => {
      const rng = mulberry32(21);
      let g = createTable(mode, false, undefined, 10, rng);
      enroll(g, 10);
      const me = g.ledger!.people[0].id;
      const before = g.players[0].hole;
      let turns = 0;
      while (g.toAct !== null) {
        rememberCards(g, me);
        const i = g.toAct;
        const a =
          g.street === "draw"
            ? { type: "draw" as const, discard: i ? [0] : [1, 2] }
            : {
                type: toCallAmount(g, i)
                  ? ("call" as const)
                  : ("check" as const),
              };
        g = soloStep(g, applyAction(g, i, a, rng, i ? "bot" : "player"));
        turns++;
        for (const e of g.events!)
          if (e.cards) {
            assert.ok(e.type === "board" || e.type === "expose");
            if (e.type === "expose")
              assert.deepEqual(
                e.cards,
                upcards(g.players[e.seat!].hole).slice(0, e.cards.length),
              );
            if (e.type === "board")
              assert.deepEqual(e.cards, g.board.slice(0, e.cards.length));
          }
      }
      record(g, 12);
      rememberCards(g, me);
      assert.equal(g.ledger!.recent.length, 1);
      const events = g.events!;
      assert.equal(events.filter((e) => e.source !== "dealer").length, turns);
      assert.equal(new Set(events.map((e) => e.id)).size, events.length);
      assert.ok(
        events.every(
          (e, i) =>
            e.seq === i + 1 &&
            e.session === g.ledger!.id &&
            (e.seat === undefined || (e.participant && e.name)),
        ),
      );
      assert.equal(events.at(-1)!.pot, 0);
      assert.equal(
        events.reduce((n, e) => n + (e.type === "award" ? -1 : 1) * e.added, 0),
        0,
      );
      assert.ok(!JSON.stringify(packRoom(g, {}, 1)).includes(me));
      assert.ok(
        !/discard|privateKey|"deck"|"hole"/.test(JSON.stringify(g.ledger)),
      );
      saveHistory({
        ledger: g.ledger!,
        me,
        paused: false,
        pending: false,
        at: 15,
      });
      assert.deepEqual(ownHand(me, 1)!.cards, g.players[0].hole);
      if (mode === "draw") {
        assert.deepEqual(ownHand(me, 1)!.before, before);
        assert.equal(
          events.find((e) => e.seat === 0 && e.type === "draw")?.count,
          2,
        );
      }
      assert.equal(ownHand(g.ledger!.people[1].id, 1), undefined);
      assert.equal(pageOf(me, 1)[0].events?.length, events.length);
      clearHistory();
      assert.equal(ownHand(me, 1), undefined);
    },
  );
test("uncalled return and automatic fold reconcile with no private cards at all", () => {
  let g = createTable("holdem", false, undefined, 2, Math.random, {
    opponents: 1,
  });
  enroll(g, 2);
  g = soloStep(g, applyAction(g, 0, { type: "raise", amount: 300 }));
  g = soloStep(g, applyAction(g, 1, { type: "fold" }, Math.random, "timeout"));
  assert.deepEqual(
    g.events!.map((e) => [e.type, e.added, e.pot]),
    [
      ["sb", 50, 50],
      ["bb", 100, 150],
      ["raise", 250, 400],
      ["fold", 0, 400],
      ["return", -200, 200],
      ["award", 200, 0],
    ],
  );
  assert.equal(g.events![3].source, "timeout");
  assert.ok(!g.events!.some((e) => e.cards));
  assert.deepEqual(
    g.ledger!.recent[0].rows.map((r) => [r.payout, r.delta]),
    [
      [200, 100],
      [0, -100],
    ],
  );
});
test("main and split side pot identify separate awards and return", () => {
  const cards = (s: string): Card[] =>
    s.split(" ").map((c) => ({
      rank: "--23456789TJQKA".indexOf(c[0]),
      suit: c[1] as "s",
    }));
  let g: GameState = createTable("holdem", false, undefined, 1, Math.random, {
    opponents: 2,
  });
  g.street = "river";
  g.board = cards("2s 4h 6c 8d Tc");
  for (const [i, p] of g.players.slice(0, 3).entries()) {
    p.hole = cards(["Th Td", "Ac Kd", "Ad Kh"][i]);
    p.bet = p.committed = (i + 1) * 100;
    p.stack = i === 2 ? 1 : 0;
    p.allIn = !p.stack;
  }
  g.currentBet = 300;
  g.toAct = 2;
  g = applyAction(g, 2, { type: "check" });
  assert.deepEqual(
    g
      .events!.filter((e) => e.type === "award")
      .map((e) => [e.pool, e.added, e.split, e.pot]),
    [
      [0, 300, false, 200],
      [1, 100, true, 100],
      [1, 100, true, 0],
    ],
  );
});
