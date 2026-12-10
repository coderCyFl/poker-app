import { Card, rankLabel } from "./cards";

export type HandCategory =
  | "low"
  | "pair"
  | "twoPair"
  | "trips"
  | "straight"
  | "flush"
  | "fullHouse"
  | "quads"
  | "straightFlush";

const CATEGORY_ORDER: HandCategory[] = [
  "low",
  "pair",
  "twoPair",
  "trips",
  "straight",
  "flush",
  "fullHouse",
  "quads",
  "straightFlush",
];

export type EvaluatedHand = {
  category: HandCategory;
  /** Lexicographic key, lower is better. First item is category index. */
  key: number[];
  labelEn: string;
  labelZh: string;
};

function counts(cards: Card[]): { rank: number; count: number }[] {
  const map = new Map<number, number>();
  for (const card of cards) map.set(card.rank, (map.get(card.rank) ?? 0) + 1);
  return [...map.entries()]
    .map(([rank, count]) => ({ rank, count }))
    .sort((a, b) => b.count - a.count || b.rank - a.rank);
}

function ranksDesc(cards: Card[]): number[] {
  return cards.map((c) => c.rank).sort((a, b) => b - a);
}

function isFlush(cards: Card[]): boolean {
  return cards.every((c) => c.suit === cards[0].suit);
}

/** Ace is always high in 2-7, so A-2-3-4-5 is not a straight. */
function straightHigh(cards: Card[]): number | null {
  const unique = [...new Set(cards.map((c) => c.rank))].sort((a, b) => a - b);
  if (unique.length !== 5) return null;
  if (unique[4] - unique[0] === 4) return unique[4];
  return null;
}

function compact(ranks: number[]): string {
  return ranks.map(rankLabel).join("");
}

function lowName(high: number, zh: boolean): string {
  const name = rankLabel(high);
  return zh ? `${name} 低` : `${name} Low`;
}

export function evaluate27(cards: Card[]): EvaluatedHand {
  if (cards.length !== 5) {
    throw new Error("2-7 evaluation needs exactly 5 cards");
  }
  const grouped = counts(cards);
  const desc = ranksDesc(cards);
  const flush = isFlush(cards);
  const sHigh = straightHigh(cards);

  let category: HandCategory;
  let tie: number[];

  if (grouped[0].count === 4) {
    category = "quads";
    const kicker = grouped.find((g) => g.count === 1)!.rank;
    tie = [grouped[0].rank, kicker];
  } else if (grouped[0].count === 3 && grouped[1]?.count === 2) {
    category = "fullHouse";
    tie = [grouped[0].rank, grouped[1].rank];
  } else if (grouped[0].count === 3) {
    category = "trips";
    const kickers = grouped.filter((g) => g.count === 1).map((g) => g.rank).sort((a, b) => b - a);
    tie = [grouped[0].rank, ...kickers];
  } else if (grouped[0].count === 2 && grouped[1]?.count === 2) {
    category = "twoPair";
    const pairs = grouped.filter((g) => g.count === 2).map((g) => g.rank).sort((a, b) => b - a);
    const kicker = grouped.find((g) => g.count === 1)!.rank;
    tie = [pairs[0], pairs[1], kicker];
  } else if (grouped[0].count === 2) {
    category = "pair";
    const kickers = grouped.filter((g) => g.count === 1).map((g) => g.rank).sort((a, b) => b - a);
    tie = [grouped[0].rank, ...kickers];
  } else if (sHigh !== null && flush) {
    category = "straightFlush";
    tie = [sHigh];
  } else if (flush) {
    category = "flush";
    tie = desc;
  } else if (sHigh !== null) {
    category = "straight";
    tie = [sHigh];
  } else {
    category = "low";
    tie = desc;
  }

  const catIndex = CATEGORY_ORDER.indexOf(category);
  const key = [catIndex, ...tie];

  let labelEn = "";
  let labelZh = "";
  const shown = compact(desc);

  if (category === "low") {
    labelEn = `${lowName(desc[0], false)} - ${shown}`;
    labelZh = `${lowName(desc[0], true)} - ${shown}`;
  } else if (category === "pair") {
    const p = rankLabel(grouped[0].rank);
    labelEn = `Pair - ${p}'s`;
    labelZh = `一對 ${p}`;
  } else if (category === "twoPair") {
    const pairs = grouped.filter((g) => g.count === 2).map((g) => g.rank).sort((a, b) => b - a);
    labelEn = `Two Pair - ${rankLabel(pairs[0])}'s & ${rankLabel(pairs[1])}'s`;
    labelZh = `兩對 ${rankLabel(pairs[0])}、${rankLabel(pairs[1])}`;
  } else if (category === "trips") {
    const p = rankLabel(grouped[0].rank);
    labelEn = `Trip ${p}'s`;
    labelZh = `三條 ${p}`;
  } else if (category === "straight") {
    labelEn = `Straight - ${rankLabel(sHigh!)} high`;
    labelZh = `順子 ${rankLabel(sHigh!)} 高`;
  } else if (category === "flush") {
    labelEn = `Flush - ${rankLabel(desc[0])} high`;
    labelZh = `同花 ${rankLabel(desc[0])} 高`;
  } else if (category === "fullHouse") {
    labelEn = `Full House`;
    labelZh = `葫蘆`;
  } else if (category === "quads") {
    labelEn = `Four of a Kind`;
    labelZh = `四條`;
  } else {
    labelEn = `Straight Flush`;
    labelZh = `同花順`;
  }

  return { category, key, labelEn, labelZh };
}

/** Negative if a is better (lower) than b, positive if worse, 0 if tie. */
export function compare27(a: Card[], b: Card[]): number {
  const ea = evaluate27(a).key;
  const eb = evaluate27(b).key;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) {
    const da = ea[i] ?? 0;
    const db = eb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

export function shortWinnerLabel(cards: Card[], zh: boolean): string {
  const ev = evaluate27(cards);
  if (ev.category === "low") {
    const high = ev.key[1];
    return zh ? `${rankLabel(high)} 低` : `${rankLabel(high)} LOW`;
  }
  return zh ? ev.labelZh : ev.labelEn.toUpperCase();
}
