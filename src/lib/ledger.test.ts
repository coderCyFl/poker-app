import { test } from "node:test";
import assert from "node:assert/strict";
import { applyAction, buyBack, startHand } from "./game";
import { createTable, advancePoker } from "./rounds";
import { defaultMix } from "./mixed";
import {
  bought,
  current,
  enroll,
  net,
  record,
  rebuy,
  requestExit,
  soloStep,
  type Ledger,
} from "./ledger";
import {
  prepareOnlineState,
  normalizeRoomDoc,
  withPending,
} from "./firebaseRoom";
import { dealerAdvance, packSealedRoom, playerView } from "./roomSync";
import { loadRoomKeyPair, openJson } from "./roomSeal";
import { saveHistory, listHistory, pageOf, clearHistory } from "./history";
import { casinoAction, casinoTick, type Move } from "./casino";
import { archive, older } from "./archive";

const storage: Record<string, string> = {};
Object.defineProperty(globalThis, "localStorage", {
  value: Object.assign(storage, {
    getItem: (k: string) => storage[k] ?? null,
    setItem: (k: string, v: string) => (storage[k] = v),
    removeItem: (k: string) => delete storage[k],
  }),
});
const seats = { 0: { clientId: "host" }, 1: { clientId: "guest" } };
test("5,000 + 5,000 rebuy, 7,000 withdrawal persists as −3,000 across seat reuse and refresh", () => {
  let g = startHand(
    prepareOnlineState(createTable("holdem", true), new Set([0, 1])),
  );
  enroll(g, 1, seats);
  const id = current(g.ledger, 1)!.id;
  g.street = "showdown";
  g.players[1].stack = 0;
  g.players[0].stack = 10000;
  g.winners = [0];
  g.awards = [{ seat: 0, amount: 10000 }];
  record(g, 2);
  record(g, 2);
  g = buyBack(g, 1);
  rebuy(g, 1, 0, 3);
  rebuy(g, 1, 0, 3);
  g = startHand(g);
  requestExit(g, 1, false, 4);
  assert.equal(net(current(g.ledger, 1)!), -5000);
  g.players[1].stack = 7000;
  g.players[0].stack = 8000;
  g.street = "showdown";
  g.winners = [1];
  g.awards = [{ seat: 1, amount: 4000 }];
  record(g, 5);
  record(g, 6);
  const l = g.ledger!;
  saveHistory({ ledger: l, me: id, paused: false, at: 5, pending: false });
  g.players[1].stack = 5000;
  enroll(g, 7, { ...seats, 1: { clientId: "next" } });
  const fresh = current(l, 1)!;
  assert.notEqual(fresh.id, id);
  assert.equal(net(fresh), 0);
  assert.equal(
    l.people.reduce((n, r) => n + net(r), 0),
    0,
  );
  const saved = listHistory()[0];
  const old = saved.ledger.people.find((r) => r.id === id)!;
  assert.equal(old.stack, 0);
  assert.equal(old.out, 7000);
  assert.equal(bought(old), 10000);
  assert.equal(net(old), -3000);
  assert.deepEqual(
    pageOf(id, 2).map((h) => h.rows.find((r) => r.id === id)?.delta),
    [-5000, 2000],
  );
  assert.equal(saved.ledger.people.length, 2);
  clearHistory();
  assert.equal(listHistory().length, 0);
});
test("pending all-in, split side pot and uncalled return reconcile once", () => {
  let g = createTable("holdem",false,undefined,1,Math.random,{opponents:2});
  g.street = "river";
  const cards = (str: string) =>
    str
      .split(" ")
      .map((v) => ({
        rank: "--23456789TJQKA".indexOf(v[0]),
        suit: v[1] as "s",
      }));
  g.board = cards("2s 4h 6c 8d Tc");
  const live = g.players.filter((p) => p.hole.length);
  for (const [i, p] of live.entries()) {
    p.hole = cards(["Th Td", "Ac Kd", "Ad Kh"][i]);
    p.stack = 0;
    p.bet = p.committed = [100, 200, 300][i];
    p.allIn = true;
  }
  live[2].stack = 1;
  live[2].allIn = false;
  g.currentBet = 300;
  g.toAct = live[2].id;
  enroll(g, 1);
  requestExit(g, 1, false, 2);
  assert.equal(current(g.ledger, 1)!.leaving, true);
  assert.deepEqual(g.ledger!.people.map(net), [0, 0, 0]);
  g = applyAction(g, live[2].id, { type: "check" });
  record(g, 3);
  record(g, 3);
  assert.deepEqual(g.ledger!.people.map(net), [200, -100, -100]);
  assert.equal(g.ledger!.people[1].out, 100);
  assert.equal(g.ledger!.recent.length, 1);
});
test("one mixed session reconciles every game through a configurable countdown", () => {
  let g = createTable("mixed", false, { ...defaultMix, length: 1 });
  enroll(g, 1);
  g.dealSeconds = 8;
  for (let i = 0; i < 4; i++) {
    while (g.toAct !== null)
      g = soloStep(g, applyAction(g, g.toAct, { type: "fold" }));
    const ready = advancePoker(g, 10, true);
    assert.equal(ready.deadline, 8010);
    g = soloStep(ready, advancePoker(ready, 8010, true));
  }
  assert.deepEqual(
    g.ledger!.recent.map((r) => r.game),
    defaultMix.order,
  );
  for (const r of g.ledger!.people)
    assert.equal(
      Object.values(r.games).reduce((n, v) => n + v, 0),
      net(r),
    );
  assert.equal(
    g.ledger!.people.reduce((n, r) => n + net(r), 0),
    0,
  );
});
test("house ledger counts splits, doubles, pushes and insurance without counting unreturned bets", () => {
  for (const [ranks, actions, delta] of [
    [[8, 10, 8, 8, 3, 10, 10], ["split", "double", "stand"], 200],
    [[9, 14, 9, 13], ["insurance"], 0],
    [[14, 10, 13, 14], [], 0],
    [[14, 9, 13, 8], [], 150],
  ] as const) {
    let g = createTable("blackjack", false, undefined, 0);
    g.deck.push(
      ...[...ranks].reverse().map((rank) => ({ rank, suit: "s" as const })),
    );
    enroll(g, 1);
    const play = (move: Move) =>
      soloStep(g, casinoAction(g, 0, move, g.casino!.serial, 10, true));
    g = play({ type: "bet", side: "player", amount: 100 });
    for (const type of actions) {
      assert.equal(net(g.ledger!.people[0]), 0);
      g = play({ type });
    }
    assert.equal(net(g.ledger!.people[0]), delta);
    assert.equal(g.ledger!.recent[0].house! + delta, 0);
  }
});
test("banker wins 95 after commission and settlement completes a pending session end", () => {
  let g = createTable("baccarat", false, undefined, 0);
  g.deck.push(
    ...[14, 4, 14, 5].reverse().map((rank) => ({ rank, suit: "s" as const })),
  );
  enroll(g, 1);
  g = casinoAction(g, 0, { type: "bet", side: "banker", amount: 100 }, 0, 10);
  requestExit(g, 0, true, 11);
  assert.ok(!g.ledger!.ended);
  g = casinoTick(g, 15000);
  record(g, 15000);
  assert.equal(net(g.ledger!.people[0]), 95);
  assert.equal(g.ledger!.recent[0].house, -95);
  assert.equal(g.deadline, undefined);
});
test("only the host closes a session, interrupted dealer recovers one sealed receipt and no duplicate deal", async () => {
  const keys = await loadRoomKeyPair();
  const claims = {
    0: { clientId: "host", publicKey: keys.publicKey },
    1: { clientId: "guest", publicKey: keys.publicKey },
  };
  const g = startHand(
    prepareOnlineState(createTable("holdem", true), new Set([0, 1])),
  );
  enroll(g, 1, claims);
  const id = current(g.ledger, 1)!.id;
  let doc = await packSealedRoom(g, claims, 1, "host");
  const wire = () => normalizeRoomDoc(JSON.parse(JSON.stringify(doc)))!;
  assert.ok(!JSON.stringify(doc).includes(id));
  assert.equal(await dealerAdvance(doc, "guest", 1, "finish"), null);
  doc = (await dealerAdvance(
    withPending(doc, { kind: "leave", participant: id, seat: 1 }, 2),
    "host",
    2,
  ))!.doc;
  doc = (await dealerAdvance(
    withPending(
      wire(),
      { kind: "action", seat: 0, action: { type: "fold" } },
      4,
    ),
    "host",
    3,
  ))!.doc;
  assert.equal(doc.seats[1], undefined);
  const original = await openJson<Ledger>(doc.receipts![id], keys.privateKey);
  assert.equal(original.people[1].out, 5050);
  assert.equal(await dealerAdvance(wire(), "host", 99999), null);
  doc.seats[1] = { clientId: "new", publicKey: keys.publicKey };
  doc = (await dealerAdvance(wire(), "host", 100000))!.doc;
  const state = await playerView(doc, 1);
  assert.equal(state.ledger!.people.length, 3);
  assert.notEqual(current(state.ledger, 1)?.id, id);
  doc = (await dealerAdvance(wire(), "host", 100001, "finish"))!.doc;
  assert.ok(doc.finished);
  assert.equal(doc.public.deadline, undefined);
  assert.equal(await dealerAdvance(doc, "host", 200000), null);
  assert.deepEqual(
    await openJson(doc.receipts![id], keys.privateKey),
    original,
  );
});
test("paged room history is encrypted, scoped to a participant and session, and excludes cards", async (t) => {
  const g = createTable("holdem", true),
    { publicKey } = await loadRoomKeyPair();
  const claims = { 0: { clientId: "host", publicKey } };
  enroll(g, 1, claims);
  const l = g.ledger!;
  l.recent = Array.from({ length: 25 }, (_, i) => ({
    hand: i + 1,
    game: "holdem",
    at: i + 1,
    rows: [],
  }));
  let stored: Record<string, unknown> = {};
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (init.method === "PUT") {
      stored = JSON.parse(String(init.body));
      return Response.json({});
    }
    return Response.json(stored[url.split("/").at(-1)!.split(".")[0]] ?? null);
  });
  await archive(l, claims);
  assert.equal(l.recent.length, 5);
  assert.ok(!JSON.stringify(stored).includes("holdem"));
  const id = l.people[0].id;
  assert.equal((await older(l.page!, l.id, id)).rows.length, 20);
  await assert.rejects(older(l.page!, "other", id));
  await assert.rejects(older(l.page!, l.id, crypto.randomUUID()));
});
