import { blind } from "./practiceRules";
import {
  studUnit,
  maxRaiseTo,
  minRaiseTo,
  potTotal,
  toCallAmount,
  type GameState,
  type HeroAction,
} from "./game";
export function sizing(g: GameState, seat: number) {
  const BB = blind(g);
  const p = g.players[seat],
    max = maxRaiseTo(g, seat),
    min = Math.min(max, minRaiseTo(g));
  const targets = new Map<number, string[]>();
  const add = (target: number, label: string) => {
    if (target >= min && target <= max)
      targets.set(target, [...(targets.get(target) ?? []), label]);
  };
  add(min, "min");
  if ((g.street === "preflop" || g.street === "predraw") && g.currentBet === BB)
    for (const n of [2, 2.5, 3]) add(n * BB, n + "×");
  const after = potTotal(g) + toCallAmount(g, seat);
  for (const [ratio, label] of [
    [1 / 3, "⅓"],
    [1 / 2, "½"],
    [2 / 3, "⅔"],
    [3 / 4, "¾"],
    [1, "pot"],
  ] as const)
    add(g.currentBet + Math.round(after * ratio), label);
  if (!studUnit(g) || max === p.stack + p.bet)
    add(max, max === p.stack + p.bet ? "all" : "max");
  return { min, max, targets };
}
export function validBet(text: string, min: number, max: number) {
  return (
    /^\d+$/.test(text) &&
    Number.isSafeInteger(+text) &&
    +text >= min &&
    +text <= max
  );
}
export type PreAction = "check" | "checkFold" | "call";
export function preAction(
  g: GameState,
  seat: number,
  choice: PreAction,
  limit: number,
): HeroAction | undefined {
  if (
    g.toAct !== seat ||
    g.street === "draw" ||
    g.street === "showdown" ||
    g.players[seat].stack !== limit
  )
    return;
  const price = Math.min(limit, toCallAmount(g, seat));
  if (!price) return { type: "check" };
  if (choice === "call") return { type: "call" };
  if (choice === "checkFold") return { type: "fold" };
}
