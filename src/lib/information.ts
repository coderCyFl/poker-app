import { freshDeck, cardId } from "./cards";
import {
  type GameState,
  type HeroAction,
  formatBB,
  formatChips,
  toCallAmount,
} from "./game";
import { compareKeys, bestHigh, upcards, highLabel, highKey } from "./variants";

// Enumerate legal one-card improvements. Unknown cards stay unknown, including
// the stub, burned cards, folded hole cards and concealed Stud cards.
export function highDescription(g: GameState, seat: number, zh: boolean) {
  const hole = g.players[seat].hole,
    board = g.board,
    v = g.variant;
  if (!hole.length) return "";
  const stud = v === "stud";
  const key = bestHigh(v, hole, board);
  const made = key.length ? key : highKey(hole);
  if (v === "omaha" && !board.length) made[0] = Math.min(1, made[0]);
  const labels = [highLabel(made, zh)];
  if (v === "holdem" && board.length === 5 && !compareKeys(highKey(board), key))
    labels.push(zh ? "公牌成牌" : "Board plays");
  else if (
    !stud &&
    made[0] === 1 &&
    board.filter((c) => c.rank === made[1]).length === 2
  )
    labels[0] = zh ? "公牌一對" : "Pair on board";
  else if (
    !stud &&
    made[0] === 1 &&
    hole.filter((c) => c.rank === made[1]).length === 2
  )
    labels[0] = zh ? "手牌一對" : "Pocket pair";
  if (
    g.street === "showdown" ||
    g.players[seat].folded ||
    made[0] >= 5 ||
    (stud
      ? hole.length < 4 || hole.length >= 7 || g.street === "seventh"
      : board.length < 3 || board.length >= 5)
  )
    return labels.join(" · ");
  const exposed = stud ? g.players.flatMap((p) => upcards(p.hole)) : [];
  const known = new Set([...hole, ...board, ...exposed].map(cardId));
  let straight = false,
    flush = false;
  for (const c of freshDeck()) {
    if (known.has(cardId(c))) continue;
    const next = stud
      ? bestHigh(v, [...hole, c], [])
      : bestHigh(v, hole, [...board, c]);
    if (next[0] <= made[0]) continue;
    if (next[0] === 4 || next[0] === 8) straight = true;
    if (next[0] === 5 || next[0] === 8) flush = true;
    if (straight && flush) break;
  }
  if (straight && made[0] < 4) labels.push(zh ? "順子聽牌" : "Straight draw");
  if (flush) labels.push(zh ? "同花聽牌" : "Flush draw");
  return labels.join(" · ");
}
export function units(g: GameState, preference: string) {
  return preference === "bb" && g.variant !== "stud" && !g.casino
    ? g.rules
      ? (n: number) => Number((n / g.rules!.blind).toFixed(2)) + " BB"
      : formatBB
    : formatChips;
}
export function commitment(g: GameState, seat: number, a: HeroAction) {
  const p = g.players[seat];
  const add =
    "amount" in a ? a.amount - p.bet : Math.min(toCallAmount(g, seat), p.stack);
  return {
    prior: p.committed - p.bet,
    street: p.bet,
    add,
    total: p.bet + add,
    left: p.stack - add,
  };
}
