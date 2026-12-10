import type { Card } from "./cards";
import type { GameState, HeroAction } from "./game";
import { firebaseDatabaseUrl, normalizeRoomCode } from "./room";

export type SyncStatus =
  | "missing-config"
  | "rules-deny"
  | "auth-unavailable"
  | "ready"
  | "error";

export type RoomPublic = {
  version: number;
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
  players: Array<{
    id: number;
    nameEn: string;
    nameZh: string;
    stack: number;
    bet: number;
    committed: number;
    folded: boolean;
    sittingOut: boolean;
    allIn: boolean;
    acted: boolean;
    drew: number | null;
    lastAction: GameState["players"][number]["lastAction"];
    holeCount: number;
  }>;
};

export type RoomSnapshot = {
  hostUid?: string;
  members?: Record<string, { seat: number; name: string }>;
  public?: RoomPublic;
  hands?: Record<string, Card[]>;
};

function apiKey(): string {
  return process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "";
}

function databaseUrl(): string {
  return firebaseDatabaseUrl();
}

export function firebaseConfigured(): boolean {
  return Boolean(apiKey() && databaseUrl());
}

export function toPublicState(state: GameState): RoomPublic {
  return {
    version: state.handNo,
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

async function anonymousToken(): Promise<{ uid: string; idToken: string } | { error: SyncStatus }> {
  if (!apiKey()) return { error: "missing-config" };
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ returnSecureToken: true }),
  });
  const body = (await res.json()) as { idToken?: string; localId?: string; error?: { message?: string } };
  if (!res.ok || !body.idToken || !body.localId) {
    const message = body.error?.message ?? "";
    if (message.includes("ADMIN_ONLY") || message.includes("OPERATION_NOT_ALLOWED")) {
      return { error: "auth-unavailable" };
    }
    return { error: "error" };
  }
  return { uid: body.localId, idToken: body.idToken };
}

async function rtdb(path: string, idToken: string, init?: RequestInit): Promise<Response> {
  const url = `${databaseUrl()}/${path}.json?auth=${encodeURIComponent(idToken)}`;
  return fetch(url, init);
}

export async function probeRoomSync(): Promise<SyncStatus> {
  if (!databaseUrl()) return "missing-config";
  const res = await fetch(`${databaseUrl()}/rooms.json`);
  if (res.status === 401 || res.status === 403) return "rules-deny";
  if (!res.ok) return "error";
  return "ready";
}

export async function createRemoteRoom(code: string, state: GameState): Promise<{ status: SyncStatus; uid?: string }> {
  const normalized = normalizeRoomCode(code);
  if (!firebaseConfigured()) return { status: "missing-config" };
  const auth = await anonymousToken();
  if ("error" in auth) return { status: auth.error };
  const host = await rtdb(`rooms/${normalized}/hostUid`, auth.idToken, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(auth.uid),
  });
  if (host.status === 401 || host.status === 403) return { status: "rules-deny" };
  if (!host.ok) return { status: "error" };
  const member = await rtdb(`rooms/${normalized}/members/${auth.uid}`, auth.idToken, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seat: 0, name: "You" }),
  });
  if (member.status === 401 || member.status === 403) return { status: "rules-deny", uid: auth.uid };
  const pub = await rtdb(`rooms/${normalized}/public`, auth.idToken, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(toPublicState(state)),
  });
  if (pub.status === 401 || pub.status === 403) return { status: "rules-deny", uid: auth.uid };
  if (!pub.ok) return { status: "error", uid: auth.uid };
  return { status: "ready", uid: auth.uid };
}

export type { HeroAction };
