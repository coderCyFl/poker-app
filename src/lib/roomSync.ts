import type { Card } from "./cards";
import { applyAction, startHand, type GameState } from "./game";
import {
  occupiedSeats,
  prepareOnlineState,
  viewFromRoom,
  packRoom,
  type PackExtras,
  type RoomDoc,
  type SeatClaim,
} from "./firebaseRoom";
import { loadRoomKeyPair, openJson, sealJson, type DealerBundle, type SealedBlob } from "./roomSeal";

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
  const dealerSeat = Object.entries(seats).find(([, claim]) => claim.clientId === dealerClientId)?.[0];
  const dealerKey = dealerSeat ? seats[dealerSeat]?.publicKey : undefined;
  let dealerSealed: SealedBlob | undefined;
  if (dealerKey) {
    const bundle: DealerBundle = { deck: (state.deck ?? []).slice(), hands };
    dealerSealed = await sealJson(bundle, dealerKey);
  }
  return { dealerClientId, sealedHands, dealerSealed };
}

export async function openOwnHole(doc: RoomDoc, mySeat: number): Promise<Card[]> {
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

export async function openDealerBundle(doc: RoomDoc, clientId: string): Promise<DealerBundle | null> {
  const dealerId = doc.dealerClientId ?? doc.seats?.["0"]?.clientId;
  if (!doc.dealerSealed || dealerId !== clientId) return null;
  try {
    const keys = await loadRoomKeyPair();
    const bundle = await openJson<DealerBundle>(doc.dealerSealed, keys.privateKey);
    return {
      deck: Array.isArray(bundle.deck) ? bundle.deck : [],
      hands: bundle.hands ?? {},
    };
  } catch {
    return null;
  }
}

export function applyDealerBundle(state: GameState, bundle: DealerBundle | null): GameState {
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

export function seatOfClient(seats: Record<string, SeatClaim>, clientId: string): number {
  for (const [seat, claim] of Object.entries(seats)) {
    if (claim.clientId === clientId) return Number(seat);
  }
  return 0;
}

function seatNeedsCards(state: GameState, occupied: Set<number>): boolean {
  return state.players.some((p) => occupied.has(p.id) && p.hole.length === 0);
}

function seatingOutOfDate(doc: RoomDoc, occupied: Set<number>): boolean {
  return (doc.public.players ?? []).some((p) => occupied.has(p.id) && p.sittingOut);
}

function sealedHandMissing(doc: RoomDoc, state: GameState, occupied: Set<number>): boolean {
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

export async function dealerAdvance(doc: RoomDoc, clientId: string): Promise<{ doc: RoomDoc; state: GameState } | null> {
  const dealerId = doc.dealerClientId ?? doc.seats["0"]?.clientId ?? clientId;
  if (dealerId !== clientId) return null;
  const bundle = await openDealerBundle(doc, clientId);
  const dealerSeat = seatOfClient(doc.seats, clientId);
  let state = viewFromRoom(doc, dealerSeat, [], bundle?.hands ?? {});
  state = applyDealerBundle(state, bundle);
  const occupied = occupiedSeats(doc.seats);
  state = prepareOnlineState(state, occupied);

  let changed = false;
  if (doc.pending) {
    if (doc.pending.kind === "nextHand") {
      state = startHand(state);
    } else {
      state = applyAction(state, doc.pending.seat, doc.pending.action);
    }
    changed = true;
  } else if (
    occupied.size >= 2 &&
    seatNeedsCards(state, occupied) &&
    (state.street === "showdown" || nobodyActed(state))
  ) {
    state = startHand(state);
    changed = true;
  } else if (seatingOutOfDate(doc, occupied) || sealedHandMissing(doc, state, occupied)) {
    changed = true;
  }
  if (!changed) return null;
  const rev = (doc.rev ?? 0) + 1;
  const packed = await packSealedRoom(state, doc.seats, rev, dealerId, null);
  return { doc: packed, state };
}
