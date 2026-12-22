import type { Card } from "./cards";
import type { ActionSource, GameState, Street } from "./game";
import type { Variant } from "./variants";

type Kind =
  | "ante"
  | "bring"
  | "sb"
  | "bb"
  | "check"
  | "call"
  | "bet"
  | "raise"
  | "fold"
  | "draw"
  | "standpat"
  | "board"
  | "expose"
  | "return"
  | "award"
  | "street";
type Data = {
  added?: number;
  total?: number;
  count?: number;
  cards?: Card[];
  allIn?: boolean;
  pool?: number;
  split?: boolean;
  pot?: number;
};
export type HandEvent = Data & {
  id: string;
  session: string;
  hand: number;
  seq: number;
  variant: Variant;
  street: Street;
  seat?: number;
  participant?: string;
  name?: string;
  type: Kind;
  source: ActionSource;
  pot: number;
  added: number;
};

// Only board and face-up Stud cards can enter the shared event stream.
export function emit(
  g: GameState,
  type: Kind,
  seat?: number,
  data: Omit<Data, "cards"> = {},
  source: ActionSource = "dealer",
) {
  const events = (g.events ??= []);
  const seq = events.length + 1,
    session = g.ledger?.id ?? g.sessionId!;
  const row = g.ledger?.people.find((r) => r.seat === seat && !r.left);
  const p = seat === undefined ? undefined : g.players[seat];
  const cards =
    type === "board"
      ? g.board.slice()
      : type === "expose"
        ? p!.hole.slice(2, 6)
        : undefined;
  events.push({
    id: session + "/" + g.handNo + "/" + seq,
    session,
    seq,
    hand: g.handNo,
    variant: g.variant,
    street: g.street,
    type,
    source,
    seat,
    participant: row?.id,
    name: row?.name ?? p?.nameEn,
    added: 0,
    pot: g.pot + g.players.reduce((sum, p) => sum + p.bet, 0),
    ...data,
    cards,
  });
}
