import { rules } from "./practiceRules";
import { normalizeCasino, type Move } from "./casino";
import { upcards, variants, type Variant } from "./variants";
import type { Card } from "./cards";
import type { GameState, HeroAction, Player, RoundInfo } from "./game";
import { firebaseDatabaseUrl, normalizeRoomCode } from "./room";
import type { SealedBlob } from "./roomSeal";

export type SyncStatus =
  "connected" | "not-connected" | "missing-room" | "error";

export type SeatClaim = {
  seen?: number;
  nickname?: string;
  avatar?: number;
  retired?: boolean;
  clientId: string;
  publicKey?: JsonWebKey;
};

export type PendingAction =
  | {
      kind: "casino";
      seat: number;
      move: Move;
      serial: number;
      submitted?: number;
    }
  | { kind: "action"; seat: number; action: HeroAction; turn?: string }
  | { kind: "pause" | "away"; seat: number; value: boolean }
  | {
      kind: "leave";
      seat: number;
      participant: string;
      immediate?: boolean;
      turn?: string;
    }
  | { kind: "show"; seat: number; turn: string }
  | { kind: "buyBack"; seat: number };

export type RoomPublic = RoundInfo & {
  variant: Variant;
  board: Card[];
  bringInSeat: number | null;
  startedAt: number;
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
  players: Array<
    Omit<Player, "hole" | "isHero"> & { holeCount: number; exposed?: Card[] }
  >;
};

export type ChatEntry = {
  id: string;
  seat: number;
  copies: Record<string, SealedBlob>;
};
export type RoomDoc = {
  receipts?: Record<string, SealedBlob>;
  books?: Record<string, SealedBlob>;
  sessionId?: string;
  closing?: boolean;
  finished?: boolean;
  chat?: ChatEntry[];
  rev: number;
  seats: Record<string, SeatClaim>;
  dealerClientId?: string;
  public: RoomPublic;
  sealedShowdown?: Record<string, SealedBlob>;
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
  for (const [seat, claim] of Object.entries(
    raw as Record<string, SeatClaim | null>,
  )) {
    if (claim && typeof claim === "object" && claim.clientId)
      seats[seat] = claim;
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
    if (value && typeof value === "object" && "data" in value)
      out[key] = value as SealedBlob;
  }
  return out;
}

export function normalizeRoomDoc(raw: unknown): RoomDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const doc = raw as Partial<RoomDoc> & {
    public?: Partial<RoomPublic>;
    hands?: unknown;
    deck?: unknown;
  };
  const pub: Partial<RoomPublic> = doc.public ?? {};
  const players = asArray<RoomPublic["players"][number]>(pub.players).map(
    (p) => ({
      ...p,
      drew: typeof p.drew === "number" ? p.drew : null,
      lastAction: p.lastAction ?? null,
      holeCount: typeof p.holeCount === "number" ? p.holeCount : 0,
    }),
  );
  return {
    rev: typeof doc.rev === "number" ? doc.rev : 0,
    receipts: doc.receipts,
    books: normalizeBlobMap(doc.books),
    sessionId: doc.sessionId,
    closing: doc.closing,
    finished: doc.finished,
    chat: asArray<ChatEntry>(doc.chat)
      .slice(-25)
      .map(({ id, seat, copies }) => ({
        id,
        seat,
        copies: normalizeBlobMap(copies),
      })),
    seats: normalizeSeats(doc.seats),
    dealerClientId: doc.dealerClientId,
    public: {
      ...roundInfo(pub),
      variant: variants.find((v) => v === pub.variant) ?? "draw",
      board: asArray<Card>(pub.board),
      bringInSeat: pub.bringInSeat ?? null,
      startedAt: pub.startedAt ?? 0,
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
    },
    sealedShowdown: normalizeBlobMap(doc.sealedShowdown),
    sealedHands: normalizeBlobMap(doc.sealedHands),
    dealerSealed: doc.dealerSealed,
    pending:
      doc.pending?.kind === "action" && doc.pending.action.type === "draw"
        ? {
            ...doc.pending,
            action: {
              type: "draw",
              discard: asArray<number>(doc.pending.action.discard),
            },
          }
        : (doc.pending ?? null),
  };
}

function roundInfo(s: RoundInfo): RoundInfo {
  return {
    shownSeat: s.shownSeat,
    rules: s.rules ? rules(s.rules) : undefined,
    reserve: s.reserve,
    serial: s.serial,
    notice: s.notice,
    dealSeconds: s.dealSeconds,
    casino: normalizeCasino(s.casino),
    mix: s.mix,
    history: s.history,
    deadline: s.deadline,
    paused: s.paused,
    awards: s.awards,
    away: s.away,
  };
}

export function toPublicState(state: GameState): RoomPublic {
  const pub: RoomPublic = {
    ...roundInfo(state),
    variant: state.variant,
    board: state.board,
    bringInSeat: state.bringInSeat,
    startedAt: state.startedAt,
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
      drew: typeof p.drew === "number" ? p.drew : null,
      lastAction: p.lastAction ?? null,
      exposed: state.variant === "stud" ? upcards(p.hole) : undefined,
      holeCount: p.hole.length,
    })),
  };

  return pub;
}

