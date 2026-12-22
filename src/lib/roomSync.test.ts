import { createTable } from "./rounds";
import { defaultMix } from "./mixed";
import { mulberry32 } from "./cards";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createInitialState, startHand } from "./game";
import {
  normalizeRoomDoc,
  prepareOnlineState,
  withPending,
  sameTurn,
  claimSeat,
  type RoomDoc,
} from "./firebaseRoom";
import { loadRoomKeyPair } from "./roomSeal";
import {
  dealerAdvance,
  packSealedRoom,
  playerView,
  openOwnHole,
} from "./roomSync";
import { appendChat, readChat } from "./roomChat";
import { variants, streets, upcards } from "./variants";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (k: string) => store.get(k),
    setItem: (k: string, v: string) => store.set(k, v),
  },
  configurable: true,
});
const wire = (d: RoomDoc) =>
  normalizeRoomDoc(
    JSON.parse(
      JSON.stringify(d, (_, v) =>
        v === null || (Array.isArray(v) && !v.length) ? undefined : v,
      ),
    ),
  )!;
test("two independent key pairs: private hands, chat, every street, reveal and synced rebuy", async () => {
  const host = await loadRoomKeyPair();
  store.clear();
  const guest = await loadRoomKeyPair();
  const use = (keys: typeof host) =>
    store.set("poker-room-keypair", JSON.stringify(keys));
  const seats = {
    0: { clientId: "host", publicKey: host.publicKey },
    1: { clientId: "guest", publicKey: guest.publicKey },
  };
  for (const v of variants) {
    const start = prepareOnlineState(createInitialState(v), new Set([0, 1]));
    start.players.forEach((p) => (p.stack = 5000));
    let doc = wire(await packSealedRoom(startHand(start), seats, 1, "host"));
    const chat = await appendChat(doc, 1, "test caption", "1");
    assert.ok(sameTurn(doc, chat));
    doc = wire(chat);
    assert.equal(await dealerAdvance(doc, "guest"), null);
    const seen = new Set();
    for (let step = 0; doc.public.street !== "showdown" && step < 16; step++) {
      const { street, toAct, players, currentBet } = doc.public;
      seen.add(street);
      const seat = toAct!;
      use(guest);
      const view = await playerView(doc, 1);
      assert.deepEqual(await openOwnHole(doc, 0), []);
      assert.equal(view.players[1].hole.length, players[1].holeCount);
      assert.deepEqual(view.board, doc.public.board);
      use(host);
      if (v === "stud")
        assert.deepEqual(
          upcards(view.players[0].hole),
          upcards(await openOwnHole(doc, 0)),
        );
      const action =
        street === "draw"
          ? { type: "draw" as const, discard: seat ? [1, 3] : [] }
          : {
              type:
                currentBet > players[seat].bet
                  ? ("call" as const)
                  : ("check" as const),
            };
      const queued = wire(
        withPending(doc, { kind: "action", seat, action }, doc.rev + 1),
      );
      assert.equal(sameTurn(doc, queued), false);
      const next = await dealerAdvance(queued, "host");
      assert.ok(next);
      assert.equal(next.doc.rev, doc.rev + 2);
      doc = wire(next.doc);
    }
    assert.deepEqual([...seen], streets[v]);
    assert.ok(doc.public.winners.length);
    assert.ok(!JSON.stringify(doc).includes('"deck"'));
    assert.ok(!JSON.stringify(doc).includes('"hole"'));
    assert.ok(!JSON.stringify(doc).includes("test caption"));
    const own = await openOwnHole(doc, 0);
    use(guest);
    const view = await playerView(doc, 1);
    assert.deepEqual(view.players[0].hole, own);
    assert.equal((await readChat(doc, 1))[0].text, "test caption");
    use(host);
    doc.public.players[1].stack = 0;
    const paid = await dealerAdvance(
      withPending(doc, { kind: "buyBack", seat: 1 }, doc.rev + 1),
      "host",
    );
    assert.ok(paid);
    use(guest);
    assert.equal((await playerView(wire(paid.doc), 1)).players[1].stack, 5000);
    use(host);
    const deadline = paid.doc.public.deadline!;
    assert.ok(deadline);
    assert.equal(await dealerAdvance(paid.doc, "guest", deadline), null);
    assert.equal(await dealerAdvance(paid.doc, "host", deadline - 1), null);
    const next = await dealerAdvance(paid.doc, "host", deadline);
    assert.equal(next?.state.handNo, doc.public.handNo + 1);
  }
});
test("full seats reject unknown client, reconnect recovers the claimed seat", () => {
  const seats = Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [i, { clientId: String(i) }]),
  );
  assert.equal(claimSeat(seats, "unknown").seat, -1);
  assert.equal(claimSeat(seats, "2").seat, 2);
});

