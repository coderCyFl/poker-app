import type { Card } from "./cards";
import type { GameState } from "./game";
import {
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
  if (!doc.dealerSealed || doc.dealerClientId !== clientId) return null;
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
