import { casinoTick, casinoAction } from "./casino";
import { rotation } from "./mixed";
import { advancePoker } from "./rounds";
import type { Card } from "./cards";
import { applyAction, buyBack, startHand, type GameState } from "./game";
import {
  occupiedSeats,
  prepareOnlineState,
  viewFromRoom,
  packRoom,
  type PackExtras,
  type RoomDoc,
  type SeatClaim,
} from "./firebaseRoom";
import {
  loadRoomKeyPair,
  openJson,
  sealJson,
  type DealerBundle,
  type SealedBlob,
} from "./roomSeal";

export async function sealRoomExtras(
  state: GameState,
  seats: Record<string, SeatClaim>,
  dealerClientId: string,
): Promise<PackExtras> {
  const sealedHands: Record<string, SealedBlob> = {};
  const hands: Record<string, Card[]> = {};
  for (const p of state.players) {
    hands[String(p.id)] = p.hole.slice();
    const pub = seats[String(p.id)]?.publicKey;
    if (pub && p.hole.length > 0) {
      sealedHands[String(p.id)] = await sealJson(p.hole, pub);
    }
  }
  const dealerSeat = Object.entries(seats).find(
    ([, claim]) => claim.clientId === dealerClientId,
  )?.[0];
  const dealerKey = dealerSeat ? seats[dealerSeat]?.publicKey : undefined;
  let dealerSealed: SealedBlob | undefined;
  if (dealerKey) {
    const bundle: DealerBundle = { deck: (state.deck ?? []).slice(), hands };
    dealerSealed = await sealJson(bundle, dealerKey);
  }
  const shown = state.players.filter((p) => !p.folded && p.hole.length > 0);
  const sealedShowdown: Record<string, SealedBlob> = {};
  if (state.street === "showdown" && shown.length > 1) {
    const reveal = Object.fromEntries(shown.map((p) => [p.id, p.hole]));
    for (const [id, claim] of Object.entries(seats)) {
      if (claim.publicKey && hands[id]?.length)
        sealedShowdown[id] = await sealJson(reveal, claim.publicKey);
    }
  }
  return { dealerClientId, sealedHands, dealerSealed, sealedShowdown };
}

export async function playerView(doc: RoomDoc, seat: number) {
  const own = await openOwnHole(doc, seat);
  if (own.length !== doc.public.players[seat].holeCount)
    throw new Error("keys");
  const reveal = doc.sealedShowdown?.[seat];
  const known = reveal
    ? await openJson<Record<string, Card[]>>(
        reveal,
        (await loadRoomKeyPair()).privateKey,
      )
    : {};
  return viewFromRoom(doc, seat, own, known);
}

export async function openOwnHole(
  doc: RoomDoc,
  mySeat: number,
): Promise<Card[]> {
  const blob = doc.sealedHands?.[String(mySeat)];
  if (!blob) return [];
  try {
    const keys = await loadRoomKeyPair();
    const hole = await openJson<Card[]>(blob, keys.privateKey);
    return Array.isArray(hole) ? hole : [];
  } catch {
    return [];
  }
}

export async function openDealerBundle(
  doc: RoomDoc,
  clientId: string,
): Promise<DealerBundle | null> {
  const dealerId = doc.dealerClientId ?? doc.seats?.["0"]?.clientId;
  if (!doc.dealerSealed || dealerId !== clientId) return null;
  try {
    const keys = await loadRoomKeyPair();
    const bundle = await openJson<DealerBundle>(
      doc.dealerSealed,
      keys.privateKey,
    );
    return {
      deck: Array.isArray(bundle.deck) ? bundle.deck : [],
      hands: bundle.hands ?? {},
    };
  } catch {
    return null;
  }
}

export function applyDealerBundle(
  state: GameState,
  bundle: DealerBundle | null,
): GameState {
  if (!bundle) return state;
  return {
    ...state,
    deck: (bundle.deck ?? []).slice(),
    players: state.players.map((p) => ({
      ...p,
      hole: (bundle.hands?.[String(p.id)] ?? p.hole ?? []).slice(),
    })),
  };
}

export async function packSealedRoom(
  state: GameState,
  seats: Record<string, SeatClaim>,
  rev: number,
  dealerClientId: string,
  pending: RoomDoc["pending"] = null,
): Promise<RoomDoc> {
  const extras = await sealRoomExtras(state, seats, dealerClientId);
  extras.pending = pending;
  return packRoom(state, seats, rev, extras);
}

export function bundleFromState(state: GameState): DealerBundle {
  const hands: Record<string, Card[]> = {};
  for (const p of state.players) hands[String(p.id)] = (p.hole ?? []).slice();
  return { deck: (state.deck ?? []).slice(), hands };
}

export function seatOfClient(
  seats: Record<string, SeatClaim>,
  clientId: string,
): number {
  for (const [seat, claim] of Object.entries(seats)) {
    if (claim.clientId === clientId) return Number(seat);
  }
  return -1;
}

function seatNeedsCards(state: GameState, occupied: Set<number>): boolean {
  return state.players.some(
    (p) => occupied.has(p.id) && p.stack > 0 && p.hole.length === 0,
  );
}