test("room inactivity folds a missing actor and waits for a returning seat before rotating", async () => {
  const { publicKey } = await loadRoomKeyPair();
  const seats = {
    0: { clientId: "host", publicKey },
    1: { clientId: "guest", publicKey, seen: 50 },
  };
  const state = createTable("mixed", true, { ...defaultMix, length: 1 });
  const waiting = await packSealedRoom(state, seats, 1, "host");
  const initial = (await dealerAdvance(wire(waiting), "host", 100))!;
  const called = await dealerAdvance(
    withPending(
      initial.doc,
      { kind: "action", seat: 0, action: { type: "call" } },
      3,
    ),
    "host",
    200,
  );
  assert.equal(called?.state.toAct, 1);
  const free = (await dealerAdvance(wire(called!.doc), "host", 26000))!;
  assert.equal(free.state.notice?.action, "check");
  assert.equal(free.state.street, "flop");
  const raised = await dealerAdvance(
    withPending(
      initial.doc,
      { kind: "action", seat: 0, action: { type: "raise", amount: 300 } },
      3,
    ),
    "host",
    200,
  );
  const folded = (await dealerAdvance(wire(raised!.doc), "host", 26000))!;
  assert.equal(folded.state.notice?.action, "fold");
  assert.equal(folded.state.street, "showdown");
  assert.equal(folded.state.deadline, undefined);
  assert.equal(await dealerAdvance(folded.doc, "host", 30000), null);
  const back = wire(folded.doc);
  back.seats[1].seen = 31000;
  const resumed = (await dealerAdvance(back, "host", 31000))!;
  assert.equal(resumed.state.deadline, 36000);
  const advanced = (await dealerAdvance(resumed.doc, "host", 36000))!;
  assert.equal(advanced.state.variant, "omaha");
  assert.equal(advanced.state.handNo, 2);
  assert.equal(advanced.state.players[1].hole.length, 4);
  assert.equal(
    advanced.state.players[0].stack + advanced.state.players[1].stack + 150,
    10000,
  );
});

for (const mode of ["blackjack", "baccarat"] as const)
  test(
    mode + " encrypted shoe and idempotent deadlines across the Firebase wire",
    async () => {
      const { publicKey } = await loadRoomKeyPair();
      const seats = {
        0: { clientId: "host", publicKey },
        1: { clientId: "guest", publicKey },
      };
      const state = createTable(mode, true, undefined, 0, mulberry32(10));
      let doc = wire(await packSealedRoom(state, seats, 1, "host"));
      for (const seat of [0, 1]) {
        const pending = {
          kind: "casino" as const,
          seat,
          serial: seat,
          move: { type: "bet" as const, side: "banker" as const, amount: 100 },
          submitted: 500,
        };
        const queued = wire(withPending(doc, pending, doc.rev + 1));
        doc = wire((await dealerAdvance(queued, "host", 550))!.doc);
        assert.equal(doc.public.players[seat].stack, 4900);
        doc = wire(
          (await dealerAdvance(
            withPending(doc, pending, doc.rev + 1),
            "host",
            560,
          ))!.doc,
        );
        assert.equal(doc.public.players[seat].stack, 4900);
      }
      assert.ok(!JSON.stringify(doc).includes('"rank"'));
      const view = await playerView(doc, 1);
      assert.equal(view.deck.length, 0);
      assert.equal(await dealerAdvance(doc, "guest", 15000), null);
      for (let i = 0; i < 6 && doc.public.casino?.phase !== "settled"; i++) {
        doc = wire(
          (await dealerAdvance(doc, "host", doc.public.deadline!))!.doc,
        );
        if (doc.public.casino?.phase !== "settled")
          assert.equal(doc.public.casino!.dealer.length, 1);
      }
      const c = doc.public.casino!;
      assert.equal(c.phase, "settled");
      assert.equal(
        await dealerAdvance(doc, "host", doc.public.deadline! - 1),
        null,
      );
      for (const t of c.bets)
        assert.equal(doc.public.players[t.seat].stack, 4900 + t.returned);
      const next = (await dealerAdvance(doc, "host", doc.public.deadline!))!;
      assert.equal(next.state.casino!.bets.length, 0);
      assert.equal(next.state.handNo, 2);
      if (mode === "baccarat")
        assert.equal(next.state.casino!.records!.length, 1);
    },
  );

