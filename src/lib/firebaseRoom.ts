import type { Card } from "./cards";
import type { GameState, Player } from "./game";
import { firebaseDatabaseUrl, normalizeRoomCode } from "./room";

export type SyncStatus = "connected" | "not-connected" | "missing-room" | "error";

export type SeatClaim = {
  clientId: string;
};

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
};

export type RoomDoc = {
  rev: number;
  seats: Record<string, SeatClaim>;
  public: RoomPublic;
  hands: Record<string, Card[]>;
  deck: Card[];
};

export function roomUrl(code: string): string {
  const normalized = normalizeRoomCode(code);
  return `${firebaseDatabaseUrl()}/rooms/${normalized}.json`;
}

export function toPublicState(state: GameState): RoomPublic {
  return {
    street: state.street,
    dealer: state.dealer,
    pot: state.pot,
    toAct: state.toAct,
    currentBet: state.currentBet,
    minRaise: state.minRaise,
    drawsLeft: state.drawsLeft,
    handNo: state.handNo,
    winners: state.winners.slice(),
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
}

export function packRoom(state: GameState, seats: Record<string, SeatClaim>, rev: number): RoomDoc {
  const hands: Record<string, Card[]> = {};
  for (const p of state.players) hands[String(p.id)] = p.hole.slice();
  return {
    rev,
    seats,
    public: toPublicState(state),
    hands,
    deck: state.deck.slice(),
  };
}

export function viewFromRoom(doc: RoomDoc, mySeat: number): GameState {
  const players: Player[] = doc.public.players.map((p) => {
    const stored = doc.hands?.[String(p.id)] ?? [];
    const mine = p.id === mySeat;
    const hole = stored.slice();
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
      isHero: mine,
    };
  });
  return {
    players,
    dealer: doc.public.dealer,
    deck: (doc.deck ?? []).slice(),
    pot: doc.public.pot,
    street: doc.public.street,
    toAct: doc.public.toAct,
    currentBet: doc.public.currentBet,
    minRaise: doc.public.minRaise,
    drawsLeft: doc.public.drawsLeft,
    handNo: doc.public.handNo,
    winners: doc.public.winners.slice(),
    winnerTextEn: doc.public.winnerTextEn,
    winnerTextZh: doc.public.winnerTextZh,
    previousHero: [],
    sbSeat: doc.public.sbSeat,
    bbSeat: doc.public.bbSeat,
  };
}

export function claimSeat(seats: Record<string, SeatClaim>, clientId: string, seatCount = 6): { seats: Record<string, SeatClaim>; seat: number } {
  for (const [seat, claim] of Object.entries(seats)) {
    if (claim.clientId === clientId) return { seats, seat: Number(seat) };
  }
  for (let seat = 0; seat < seatCount; seat++) {
    if (!seats[String(seat)]) {
      return { seats: { ...seats, [String(seat)]: { clientId } }, seat };
    }
  }
  return { seats, seat: 0 };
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
    return { status: "connected", doc: result.data as RoomDoc };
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
    hole: p.hole.slice(),
  }));
  return { ...state, players, deck: state.deck.slice() };
}
