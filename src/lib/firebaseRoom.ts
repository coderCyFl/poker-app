import type { Card } from "./cards";
import type { GameState, HeroAction, Player } from "./game";
import { firebaseDatabaseUrl, normalizeRoomCode } from "./room";
import type { SealedBlob } from "./roomSeal";

export type SyncStatus = "connected" | "not-connected" | "missing-room" | "error";

export type SeatClaim = {
  clientId: string;
  publicKey?: JsonWebKey;
};

export type PendingAction =
  | { kind: "action"; seat: number; action: HeroAction }
  | { kind: "nextHand"; seat: number };

export type RoomPublic = {
  street: GameState["street"];
  dealer: number;
  pot: number;
  toAct: number | null;
  currentBet: number;
  minRaise: number;
  drawsLeft: number;
  handNo: number;
  winners: number[];
  winnerTextEn: string;
  winnerTextZh: string;
  sbSeat: number | null;
  bbSeat: number | null;
  players: Array<Omit<Player, "hole" | "isHero"> & { holeCount: number }>;
  revealed?: Record<string, Card[]>;
};

export type RoomDoc = {
  rev: number;
  seats: Record<string, SeatClaim>;
  dealerClientId?: string;
  public: RoomPublic;
  sealedHands?: Record<string, SealedBlob>;
  dealerSealed?: SealedBlob;
  pending?: PendingAction | null;
};

const PLACEHOLDER: Card = { rank: 2, suit: "s" };

export function roomUrl(code: string): string {
  const normalized = normalizeRoomCode(code);
  return `${firebaseDatabaseUrl()}/rooms/${normalized}.json`;
}

function asArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value.filter((item) => item != null) as T[];
  if (value && typeof value === "object") {
    return Object.keys(value as Record<string, T>)
      .sort((a, b) => Number(a) - Number(b))
      .map((key) => (value as Record<string, T>)[key])
      .filter((item) => item != null);
  }
  return [];
}

export function normalizeSeats(raw: unknown): Record<string, SeatClaim> {
  const seats: Record<string, SeatClaim> = {};
  if (!raw || typeof raw !== "object") return seats;
  if (Array.isArray(raw)) {
    raw.forEach((claim, index) => {
      if (claim && typeof claim === "object" && "clientId" in claim) {
        seats[String(index)] = claim as SeatClaim;
      }
    });
    return seats;
  }
  for (const [seat, claim] of Object.entries(raw as Record<string, SeatClaim | null>)) {
    if (claim && typeof claim === "object" && claim.clientId) seats[seat] = claim;
  }
  return seats;
}

function normalizeBlobMap(raw: unknown): Record<string, SealedBlob> {
  const out: Record<string, SealedBlob> = {};
  if (!raw || typeof raw !== "object") return out;
  const entries = Array.isArray(raw)
    ? raw.map((value, index) => [String(index), value] as const)
    : Object.entries(raw as Record<string, SealedBlob | null>);
  for (const [key, value] of entries) {
    if (value && typeof value === "object" && "data" in value) out[key] = value as SealedBlob;
  }
  return out;
}

export function normalizeRoomDoc(raw: unknown): RoomDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const doc = raw as Partial<RoomDoc> & { public?: Partial<RoomPublic>; hands?: unknown; deck?: unknown };
  const pub: Partial<RoomPublic> = doc.public ?? {};
  const players = asArray<RoomPublic["players"][number]>(pub.players).map((p) => ({
    ...p,
    holeCount: typeof p.holeCount === "number" ? p.holeCount : 0,
  }));
  return {
    rev: typeof doc.rev === "number" ? doc.rev : 0,
    seats: normalizeSeats(doc.seats),
    dealerClientId: doc.dealerClientId,
    public: {
      street: pub.street ?? "showdown",
      dealer: pub.dealer ?? 0,
      pot: pub.pot ?? 0,
      toAct: pub.toAct ?? null,
      currentBet: pub.currentBet ?? 0,
      minRaise: pub.minRaise ?? 0,
      drawsLeft: pub.drawsLeft ?? 0,
      handNo: pub.handNo ?? 0,
      winners: asArray<number>(pub.winners),
      winnerTextEn: pub.winnerTextEn ?? "",
      winnerTextZh: pub.winnerTextZh ?? "",
      sbSeat: pub.sbSeat ?? null,
      bbSeat: pub.bbSeat ?? null,
      players,
      revealed: pub.revealed,
    },
    sealedHands: normalizeBlobMap(doc.sealedHands),
    dealerSealed: doc.dealerSealed,
    pending: doc.pending ?? null,
  };
}

