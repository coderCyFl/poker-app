import { cardId, freshDeck, type Card } from "./cards";
import { evaluate27 } from "./evaluate";
import { bestHigh, highKey, upcards } from "./variants";
import {
  maxRaiseTo,
  minRaiseTo,
  potTotal,
  toCallAmount,
  BB,
  canRaise,
  type GameState,
  type HeroAction,
} from "./game";

function lowValue(hand: Card[]) {
  const ev = evaluate27(hand);
  if (ev.category !== "low") return ev.category === "pair" ? 0.08 : 0.01;
  const [, high, second] = ev.key;
  return Math.max(0.12, 1 - (high - 7) * 0.128 - (second - 4) * 0.014);
}

// Hot loop for the 10,810 possible two-card replacements. Match lowValue
// without allocating labels or sorting a new hand on every trial.
function trial(keep: Card[], a: Card, b?: Card) {
  let seen = 0,
    duplicates = 0,
    high = 0,
    second = 0,
    low = 15,
    flush = true;
  for (let i = 0; i < 5; i++) {
    const c = keep[i] ?? (i === keep.length ? a : b!),
      r = c.rank;
    if (seen & (1 << r)) duplicates++;
    seen |= 1 << r;
    if (r > high) {
      second = high;
      high = r;
    } else if (r > second) second = r;
    if (r < low) low = r;
    if (c.suit !== a.suit) flush = false;
  }
  if (duplicates) return duplicates === 1 ? 0.08 : 0.01;
  if (flush || high - low === 4) return 0.01;
  return Math.max(0.12, 1 - (high - 7) * 0.128 - (second - 4) * 0.014);
}

// Compare a pat hand to one- and two-card draws against a fresh, unseen
// pack. Never sample the table's actual stub or another player's discards.
export function chooseDiscards(cards: Card[]): number[] {
  if (cards.length !== 5) return [];
  const seen = new Set(cards.map(cardId));
  const unknown = freshDeck().filter((c) => !seen.has(cardId(c)));
  let best = lowValue(cards),
    choice: number[] = [];
  if (best >= 0.79) return [];
  for (let mask = 1; mask < 32; mask++) {
    const keep = cards.filter((_, i) => !(mask & (1 << i)));
    if (
      keep.length < 3 ||
      new Set(keep.map((c) => c.rank)).size !== keep.length
    )
      continue;
    let total = 0,
      n = 0;
    for (let i = 0; i < unknown.length; i++) {
      if (keep.length === 4) {
        total += trial(keep, unknown[i]);
        n++;
      } else
        for (let j = 0; j < i; j++) {
          total += trial(keep, unknown[i], unknown[j]);
          n++;
        }
    }
    if (total / n > best) {
      best = total / n;
      choice = [0, 1, 2, 3, 4].filter((i) => mask & (1 << i));
    }
  }
  if (choice.length || evaluate27(cards).category === "low") return choice;
  // Four of a kind has only two distinct ranks to retain.
  const ranks = new Set<number>();
  return cards.flatMap((c, i) => {
    if (ranks.has(c.rank)) return [i];
    ranks.add(c.rank);
    return [];
  });
}
const suitCount = (cards: Card[]) =>
  Math.max(
    0,
    ...cards.map((c) => cards.filter((d) => c.suit === d.suit).length),
  );