export type PackExtras = {
  dealerClientId?: string;
  sealedShowdown?: Record<string, SealedBlob>;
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
  if (extras.sealedHands && Object.keys(extras.sealedHands).length > 0)
    doc.sealedHands = extras.sealedHands;
  if (extras.sealedShowdown) doc.sealedShowdown = extras.sealedShowdown;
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
  const players: Player[] = (doc.public.players ?? []).map((p) => {
    const count = p.holeCount ?? 0;
    let hole: Card[] = [];
    if (p.id === mySeat && ownHole.length > 0) hole = ownHole.slice();
    else if (knownHands[String(p.id)]?.length)
      hole = knownHands[String(p.id)].slice();
    else
      hole = Array.from(
        { length: count },
        (_, i) =>
          (doc.public.variant === "stud" && i >= 2 && i < 6
            ? p.exposed?.[i - 2]
            : undefined) ?? { ...PLACEHOLDER },
      );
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
      drew: typeof p.drew === "number" ? p.drew : null,
      lastAction: p.lastAction ?? null,
      isHero: p.id === mySeat,
    };
  });
  return {
    players,
    ...roundInfo(doc.public),
    variant: doc.public.variant ?? "draw",
    board: asArray<Card>(doc.public.board),
    bringInSeat: doc.public.bringInSeat ?? null,
    startedAt: doc.public.startedAt ?? 0,
    dealer: doc.public.dealer,
    deck: [],
    pot: doc.public.pot,
    street: doc.public.street,
    toAct: doc.public.toAct ?? null,
    currentBet: doc.public.currentBet,
    minRaise: doc.public.minRaise,
    drawsLeft: doc.public.drawsLeft,
    handNo: doc.public.handNo,
    winners: asArray<number>(doc.public.winners),
    winnerTextEn: doc.public.winnerTextEn,
    winnerTextZh: doc.public.winnerTextZh,
    previousHero: [],
    sbSeat: doc.public.sbSeat ?? null,
    bbSeat: doc.public.bbSeat ?? null,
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
        return {
          seats: { ...normalized, [seat]: { ...claim, publicKey } },
          seat: Number(seat),
        };
      }
      return { seats: normalized, seat: Number(seat) };
    }
  }
  for (let seat = 0; seat < seatCount; seat++) {
    if (!normalized[String(seat)]) {
      const claim: SeatClaim = publicKey
        ? { clientId, publicKey }
        : { clientId };
      return { seats: { ...normalized, [String(seat)]: claim }, seat };
    }
  }
  return { seats: normalized, seat: -1 };
}

export function occupiedSeats(seats: Record<string, SeatClaim>): Set<number> {
  return new Set(Object.keys(normalizeSeats(seats)).map((n) => Number(n)));
}

export type Snapshot = { doc: RoomDoc; etag: string };
export async function fetchRoom(code: string): Promise<Snapshot> {
  const res = await fetch(roomUrl(code), {
    cache: "no-store",
    headers: { "X-Firebase-ETag": "true" },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error("offline");
  const etag = res.headers.get("ETag");
  if (!etag) throw new Error("offline");
  const doc = normalizeRoomDoc(await res.json());
  if (!doc) throw new Error("missing");
  return { doc, etag };
}

// A failed precondition is a conflict, never retry an action against a newer turn.
export async function writeRoom(code: string, doc: RoomDoc, etag: string) {
  const res = await fetch(roomUrl(code), {
    method: "PUT",
    headers: { "Content-Type": "application/json", "If-Match": etag },
    body: JSON.stringify(doc),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(res.status === 412 ? "conflict" : "offline");
  return res;
}

export function prepareOnlineState(
  state: GameState,
  occupied: Set<number>,
): GameState {
  const players = state.players.map((p) => ({
    ...p,
    sittingOut:
      !occupied.has(p.id) ||
      (state.street === "showdown" && !!state.away?.includes(p.id)),
    hole: (p.hole ?? []).slice(),
  }));
  return { ...state, players, deck: (state.deck ?? []).slice() };
}

export function dealtHoleCount(doc: RoomDoc): number {
  return (doc.public.players ?? []).reduce(
    (sum, p) => sum + (p.holeCount ?? 0),
    0,
  );
}

export function withPending(
  doc: RoomDoc,
  pending: PendingAction | null,
  rev: number,
  seats?: Record<string, SeatClaim>,
): RoomDoc {
  const next: RoomDoc = {
    ...doc,
    rev,
    seats: normalizeSeats(seats ?? doc.seats),
  };
  if (pending) next.pending = pending;
  else delete next.pending;
  return next;
}

export function sameTurn(before: RoomDoc, after: RoomDoc) {
  return (
    !before.pending &&
    !after.pending &&
    before.dealerSealed?.data === after.dealerSealed?.data &&
    JSON.stringify(before.seats, (key, value) =>
      key === "seen" ? undefined : value,
    ) ===
      JSON.stringify(after.seats, (key, value) =>
        key === "seen" ? undefined : value,
      ) &&
    JSON.stringify(before.public) === JSON.stringify(after.public)
  );
}