export function toPublicState(state: GameState): RoomPublic {
  const revealed: Record<string, Card[]> = {};
  if (state.street === "showdown") {
    for (const p of state.players) {
      if (!p.folded && !p.sittingOut && p.hole.length > 0) revealed[String(p.id)] = p.hole.slice();
    }
  }
  const pub: RoomPublic = {
    street: state.street,
    dealer: state.dealer,
    pot: state.pot,
    toAct: state.toAct,
    currentBet: state.currentBet,
    minRaise: state.minRaise,
    drawsLeft: state.drawsLeft,
    handNo: state.handNo,
    winners: (state.winners ?? []).slice(),
    winnerTextEn: state.winnerTextEn,
    winnerTextZh: state.winnerTextZh,
    sbSeat: state.sbSeat,
    bbSeat: state.bbSeat,
    players: state.players.map((p) => ({
      id: p.id,
      nameEn: p.nameEn,
      nameZh: p.nameZh,
      stack: p.stack,
      bet: p.bet,
      committed: p.committed,
      folded: p.folded,
      sittingOut: p.sittingOut,
      allIn: p.allIn,
      acted: p.acted,
      drew: p.drew,
      lastAction: p.lastAction,
      holeCount: p.hole.length,
    })),
  };
  if (Object.keys(revealed).length > 0) pub.revealed = revealed;
  return pub;
}

export type PackExtras = {
  dealerClientId?: string;
  sealedHands?: Record<string, SealedBlob>;
  dealerSealed?: SealedBlob;
  pending?: PendingAction | null;
};

export function packRoom(
  state: GameState,
  seats: Record<string, SeatClaim>,
  rev: number,
  extras: PackExtras = {},
): RoomDoc {
  const doc: RoomDoc = {
    rev,
    seats: normalizeSeats(seats),
    public: toPublicState(state),
  };
  if (extras.dealerClientId) doc.dealerClientId = extras.dealerClientId;
  if (extras.sealedHands && Object.keys(extras.sealedHands).length > 0) doc.sealedHands = extras.sealedHands;
  if (extras.dealerSealed) doc.dealerSealed = extras.dealerSealed;
  if (extras.pending) doc.pending = extras.pending;
  return doc;
}

export function viewFromRoom(
  doc: RoomDoc,
  mySeat: number,
  ownHole: Card[] = [],
  knownHands: Record<string, Card[]> = {},
): GameState {
  const showdown = doc.public.street === "showdown";
  const revealed = doc.public.revealed ?? {};
  const players: Player[] = (doc.public.players ?? []).map((p) => {
    const count = p.holeCount ?? 0;
    let hole: Card[] = [];
    if (p.id === mySeat && ownHole.length > 0) hole = ownHole.slice();
    else if (knownHands[String(p.id)]?.length) hole = knownHands[String(p.id)].slice();
    else if (showdown && revealed[String(p.id)]?.length) hole = revealed[String(p.id)].slice();
    else hole = Array.from({ length: count }, () => ({ ...PLACEHOLDER }));
    return {
      id: p.id,
      nameEn: p.nameEn,
      nameZh: p.nameZh,
      stack: p.stack,
      hole,
      bet: p.bet,
      committed: p.committed,
      folded: p.folded,
      sittingOut: p.sittingOut,
      allIn: p.allIn,
      acted: p.acted,
      drew: p.drew,
      lastAction: p.lastAction,
      isHero: p.id === mySeat,
    };
  });
  return {
    players,
    dealer: doc.public.dealer,
    deck: [],
    pot: doc.public.pot,
    street: doc.public.street,
    toAct: doc.public.toAct,
    currentBet: doc.public.currentBet,
    minRaise: doc.public.minRaise,
    drawsLeft: doc.public.drawsLeft,
    handNo: doc.public.handNo,
    winners: asArray<number>(doc.public.winners),
    winnerTextEn: doc.public.winnerTextEn,
    winnerTextZh: doc.public.winnerTextZh,
    previousHero: [],
    sbSeat: doc.public.sbSeat,
    bbSeat: doc.public.bbSeat,
  };
}