test("replaying an accepted action cannot consume another turn and reconnect preserves event IDs", async () => {
  const { publicKey } = await loadRoomKeyPair();
  const seats = {
    0: { clientId: "host", publicKey },
    1: { clientId: "guest", publicKey },
  };
  const first = (await dealerAdvance(
    await packSealedRoom(createTable("draw", true), seats, 1, "host"),
    "host",
    100,
  ))!;
  const { turnId } = await import("./turn");
  const action = {
    kind: "action" as const,
    seat: 0,
    action: { type: "call" as const },
    turn: turnId(first.state),
  };
  const called = (await dealerAdvance(
    withPending(first.doc, action, 3),
    "host",
    110,
  ))!;
  const raised = (await dealerAdvance(
    withPending(
      called.doc,
      { kind: "action", seat: 1, action: { type: "raise", amount: 300 } },
      5,
    ),
    "host",
    120,
  ))!;
  assert.equal(raised.state.toAct, 0);
  const repeated = (await dealerAdvance(
    withPending(raised.doc, action, 7),
    "host",
    130,
  ))!;
  assert.equal(repeated.state.toAct, 0);
  const ids = raised.state.events!.map((e) => e.id);
  assert.equal(new Set(ids).size, 4);
  for (const i of [0, 1])
    assert.deepEqual(
      (await playerView(wire(repeated.doc), i)).events?.map((e) => e.id),
      ids,
    );
  assert.equal(repeated.state.ledger!.last, 0);
});

test("practice host timer rejects late moves, resets for new actors, never removes a live player", async () => {
  const host = await loadRoomKeyPair();
  const seats = {
    0: { clientId: "host", publicKey: host.publicKey },
    1: { clientId: "guest", publicKey: host.publicKey },
  };
  const initial = createTable("holdem", true);
  initial.rules = {
    blind: 100,
    stack: 5000,
    seats: 2,
    turn: 15,
    bank: 10,
    disconnect: 45,
    rebuy: true,
  };
  const start = wire(await packSealedRoom(initial, seats, 1, "host"));
  const live = (await dealerAdvance(start, "host", 100))!;
  assert.equal(live.state.deadline, 25100);
  const guest = live.state.ledger!.people[1];
  const still = (await dealerAdvance(wire(live.doc), "host", 200, {
    remove: guest.id,
  }))!;
  assert.equal(still.state.ledger!.people[1].left, undefined);
  assert.equal(still.state.deadline, 25100);
  const { turnId } = await import("./turn");
  const queued = wire(
    withPending(
      still.doc,
      {
        kind: "action",
        seat: 0,
        turn: turnId(still.state),
        action: { type: "raise", amount: 5000 },
      },
      4,
    ),
  );
  const settled = (await dealerAdvance(queued, "host", 25101))!;
  assert.equal(settled.state.notice?.source, "timeout");
  assert.equal(settled.state.ledger!.last, 1);
  assert.ok(!settled.doc.sealedShowdown?.[0]);
  const show = wire(
    withPending(
      settled.doc,
      { kind: "show", seat: 1, turn: turnId(settled.state) },
      6,
    ),
  );
  const shown = (await dealerAdvance(show, "host", 25102))!;
  assert.ok(shown.doc.sealedShowdown?.[0]);
  assert.equal(shown.state.shownSeat, 1);
  const removed = (await dealerAdvance(wire(shown.doc), "host", 25103, {
    remove: guest.id,
  }))!;
  assert.equal(removed.state.ledger!.people[1].out, 5050);
  assert.ok(removed.doc.receipts?.[guest.id]);
});
