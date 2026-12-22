import type { GameState, HeroAction } from "./game";
import type { Mix } from "./mixed";
import type { Variant } from "./variants";
export type Identity = { id: string; name: string; avatar: number };
export type Activity = {
  seq: number;
  ref: string;
  at: number;
  kind:
    | "welcome"
    | "refill"
    | "sent"
    | "received"
    | "reserve"
    | "buy"
    | "rebuy"
    | "return";
  amount: number;
  balance: number;
  pokerNet?: number;
  peer?: Identity;
  session?: string;
};
export type Funded = {
  code: string;
  version: number;
  seat: number;
  me: string;
  host: boolean;
  game: GameState;
  peers: Identity[];
  time: number;
};
export type Account = Identity & {
  available: number;
  revision: number;
  serverNow: number;
  welcomed?: boolean;
  nextRefill: number;
  atTable: number;
  pending: number;
  recent: Activity[];
  recipients: Identity[];
  unreadGift?: number;
  table?: Funded;
  lastReceipt?: { ledger: NonNullable<GameState["ledger"]>; me: string };
};
export type Command =
  | { kind: "refill" }
  | { kind: "send"; recipient: string; amount: number; revision: number }
  | { kind: "create"; mode: Variant | "mixed"; mix: Mix; revision: number }
  | { kind: "join"; code: string; revision: number; session?: string }
  | { kind: "rebuy"; revision: number; session: string }
  | {
      kind: "leaveNow" | "exit" | "end" | "away" | "pause";
      session: string;
      version: number;
    }
  | { kind: "move"; session: string; version: number; action: HeroAction };
export type Confirmation = {
  ref: string;
  kind: Command["kind"];
  at: number;
  balance: number;
  code?: string;
  recipient?: Identity;
  amount?: number;
};

export type TablePreview = { session: string; mode: Variant | "mixed" };
export const crystalCode = /^[A-HJ-NP-Z2-9]{8}$/;
export type CrystalLink = { kind: "player" | "crystalRoom"; id: string };
export function crystalLink(target: CrystalLink, origin: string, base: string) {
  if (!crystalCode.test(target.id)) throw Error("invalid");
  return (
    origin + base.replace(/\/$/, "") + "/?" + target.kind + "=" + target.id
  );
}
export function readCrystalLink(
  input: string,
  origin: string,
  base: string,
): CrystalLink | undefined {
  try {
    const url = new URL(input.trim());
    for (const kind of ["player", "crystalRoom"] as const) {
      const id = url.searchParams.get(kind);
      if (
        id &&
        crystalCode.test(id) &&
        url.href === crystalLink({ kind, id }, origin, base)
      )
        return { kind, id };
    }
  } catch {
    /* Not a link */
  }
}
export function playerInput(text: string, origin: string, base: string) {
  const link = readCrystalLink(text, origin, base);
  if (link?.kind === "player") return link.id;
  const raw = text.trim().replace(/^#/, "").trim().toUpperCase();
  return crystalCode.test(raw) ? raw : undefined;
}