export function claimSeat(
  seats: Record<string, SeatClaim>,
  clientId: string,
  publicKey?: JsonWebKey,
  seatCount = 6,
): { seats: Record<string, SeatClaim>; seat: number } {
  const normalized = normalizeSeats(seats);
  for (const [seat, claim] of Object.entries(normalized)) {
    if (claim?.clientId === clientId) {
      if (publicKey && !claim.publicKey) {
        return { seats: { ...normalized, [seat]: { ...claim, publicKey } }, seat: Number(seat) };
      }
      return { seats: normalized, seat: Number(seat) };
    }
  }
  for (let seat = 0; seat < seatCount; seat++) {
    if (!normalized[String(seat)]) {
      const claim: SeatClaim = publicKey ? { clientId, publicKey } : { clientId };
      return { seats: { ...normalized, [String(seat)]: claim }, seat };
    }
  }
  return { seats: normalized, seat: 0 };
}

export function occupiedSeats(seats: Record<string, SeatClaim>): Set<number> {
  return new Set(Object.keys(normalizeSeats(seats)).map((n) => Number(n)));
}

async function readJson(url: string): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(url);
  if (!res.ok) return { ok: false, status: res.status, data: null };
  return { ok: true, status: res.status, data: await res.json() };
}

export async function fetchRoom(code: string): Promise<{ status: SyncStatus; doc: RoomDoc | null }> {
  const normalized = normalizeRoomCode(code);
  if (normalized.length < 4) return { status: "error", doc: null };
  try {
    const result = await readJson(roomUrl(normalized));
    if (result.status === 401 || result.status === 403) return { status: "not-connected", doc: null };
    if (!result.ok) return { status: "error", doc: null };
    if (result.data == null) return { status: "missing-room", doc: null };
    return { status: "connected", doc: normalizeRoomDoc(result.data) };
  } catch {
    return { status: "not-connected", doc: null };
  }
}

export async function writeRoom(code: string, doc: RoomDoc): Promise<SyncStatus> {
  try {
    const res = await fetch(roomUrl(code), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(doc),
    });
    if (res.status === 401 || res.status === 403) return "not-connected";
    if (!res.ok) return "error";
    return "connected";
  } catch {
    return "not-connected";
  }
}

export function prepareOnlineState(state: GameState, occupied: Set<number>): GameState {
  const players = state.players.map((p) => ({
    ...p,
    sittingOut: !occupied.has(p.id),
    hole: (p.hole ?? []).slice(),
  }));
  return { ...state, players, deck: (state.deck ?? []).slice() };
}

export function dealtHoleCount(doc: RoomDoc): number {
  return (doc.public.players ?? []).reduce((sum, p) => sum + (p.holeCount ?? 0), 0);
}

export function withPending(doc: RoomDoc, pending: PendingAction | null, rev: number, seats?: Record<string, SeatClaim>): RoomDoc {
  const next: RoomDoc = {
    ...doc,
    rev,
    seats: normalizeSeats(seats ?? doc.seats),
  };
  if (pending) next.pending = pending;
  else delete next.pending;
  return next;
}
