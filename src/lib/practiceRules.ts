import type { GameState } from "./game";

export const defaults = {
  blind: 100,
  stack: 5000,
  seats: 6,
  turn: 0,
  bank: 0,
  disconnect: 25,
  rebuy: true,
};
export type PracticeRules = typeof defaults;
export function rules(input: Partial<PracticeRules> = {}): PracticeRules {
  const valid = (
    value: number | undefined,
    choices: number[],
    fallback: number,
  ) => (value && choices.includes(value) ? value : fallback);
  const turn = valid(input.turn, [15, 30, 60], 0);
  return {
    blind: valid(input.blind, [50, 100, 200], 100),
    stack: valid(input.stack, [2500, 5000, 10000, 20000], 5000),
    seats: valid(input.seats, [2, 3, 4, 5, 6], 6),
    turn,
    bank: turn ? valid(input.bank, [10, 20], 0) : 0,
    disconnect: valid(input.disconnect, [25, 45, 60], 25),
    rebuy: input.rebuy !== false,
  };
}
export function configureRoom(g: GameState, input: PracticeRules) {
  if (g.handNo || g.solo || g.casino || g.ledger) return;
  g.rules = rules(input);
  g.players.forEach((p) => {
    p.stack = g.rules!.stack;
  });
}
export function blind(g: GameState) {
  return g.variant === "stud" ? 100 : (g.rules?.blind ?? 100);
}
// One automatic reserve per player per hand. Only the practice host writes
// deadlines. A poll, settings panel, or reconnect leaves the clock untouched.
export function scheduleTurn(g: GameState, now: number) {
  const r = g.rules;
  if (!r?.turn || g.casino || g.toAct === null || g.street === "showdown")
    return;
  const actor = g.toAct;
  const left = g.reserve?.[actor] ?? r.bank * 1000;
  g.deadline = now + 1000 * r.turn + left;
}
export function chargeReserve(g: GameState, now: number) {
  if (!g.rules?.turn || !g.deadline || g.toAct === null) return;
  const actor = g.toAct;
  const left = g.reserve?.[actor] ?? g.rules.bank * 1000;
  g.reserve = {
    ...g.reserve,
    [actor]: Math.max(0, Math.min(left, g.deadline - now)),
  };
}
