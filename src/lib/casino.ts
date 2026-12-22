import { mulberry32, freshDeck, shuffle, type Card } from "./cards";
import {
  activeTicket,
  choices,
  decide,
  openBlackjack,
  settleBlackjack,
  type Decision,
  type Hand,
} from "./blackjack";
import { settleBaccarat, type Side } from "./baccarat";
import type { GameState } from "./game";

export type Ticket = {
  seat: number;
  stake: number;
  side: Side;
  hands: Hand[];
  insured?: number;
  spent: number;
  returned: number;
};
export type Casino = {
  surrender?: boolean;
  kind: "blackjack" | "baccarat";
  phase: "betting" | "insurance" | "playing" | "settled";
  bets: Ticket[];
  dealer: Card[];
  player: Card[];
  road: Side[];
  natural?: boolean;
  records?: { round: number; side: Side; player: number; banker: number }[];
  serial: number;
};
export type Move =
  { type: "bet"; amount: number; side: Side } | { type: "refill" | Decision };
export const betUnit = (c: Casino) => (c.kind === "blackjack" ? 10 : 20);
export function setupCasino(
  s: GameState,
  kind: Casino["kind"],
  now: number,
  rng = Math.random,
) {
  s.casino = {
    kind,
    phase: "betting",
    bets: [],
    dealer: [],
    player: [],
    road: [],
    serial: 0,
  };
  newRound(s, now, rng);
  return s;
}
function newRound(s: GameState, now: number, rng: () => number) {
  const c = s.casino!,
    bj = c.kind === "blackjack";
  if (s.deck.length < (bj ? 156 : 14)) {
    if (s.practice && !s.ledger?.online) {
      s.practice.seed = crypto.getRandomValues(new Uint32Array(1))[0];
      rng = mulberry32(s.practice.seed);
    }
    s.deck = shuffle(
      Array.from({ length: bj ? 6 : 8 }, () => freshDeck()).flat(),
      rng,
    );
    c.road = [];
  }
  c.bets = [];
  c.dealer = [];
  c.player = [];
  c.natural = false;
  c.phase = "betting";
  s.handNo++;
  s.deadline = now + 15000;
}
export function normalizeCasino(c?: Casino) {
  if (!c) return;
  return {
    ...c,
    dealer: c.dealer ?? [],
    player: c.player ?? [],
    road: c.road ?? [],
    bets: (c.bets ?? []).map((t) => ({ ...t, hands: t.hands ?? [] })),
  };
}
function advanceTurn(s: GameState, now: number) {
  const c = s.casino!;
  if (c.kind === "blackjack") {
    const active = activeTicket(c, s.deck);
    if (active) {
      s.toAct = active.seat;
      s.deadline = now + (c.phase === "insurance" ? 15000 : 30000);
      return;
    }
    settleBlackjack(c, s.deck);
  } else settleBaccarat(c, s.deck, s.handNo);
  for (const t of c.bets) s.players[t.seat].stack += t.returned;
  c.phase = "settled";
  s.toAct = null;
  s.deadline = now + (s.dealSeconds ?? 5) * 1000;
}
export function casinoTick(prev: GameState, now: number, rng = Math.random) {
  if (!prev.casino || !prev.deadline || now < prev.deadline) return prev;
  const s = structuredClone(prev),
    c = s.casino!;
  c.serial++;
  if (c.phase === "settled") newRound(s, now, rng);
  else if (c.phase === "betting") {
    if (!c.bets.length) {
      s.deadline = now + 15000;
      return s;
    }
    if (c.kind === "blackjack") openBlackjack(c, s.deck);
    advanceTurn(s, now);
  } else {
    decide(
      c.bets.find((t) => t.seat === s.toAct)!,
      c.phase === "insurance" ? "decline" : "stand",
      s.deck,
    );
    advanceTurn(s, now);
  }
  return s;
}
export function casinoAction(
  prev: GameState,
  seat: number,
  move: Move,
  serial: number,
  now: number,
  solo = false,
) {
  if (
    !prev.casino ||
    serial !== prev.casino.serial ||
    !prev.deadline ||
    now >= prev.deadline
  )
    return prev;
  const s = structuredClone(prev),
    c = s.casino!,
    p = s.players[seat];
  if (!p || p.sittingOut) return prev;
  const t = c.bets.find((t) => t.seat === seat);
  if (move.type === "refill") {
    if (c.phase !== "betting" || t || p.stack >= betUnit(c)) return prev;
    p.stack += 5000;
  } else if (move.type === "bet") {
    const { amount, side } = move;
    if (
      c.phase !== "betting" ||
      t ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      amount > p.stack ||
      amount % betUnit(c) ||
      !["player", "tie", "banker"].includes(side)
    )
      return prev;
    p.stack -= amount;
    c.bets.push({
      seat,
      stake: amount,
      side,
      hands: [],
      spent: amount,
      returned: 0,
    });
    c.bets.sort((a, b) => a.seat - b.seat);
    if (solo && c.kind === "blackjack") {
      openBlackjack(c, s.deck);
      advanceTurn(s, now);
    }
  } else {
    if (!t || s.toAct !== seat || !choices(c, t, p.stack).includes(move.type))
      return prev;
    const extra = decide(t, move.type, s.deck);
    t.spent += extra;
    p.stack -= extra;
    advanceTurn(s, now);
  }
  c.serial++;
  return s;
}
