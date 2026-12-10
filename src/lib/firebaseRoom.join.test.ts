import assert from "node:assert/strict";
import test from "node:test";
import { createInitialState, startHand } from "./game";
import {
  claimSeat,
  normalizeRoomDoc,
  packRoom,
  prepareOnlineState,
  viewFromRoom,
} from "./firebaseRoom";

test("join survives Firebase dropping empty winners and turning seats into an array", () => {
  const firebaseLike = {
    rev: 1,
    seats: [{ clientId: "host" }],
    public: {
      street: "showdown",
      dealer: 0,
      pot: 0,
      toAct: null,
      players: [
        { id: 0, nameEn: "You", nameZh: "你", stack: 1000, bet: 0, committed: 0, folded: false, sittingOut: false, allIn: false, acted: false, drew: null, lastAction: null, holeCount: 0 },
      ],
    },
    hands: { "0": [{ rank: 14, suit: "s" }] },
    deck: [{ rank: 2, suit: "h" }],
  };
  const doc = normalizeRoomDoc(firebaseLike);
  assert.ok(doc);
  const view = viewFromRoom(doc, 1);
  assert.deepEqual(view.winners, []);
  assert.equal(view.deck.length, 0);
  const claimed = claimSeat(doc.seats, "guest");
  assert.equal(claimed.seat, 1);
  assert.equal(claimed.seats["0"].clientId, "host");
  assert.equal(claimed.seats["1"].clientId, "guest");
  const stored = JSON.stringify(doc);
  assert.equal(stored.includes('"hands"'), false);
  assert.equal(stored.includes('"deck"'), false);
});

test("packed room omits plaintext hands and deck", () => {
  let state = prepareOnlineState(createInitialState(), new Set([0, 1]));
  state = startHand(state);
  const packed = packRoom(state, { "0": { clientId: "a" }, "1": { clientId: "b" } }, 2);
  const json = JSON.stringify(packed);
  assert.equal("hands" in packed, false);
  assert.equal("deck" in packed, false);
  assert.equal(json.includes('"hole"'), false);
});