function seatingOutOfDate(doc: RoomDoc, occupied: Set<number>): boolean {
  return (doc.public.players ?? []).some(
    (p) => occupied.has(p.id) && p.sittingOut,
  );
}

function sealedHandMissing(
  doc: RoomDoc,
  state: GameState,
  occupied: Set<number>,
): boolean {
  return state.players.some((p) => {
    if (!occupied.has(p.id) || p.hole.length === 0) return false;
    const seat = doc.seats[String(p.id)];
    if (!seat?.publicKey) return false;
    return !doc.sealedHands?.[String(p.id)];
  });
}

function nobodyActed(state: GameState): boolean {
  return state.players.every((p) => !p.acted && p.lastAction == null);
}

export async function dealerAdvance(
  doc: RoomDoc,
  clientId: string,
  now = Date.now(),
): Promise<{ doc: RoomDoc; state: GameState } | null> {
  const dealerId = doc.dealerClientId ?? doc.seats["0"]?.clientId ?? clientId;
  if (dealerId !== clientId) return null;
  const bundle = await openDealerBundle(doc, clientId);
  const dealerSeat = seatOfClient(doc.seats, clientId);
  if (!bundle || dealerSeat < 0) throw new Error("keys");
  let state = viewFromRoom(doc, dealerSeat, [], bundle?.hands ?? {});
  state = applyDealerBundle(state, bundle);
  const occupied = occupiedSeats(doc.seats);
  state = prepareOnlineState(state, occupied);

  if (state.casino) {
    const action = doc.pending;
    const next =
      action?.kind === "casino" && occupied.has(action.seat)
        ? casinoAction(
            state,
            action.seat,
            action.move,
            action.serial,
            action.submitted ?? now,
          )
        : casinoTick(state, now);
    if (!action && next === state && !seatingOutOfDate(doc, occupied))
      return null;
    const packed = await packSealedRoom(next, doc.seats, doc.rev + 1, dealerId);
    packed.chat = doc.chat;
    return { doc: packed, state: next };
  }
  const connected = new Set(
    [...occupied].filter(
      (i) =>
        i === dealerSeat ||
        doc.seats[i].seen === undefined ||
        now - doc.seats[i].seen! < 25000,
    ),
  );
  let changed = false;
  if (doc.pending) {
    if (!occupied.has(doc.pending.seat)) throw new Error("conflict");
    if (doc.pending.kind === "pause" && doc.pending.seat === dealerSeat) {
      state.paused = doc.pending.value;
      delete state.deadline;
    } else if (doc.pending.kind === "away") {
      const away = new Set(state.away);
      if (doc.pending.value) away.add(doc.pending.seat);
      else away.delete(doc.pending.seat);
      state.away = [...away];
    } else if (doc.pending.kind === "buyBack") {
      state = buyBack(state, doc.pending.seat);
    } else if (doc.pending.kind === "action") {
      state = applyAction(state, doc.pending.seat, doc.pending.action);
    }
    changed = true;
  } else if (state.toAct !== null && !connected.has(state.toAct)) {
    state = applyAction(
      state,
      state.toAct,
      state.street === "draw"
        ? { type: "draw", discard: [] }
        : { type: "fold" },
    );
    changed = true;
  } else if (
    !state.paused &&
    connected.size >= 2 &&
    seatNeedsCards(state, occupied) &&
    state.players.filter((p) => !p.sittingOut && p.stack > 0).length >= 2 &&
    ((state.street === "showdown" && !state.winners.length) ||
      (state.street === "predraw" &&
        nobodyActed(state) &&
        state.players.filter((p) => p.hole.length).length < 2))
  ) {
    // Restore blinds if recovering an incomplete initial deal.
    if (state.street === "predraw")
      for (const player of state.players) player.stack += player.committed;
    state = prepareOnlineState(state, connected);
    if (state.mix && !state.handNo)
      state.mix = rotation(
        state.mix,
        state.variant,
        state.players.filter((p) => !p.sittingOut && p.stack).length,
      );
    state = startHand(state);
    changed = true;
  } else if (
    (state.street !== "showdown" &&
      seatingOutOfDate(
        doc,
        new Set([...occupied].filter((i) => !state.away?.includes(i))),
      )) ||
    sealedHandMissing(doc, state, occupied)
  ) {
    changed = true;
  }
  if (state.street !== "showdown") {
    // Keep skipped seats out of the hand even when their heartbeat resumes.
    for (const p of state.players)
      if (!p.hole.length && state.away?.includes(p.id)) p.sittingOut = true;
  }
  if (state.street === "showdown") {
    const ready = prepareOnlineState(state, connected);
    const next = advancePoker(ready, now, false);
    if (
      next !== ready ||
      ready.players.some(
        (p, i) => p.sittingOut !== doc.public.players[i].sittingOut,
      )
    ) {
      state = next;
      changed = true;
    }
  }
  if (!changed) return null;
  const rev = (doc.rev ?? 0) + 1;
  const packed = await packSealedRoom(state, doc.seats, rev, dealerId, null);
  packed.chat = doc.chat;
  return { doc: packed, state };
}
