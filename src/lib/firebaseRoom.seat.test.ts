import assert from "node:assert/strict";
import test from "node:test";
import { createInitialState, startHand } from "./game";
import { claimSeat, occupiedSeats, prepareOnlineState } from "./firebaseRoom";
import { loadRoomKeyPair, openJson } from "./roomSeal";
import { dealerAdvance, openOwnHole, packSealedRoom } from "./roomSync";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) { return this.data.has(key) ? this.data.get(key)! : null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

const memory = new MemoryStorage();
Object.defineProperty(globalThis, "localStorage", { value: memory, configurable: true });

async function newPair() {
  memory.removeItem("poker-room-keypair");
  return loadRoomKeyPair();
}

function usePair(pair: { publicKey: JsonWebKey; privateKey: JsonWebKey }) {
  memory.setItem("poker-room-keypair", JSON.stringify(pair));
}

test("dealer seats a joined friend and seals that seat's hole cards", async () => {
  const hostKeys = await newPair();
  const guestKeys = await newPair();
  assert.notEqual(JSON.stringify(hostKeys.publicKey), JSON.stringify(guestKeys.publicKey));

  usePair(hostKeys);
  let state = createInitialState();
  state = prepareOnlineState(state, new Set([0]));
  state = startHand(state);
  const hostSeats = claimSeat({}, "host", hostKeys.publicKey).seats;
  let doc = await packSealedRoom(state, hostSeats, 1, "host", null);

  const claimed = claimSeat(doc.seats, "guest", guestKeys.publicKey);
  assert.equal(claimed.seat, 1);
  doc = { ...doc, seats: claimed.seats, rev: doc.rev + 1 };

  const guestBefore = (doc.public.players ?? []).find((p) => p.id === 1);
  assert.equal(guestBefore?.sittingOut, true);
  assert.equal(Boolean(doc.sealedHands?.["1"]), false);

  usePair(hostKeys);
  const advanced = await dealerAdvance(doc, "host");
  assert.ok(advanced, "dealer should republish after a friend joins");
  const next = advanced.doc;

  const guestAfter = (next.public.players ?? []).find((p) => p.id === 1);
  const hostAfter = (next.public.players ?? []).find((p) => p.id === 0);
  assert.equal(guestAfter?.sittingOut, false);
  assert.equal(hostAfter?.sittingOut, false);
  assert.ok(occupiedSeats(next.seats).has(1));
  assert.ok(next.sealedHands?.["0"]);
  assert.ok(next.sealedHands?.["1"]);

  const wire = JSON.stringify(next);
  assert.equal(wire.includes('"hands"'), false);
  assert.equal(wire.includes('"deck"'), false);
  const pub = JSON.stringify(next.public);
  assert.equal(pub.includes('"rank"'), false, "public state must not contain card ranks");

  usePair(guestKeys);
  const guestOwn = await openOwnHole(next, 1);
  assert.equal(guestOwn.length, 5);
  const guestSeesHost = await openOwnHole(next, 0);
  assert.equal(guestSeesHost.length, 0);

  usePair(hostKeys);
  const hostOwn = await openOwnHole(next, 0);
  assert.equal(hostOwn.length, 5);
  const hostSeesGuest = await openOwnHole(next, 1);
  assert.equal(hostSeesGuest.length, 0);

  assert.ok(next.dealerSealed);
  const bundle = await openJson<{ hands: Record<string, unknown[]> }>(next.dealerSealed!, hostKeys.privateKey);
  assert.equal(bundle.hands["1"].length, 5);
});

test("dealer deals a friend who joins after predraw was already dealt", async () => {
  const hostKeys = await newPair();
  const guestKeys = await newPair();
  usePair(hostKeys);

  let both = createInitialState();
  both = prepareOnlineState(both, new Set([0, 1]));
  both = startHand(both);
  assert.equal(both.street, "predraw");
  both.players = both.players.map((p) => (p.id === 1 ? { ...p, hole: [], sittingOut: true } : p));

  const hostOnly = claimSeat({}, "host", hostKeys.publicKey).seats;
  const seats = claimSeat(hostOnly, "guest", guestKeys.publicKey).seats;
  const doc = await packSealedRoom(both, seats, 3, "host", null);
  assert.equal(doc.public.street, "predraw");
  assert.equal((doc.public.players ?? []).find((p) => p.id === 1)?.sittingOut, true);
  assert.equal(Boolean(doc.sealedHands?.["1"]), false);

  usePair(hostKeys);
  const advanced = await dealerAdvance(doc, "host");
  assert.ok(advanced);
  const next = advanced.doc;
  assert.equal(next.public.street, "predraw");
  assert.equal((next.public.players ?? []).find((p) => p.id === 1)?.sittingOut, false);
  assert.ok(next.sealedHands?.["0"]);
  assert.ok(next.sealedHands?.["1"]);
  assert.equal(JSON.stringify(next).includes('"hands"'), false);
  assert.equal(JSON.stringify(next.public).includes('"rank"'), false);

  usePair(guestKeys);
  assert.equal((await openOwnHole(next, 1)).length, 5);
  assert.equal((await openOwnHole(next, 0)).length, 0);
  usePair(hostKeys);
  assert.equal((await openOwnHole(next, 0)).length, 5);
  assert.equal((await openOwnHole(next, 1)).length, 0);
});