function connected(cards: Card[]) {
  const ranks = new Set(cards.map((c) => c.rank));
  if (ranks.has(14)) ranks.add(1);
  return Math.max(
    0,
    ...Array.from(
      { length: 10 },
      (_, i) => [1, 2, 3, 4, 5].filter((n) => ranks.has(n + i)).length,
    ),
  );
}
function starting(cards: Card[]) {
  const [hi, lo] = cards.map((c) => c.rank).sort((a, b) => b - a);
  const paired = highKey(cards)[0] > 0;
  const suited = suitCount(cards) >= 2;
  return paired
    ? 0.56 + 0.026 * hi
    : 0.07 +
        hi * 0.021 +
        lo * 0.012 +
        (suited ? 0.07 : 0) +
        (hi - lo <= 2 ? 0.06 : 0) +
        (hi === 14 ? 0.055 : 0);
}
function power(
  g: GameState,
  seat: number,
  pressure: number,
  opponents: number,
) {
  const hand = g.players[seat].hole;
  if (g.variant === "draw") {
    const made = lowValue(hand);
    if (g.street !== "predraw" || made > 0.6) return made;
    const good = new Set(hand.filter((c) => c.rank <= 8).map((c) => c.rank))
      .size;
    return Math.max(made, good === 4 ? 0.51 : good === 3 ? 0.33 : 0.1);
  }
  if (g.street === "preflop") return starting(hand);
  const stud = g.variant === "stud";
  const key =
    stud && hand.length < 5
      ? highKey(hand)
      : bestHigh(g.variant, hand, g.board);
  const [category, rank] = key;
  let value =
    [0.13, 0.34, 0.63, 0.78, 0.83, 0.88, 0.93, 0.98, 0.995][category] ?? 0.1;
  if (category === 1) value += rank * 0.014;
  if (stud) {
    const exposed = g.players
      .filter((p) => p.id !== seat && !p.folded && p.hole.length)
      .map((p) => upcards(p.hole));
    const threats = exposed.filter(
      (cards) =>
        highKey(cards)[0] > 0 || suitCount(cards) >= 3 || connected(cards) >= 3,
    ).length;
    const outs = exposed.flat().filter((c) => c.rank === rank).length;
    value -= 0.035 * threats + 0.03 * outs;
    if (hand.length === 7 && category === 1)
      value -= Math.min(0.23, pressure * 0.21 + 0.02 * opponents);
    if (hand.length < 7 && (suitCount(hand) === 4 || connected(hand) === 4))
      value += 0.14;
  } else {
    const wet = connected(g.board) >= 3 || suitCount(g.board) >= 3;
    const blocker = hand.some(
      (c) =>
        c.rank === 14 && g.board.filter((b) => b.suit === c.suit).length >= 2,
    );
    if (category < 4 && wet) value -= 0.06;
    if (g.variant === "omaha" && category === 2 && wet)
      value -= 0.12 + Math.min(0.12, pressure * 0.12);
    if (blocker) value += 0.045;
    const flushDraw =
      g.variant === "omaha"
        ? hand.some(
            (c) =>
              hand.filter((h) => h.suit === c.suit).length >= 2 &&
              g.board.filter((b) => b.suit === c.suit).length === 2,
          )
        : suitCount([...hand, ...g.board]) === 4;
    if (g.board.length < 5 && category < 4 && flushDraw) value += 0.16;
  }
  return value;
}

export function chooseBotAction(
  g: GameState,
  seat: number,
  random = Math.random,
): HeroAction {
  const p = g.players[seat];
  if (g.street === "draw")
    return { type: "draw", discard: chooseDiscards(p.hole) };
  const difficulty = g.solo?.difficulty ?? "normal";
  const rivals = g.players.filter(
    (x) => x.id !== seat && !x.folded && x.hole.length,
  );
  const effective = Math.min(
    p.stack,
    Math.max(0, ...rivals.map((x) => x.stack + x.bet - p.bet)),
  );
  const call = Math.min(p.stack, toCallAmount(g, seat)),
    pot = potTotal(g);
  const odds = call / Math.max(1, pot + call),
    pressure = call / Math.max(BB, pot - call);
  const raises =
    g.events?.filter((e) => e.street === g.street && e.type === "raise")
      .length ?? 0;
  const behind = rivals.filter(
    (x) => !x.acted && !x.allIn && x.id !== g.bbSeat && x.id !== g.sbSeat,
  ).length;
  const early =
    g.street === "preflop" ? behind / 5 : ((g.dealer - seat + 6) % 6) / 6;
  const noise =
    (random() - 0.5) *
    (difficulty === "easy" ? 0.42 : difficulty === "normal" ? 0.2 : 0.09);
  const powerNow = power(g, seat, pressure, rivals.length);
  const score = powerNow + noise - 0.022 * (rivals.length - 1) - 0.08 * early;
  const threshold =
    odds +
    0.045 +
    Math.min(0.17, raises * 0.055) +
    Math.min(0.09, (call / Math.max(1, effective)) * 0.12) +
    (difficulty === "easy" ? -0.1 : difficulty === "hard" ? 0.035 : 0);
  if (call && score < threshold) return { type: "fold" };
  const bluff =
    difficulty !== "easy" &&
    !call &&
    rivals.length <= 2 &&
    random() < (difficulty === "hard" ? 0.08 : 0.025);
  if (
    canRaise(g, seat) &&
    !p.acted &&
    raises < 2 &&
    (bluff || score > 0.56 + Math.min(0.25, odds * 0.48))
  ) {
    const fraction =
      bluff || score < 0.62
        ? 1 / 3
        : score < 0.71
          ? 0.5
          : score < 0.85
            ? 2 / 3
            : 1;
    const size = Math.min(effective, Math.round((pot + call) * fraction));
    const preferred =
      g.street === "preflop" && g.currentBet === BB
        ? 3 * BB
        : g.currentBet + size;
    const amount = Math.min(
      maxRaiseTo(g, seat),
      Math.max(minRaiseTo(g), preferred),
    );
    if (amount >= minRaiseTo(g) || amount === p.stack + p.bet)
      return { type: g.currentBet ? "raise" : "bet", amount };
  }
  return { type: call ? "call" : "check" };
}
