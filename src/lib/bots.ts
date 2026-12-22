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
// Scores are heuristics, not equities. Penalize a stranded fourth card even
// when the best two would make an attractive Hold'em starting hand.
export function openingStrength(cards: Card[]) {
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const [hi, lo] = ranks;
  if (cards.length === 2) {
    if (hi === lo) return 0.52 + 0.032 * hi;
    const wheel = hi === 14 && lo <= 5;
    return (
      0.02 +
      0.025 * hi +
      0.021 * lo +
      (suitCount(cards) === 2 ? 0.092 : 0) +
      (hi - lo <= 2 ? 0.058 : 0) +
      (hi === 14 ? 0.065 : 0) +
      (wheel ? 0.025 : 0)
    );
  }
  const suited = [...new Set(cards.map((c) => c.suit))]
    .map((s) => cards.filter((c) => c.suit === s))
    .filter((row) => row.length >= 2);
  const pair = ranks.find((r, i) => r === ranks[i + 1]);
  const dangling = ranks.filter(
    (r) =>
      !ranks.some(
        (x) =>
          x !== r &&
          (Math.abs(x - r) <= 2 ||
            (Math.max(x, r) === 14 && Math.min(x, r) <= 4)),
      ) && r !== pair,
  ).length;
  const unique = new Set(ranks).size;
  const nut = suited.some((row) => row.some((c) => c.rank === 14));
  return (
    0.07 +
    ranks.reduce((n, r) => n + r, 0) * 0.008 +
    0.076 * connected(cards) +
    0.078 * suited.length +
    (nut ? 0.058 : 0) -
    0.065 * dangling -
    (suitCount(cards) > 2 ? 0.045 : 0) +
    (pair === 14 ? 0.29 : pair && pair >= 10 ? 0.116 : pair ? -0.048 : 0) -
    Math.max(0, 3 - unique) * 0.08 -
    (ranks.some((r, i) => r === ranks[i + 2]) ? 0.19 : 0)
  );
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
  if (g.street === "preflop") return openingStrength(hand);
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
    const dead = g.players
      .filter((x) => x.id !== seat)
      .flatMap((x) => upcards(x.hole));
    const outs = dead.filter((c) => hand.some((h) => h.rank === c.rank)).length;
    if (g.street === "third") {
      const door = hand[2].rank;
      const liveSuit =
        suitCount(hand) === 3 &&
        dead.filter((c) => c.suit === hand[0].suit).length < 3;
      if (liveSuit || connected(hand) === 3) value += 0.23;
      if (door >= Math.max(...exposed.flat().map((c) => c.rank))) value += 0.13;
      if (category === 1) value += 0.1;
    }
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
    if (blocker) value += 0.025;
    if (category === 1) {
      const privatePair = hand.some((c) => c.rank === rank);
      const kicker = Math.max(
        0,
        ...hand.filter((c) => c.rank !== rank).map((c) => c.rank),
      );
      if (!privatePair) value -= 0.19;
      else if (rank < Math.max(...g.board.map((c) => c.rank))) value -= 0.085;
      else if (kicker <= 8 && hand.filter((c) => c.rank === rank).length === 1)
        value -= 0.075;
      value -=
        Math.min(0.19, pressure * 0.12) + (g.variant === "omaha" ? 0.13 : 0);
    }
    if (g.board.length < 5 && category < 4) {
      const straight =
        g.variant === "omaha"
          ? hand.some((a, i) =>
              hand
                .slice(i + 1)
                .some(
                  (b) =>
                    connected([...g.board, a, b]) >= 4 &&
                    connected([a, b]) === 2,
                ),
            )
          : connected(hand.concat(g.board)) >= 4 && connected(g.board) < 4;
      if (straight) value += 0.095;
    }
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
  if (g.street === "draw") {
    const discard = chooseDiscards(p.hole);
    const opponents = g.players.filter(
      (x) => x.id !== seat && x.hole.length && !x.folded,
    );
    if (
      discard.length === 1 &&
      g.solo?.difficulty === "hard" &&
      opponents.length === 1 &&
      opponents[0].drew !== null &&
      opponents[0].drew >= 2 &&
      lowValue(p.hole) < 0.28 &&
      random() < 0.055
    )
      return { type: "draw", discard: [] };
    return { type: "draw", discard };
  }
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
  const events = g.events ?? [];
  const street = events.filter((e) => e.street === g.street);
  const attacks = street.filter((e) => e.type === "raise" || e.type === "bet");
  const raises = attacks.length;
  const hard = difficulty === "hard",
    easy = difficulty === "easy";
  const noise = (random() - 0.5) * (easy ? 0.245 : hard ? 0.062 : 0.12);
  const can = canRaise(g, seat);
  const passive: HeroAction = { type: call ? "call" : "check" };
  const fold: HeroAction = call ? { type: "fold" } : passive;
  function wager(target: number): HeroAction {
    const cap = maxRaiseTo(g, seat);
    const amount = Math.min(cap, Math.max(minRaiseTo(g), Math.round(target)));
    if (!can || (amount < minRaiseTo(g) && amount !== p.stack + p.bet))
      return passive;
    return { type: g.currentBet ? "raise" : "bet", amount };
  }
  const potAfter = pot + call;
  const oop = rivals.some(
    (x) => !x.allIn && (x.id - g.dealer + 5) % 6 > (seat - g.dealer + 5) % 6,
  );
  const depth = (effective + p.bet) / BB;
  const spr = Math.max(0, effective - call) / Math.max(1, potAfter);
  const omaha = g.variant === "omaha";
  if (g.street === "preflop") {
    const strength = openingStrength(p.hole) + noise;
    const behind = rivals.filter(
      (x) => !x.acted && x.id !== g.sbSeat && x.id !== g.bbSeat && !x.allIn,
    ).length;
    const blind = seat === g.bbSeat || seat === g.sbSeat;
    const heads = rivals.length === 1;
    const limpers = street.filter((e) => e.type === "call").length;
    const unopened = raises === 0 && g.currentBet <= BB;
    const tight = easy ? -0.055 : hard ? 0.008 : 0;
    const size = g.currentBet / BB;
    const last = attacks.at(-1);
    const callers = street.filter(
      (e) => e.type === "call" && e.seq > (last?.seq ?? 0),
    ).length;
    const blocker = p.hole.some((c) => c.rank === 14) && suitCount(p.hole) >= 2;
    const short = !omaha && depth <= 15;
    if (unopened) {
      const threshold =
        (omaha ? 0.482 : 0.485) +
        behind * 0.042 +
        (limpers ? 0.035 : 0) +
        tight -
        (heads ? 0.115 : blind ? 0.045 : 0) -
        (short ? 0.035 : 0);
      if (!call && (strength < threshold + 0.075 || !can)) return passive;
      if (strength < threshold && !(short && depth <= 2 && strength > 0.24))
        return fold;
      if (
        short &&
        can &&
        (depth <= 5 ||
          (depth <= 10 && (strength > 0.56 || random() < 0.66)) ||
          (depth > 10 && strength < 0.71 && random() < 0.29))
      )
        return wager(effective + p.bet);
      const limp = easy
        ? 0.36
        : seat === g.sbSeat
          ? 0.21
          : hard
            ? 0.009
            : 0.025;
      if (call && random() < limp && !(strength > 0.68 && strength < 0.82))
        return passive;
      return wager(
        (easy ? 3 : hard && !oop ? 2.25 : 2.5) * BB +
          limpers * BB +
          (oop && limpers ? BB * 0.5 : 0),
      );
    }
    // Count actual observed late opens when folded to that seat. Small
    // samples and early opens have negligible influence on blind defence.
    let adapt = 0;
    if (blind && hard && last && raises === 1) {
      let seen = 0,
        steals = 0;
      for (const h of g.ledger?.recent ?? []) {
        if (h.game !== g.variant || !h.events) continue;
        const line = h.events.filter((e) => e.street === "preflop");
        const index = line.findIndex(
          (e) => e.seat === last.seat && e.type !== "sb" && e.type !== "bb",
        );
        if (
          index < 2 ||
          !line
            .slice(0, index)
            .some((e) => e.seat === seat && e.type === "bb") ||
          line
            .slice(0, index)
            .some((e) => e.type === "raise" || e.type === "call")
        )
          continue;
        seen++;
        if (line[index].type === "raise") steals++;
      }
      if (seen >= 4)
        adapt = Math.min(0.045, Math.max(0, (steals - seen * 0.4) * 0.009));
    }
    const inflate = Math.min(0.17, Math.log2(Math.max(1, size / 3)) * 0.078);
    const priced = (odds - 0.33) * 0.42;
    const opener = attacks[0]?.seat === seat;
    const limped = street.some(
      (e) =>
        e.seat === seat && e.type === "call" && e.seq < (attacks[0]?.seq ?? 0),
    );
    // A caller who limped has different realization prospects from the
    // original raiser when the action comes back around.
    const defend =
      (omaha ? 0.55 : 0.562) +
      priced +
      (opener ? inflate * 0.67 : inflate) +
      (limped && size >= 4 ? 0.055 : 0) +
      tight +
      (raises - 1) * 0.048 +
      (behind > 1 ? 0.026 : 0) -
      (heads ? 0.075 : seat === g.bbSeat ? 0.058 : 0) -
      adapt +
      (callers && !omaha ? 0.025 : 0) -
      (depth < 4 ? 0.095 : 0);
    const premium =
      (omaha ? 0.755 : 0.735) +
      (omaha && suitCount(p.hole) === 1 ? 0.045 : 0) +
      (raises - 1) * 0.092 +
      inflate * 0.35 -
      (hard ? 0.018 : 0) -
      adapt;
    const bluff =
      blocker &&
      strength > defend - 0.052 &&
      raises <= 2 &&
      size <= 10 &&
      depth >= 22 &&
      random() < (easy ? 0.025 : hard ? 0.245 : 0.12) / (callers + 1);
    if (
      can &&
      ((strength >= premium &&
        (!omaha ||
          strength > 0.86 ||
          random() < (hard ? 0.81 : easy ? 0.5 : 0.67))) ||
        bluff ||
        (short && strength >= defend + 0.035))
    ) {
      const target = g.currentBet * (oop ? 3.7 : 3) + callers * g.currentBet;
      const commit =
        !omaha &&
        (short || spr <= 1.65 || target >= (effective + p.bet) * 0.47);
      return wager(
        commit
          ? effective + p.bet
          : omaha
            ? g.currentBet + potAfter * (hard ? 0.92 : 1)
            : target,
      );
    }
    return strength >= defend || (odds < 0.17 && strength > 0.33)
      ? passive
      : fold;
  }

  const powerNow = power(g, seat, pressure, rivals.length);
  const draw = g.variant === "draw",
    stud = g.variant === "stud";
  const checked = street.some((e) => e.seat === seat && e.type === "check");
  const previous = events.findLast(
    (e) => e.street !== g.street && (e.type === "raise" || e.type === "bet"),
  );
  const initiative = previous?.seat === seat;
  const wet = connected(g.board) >= 3 || suitCount(g.board) >= 3;
  const blocker = p.hole.some(
    (c) =>
      c.rank === 14 && g.board.filter((b) => b.suit === c.suit).length >= 2,
  );
  const pat = draw && rivals.some((x) => x.drew === 0);
  const stood = draw && p.drew === 0;
  const score =
    powerNow +
    noise -
    0.026 * (rivals.length - 1) -
    (pat ? 0.09 : 0) +
    (stood ? 0.05 : 0);
  const threshold =
    odds +
    0.054 +
    Math.min(0.13, raises * 0.035) +
    (easy ? -0.07 : hard ? 0.014 : 0) +
    (oop ? 0.018 : 0) -
    (spr < 0.5 ? 0.065 : 0);
  const aggression = easy ? 0.54 : hard ? 0.88 : 0.73;
  const steal =
    stud &&
    g.street === "third" &&
    p.hole[2].rank >= 12 &&
    rivals.length <= 2 &&
    !raises;
  const semi =
    !stud && !draw && g.board.length < 5 && powerNow >= 0.27 && powerNow < 0.48;
  const bluff =
    rivals.length <= 2 &&
    !pat &&
    raises < 2 &&
    random() <
      aggression *
        (call
          ? stood
            ? 0.12
            : checked && (semi || blocker)
              ? 0.105
              : 0.009
          : !oop || initiative
            ? 0.16
            : semi
              ? 0.09
              : 0.034);
  if (
    can &&
    raises < 3 &&
    (bluff ||
      (steal && random() < aggression * 0.6) ||
      (score > (call ? 0.66 + odds * 0.18 : 0.465) &&
        random() <
          aggression *
            (call ? 1 : !initiative && oop && !stud && !draw ? 0.42 : 1)))
  ) {
    const roll = random();
    const fraction =
      roll < (wet ? 0.16 : 0.36)
        ? 1 / 3
        : roll < 0.55
          ? 0.5
          : roll < 0.82
            ? 0.72
            : 1;
    const amount = g.currentBet + fraction * potAfter;
    if (stud && g.street === "third" && !raises) return wager(minRaiseTo(g));
    return wager(
      !omaha && spr < 1.15
        ? effective + p.bet
        : Math.min(effective + p.bet, amount),
    );
  }
  return score >= threshold ? passive : fold;
}
