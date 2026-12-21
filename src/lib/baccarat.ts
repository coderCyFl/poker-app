import type { Card } from "./cards";
import type { Casino } from "./casino";

export type Side = "player" | "banker" | "tie";
export const points = (cards: Card[]) =>
  cards.reduce(
    (sum, c) => sum + (c.rank === 14 ? 1 : Math.min(10, c.rank)),
    0,
  ) % 10;
export function bankerDraw(sum: number, third?: number) {
  if (third === undefined) return sum <= 5;
  return (
    sum <= 2 ||
    (sum === 3 && third !== 8) ||
    (sum === 4 && third >= 2 && third <= 7) ||
    (sum === 5 && third >= 4 && third <= 7) ||
    (sum === 6 && (third === 6 || third === 7))
  );
}
export function baccaratReturn(side: Side, stake: number, result: Side) {
  if (side === result)
    return side === "tie"
      ? stake * 9
      : side === "banker"
        ? (stake * 195) / 100
        : stake * 2;
  return result === "tie" ? stake : 0;
}
export function settleBaccarat(c: Casino, shoe: Card[], round: number) {
  const p = c.player,
    b = c.dealer;
  for (let i = 0; i < 2; i++) {
    p.push(shoe.pop()!);
    b.push(shoe.pop()!);
  }
  c.natural = Math.max(points(p), points(b)) >= 8;
  if (!c.natural) {
    if (points(p) <= 5) p.push(shoe.pop()!);
    if (bankerDraw(points(b), p[2] ? points([p[2]]) : undefined))
      b.push(shoe.pop()!);
  }
  const result: Side =
    points(p) > points(b) ? "player" : points(p) < points(b) ? "banker" : "tie";
  c.road.push(result);
  c.records = [
    ...(c.records ?? []),
    { round, side: result, player: points(p), banker: points(b) },
  ].slice(-100);
  for (const t of c.bets) t.returned = baccaratReturn(t.side, t.stake, result);
}

export type Cell = { x: number; y: number; side: Side; ties: number };
export function bigRoad(history: Side[]) {
  const cells: Cell[] = [];
  const used = new Set<string>();
  let column = -1,
    tail = false,
    leading = 0;
  for (const side of history) {
    const prev = cells.at(-1);
    if (side === "tie") {
      if (prev) prev.ties++;
      else leading++;
      continue;
    }
    let x, y;
    if (prev && prev.side === side) {
      tail = tail || prev.y === 5 || used.has(prev.x + "," + (prev.y + 1));
      x = prev.x + Number(tail);
      y = prev.y + Number(!tail);
    } else {
      while (used.has(++column + ",0")) {}
      x = column;
      y = 0;
      tail = false;
    }
    used.add(x + "," + y);
    cells.push({ x, y, side, ties: leading });
    leading = 0;
  }
  return leading
    ? [{ x: 0, y: 0, side: "tie" as const, ties: leading }]
    : cells;
}
