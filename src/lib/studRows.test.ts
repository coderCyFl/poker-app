import assert from "node:assert/strict";
import test from "node:test";
import { type Card } from "./cards";
import { studRows, upcards } from "./variants";
import { createTable } from "./rounds";
import { packRoom, viewFromRoom } from "./firebaseRoom";
const deal: Card[] = [
  { rank: 12, suit: "d" },
  { rank: 6, suit: "c" },
  { rank: 13, suit: "h" },
  { rank: 7, suit: "h" },
  { rank: 9, suit: "d" },
  { rank: 6, suit: "s" },
  { rank: 13, suit: "c" },
];
for (let street = 3; street <= 7; street++) {
  test(
    "Stud street " +
      street +
      " retains deal order and visibility even for matching ranks",
    () => {
      const hand = deal.slice(0, street);
      const original = structuredClone(hand);
      const { exposed, concealed } = studRows(hand);
      assert.deepEqual(exposed, original.slice(2, Math.min(street, 6)));
      assert.deepEqual(
        concealed,
        street === 7 ? [deal[0], deal[1], deal[6]] : deal.slice(0, 2),
      );
      assert.equal(exposed[0], hand[2]);
      assert.deepEqual(hand, original);
      const table = createTable("stud");
      table.players[0].hole = hand;
      const room = packRoom(
        table,
        { 0: { clientId: "a" }, 1: { clientId: "b" } },
        1,
      );
      const peer = viewFromRoom(room, 1, table.players[1].hole);
      assert.deepEqual(upcards(peer.players[0].hole), exposed);
      assert.deepEqual(room.public.players[0].exposed, exposed);
      for (const c of concealed)
        assert.ok(
          !peer.players[0].hole.some(
            (x) => x.rank === c.rank && x.suit === c.suit,
          ),
        );
    },
  );
}
