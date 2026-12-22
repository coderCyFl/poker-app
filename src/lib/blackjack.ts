import type { Card } from "./cards";
import type { Casino, Ticket } from "./casino";

export type Hand = {
  cards: Card[];
  bet: number;
  done: boolean;
  split?: boolean;
  result?: "surrender" | "push" | "win" | "lose" | "natural" | "bust";
};
export type Decision =
  "surrender" | "stand" | "hit" | "double" | "split" | "insurance" | "decline";
const value = (c: Card) => (c.rank === 14 ? 11 : Math.min(10, c.rank));
export function total(cards: Card[]) {
  let sum = cards.reduce((n, c) => n + value(c), 0);
  for (const card of cards) if (sum > 21 && card.rank === 14) sum -= 10;
  return sum;
}
export function natural(h: Hand) {
  return !h.split && h.cards.length === 2 && total(h.cards) === 21;
}
export function choices(c: Casino, t: Ticket, stack: number): Decision[] {
  if (c.phase === "insurance")
    return stack >= t.stake / 2 ? ["insurance", "decline"] : ["decline"];
  const h = t.hands.find((x) => !x.done);
  if (c.phase !== "playing" || !h) return [];
  const options: Decision[] = ["hit", "stand"];
  if (c.surrender && h.cards.length === 2 && !h.split && t.hands.length === 1)
    options.push("surrender");
  if (h.cards.length === 2 && stack >= h.bet) {
    options.push("double");
    if (t.hands.length < 4 && value(h.cards[0]) === value(h.cards[1]))
      options.push("split");
  }
  return options;
}
function hand(cards: Card[], bet: number, split = false): Hand {
  return {
    cards,
    bet,
    split,
    done: total(cards) === 21 || (split && cards[0].rank === 14),
  };
}
// The hidden second card stays at the front of the sealed shoe. All other
// draws come off the back. This reserves the hole card across player actions.
export function openBlackjack(c: Casino, shoe: Card[]) {
  for (const t of c.bets) t.hands = [hand([shoe.pop()!], t.stake)];
  c.dealer = [shoe.pop()!];
  for (const t of c.bets)
    t.hands = [hand([...t.hands[0].cards, shoe.pop()!], t.stake)];
  shoe.unshift(shoe.pop()!);
  c.phase = c.dealer[0].rank === 14 ? "insurance" : "playing";
}
export function activeTicket(c: Casino, shoe: Card[]) {
  if (c.phase === "insurance") {
    const pending = c.bets.find((t) => t.insured === undefined);
    if (pending) return pending;
    c.phase = "playing";
  }
  if (total([c.dealer[0], shoe[0]]) === 21) return;
  return c.bets.find((t) => t.hands.some((h) => !h.done));
}
export function decide(t: Ticket, move: Decision, shoe: Card[]) {
  if (move === "insurance" || move === "decline") {
    t.insured = move === "insurance" ? t.stake / 2 : 0;
    return t.insured;
  }
  const h = t.hands.find((x) => !x.done)!;
  const extra = move === "split" || move === "double" ? h.bet : 0;
  if (move === "surrender") {
    h.done = true;
    h.result = "surrender";
    return 0;
  }
  if (move === "split") {
    const pair = h.cards.map((card) => hand([card, shoe.pop()!], h.bet, true));
    t.hands.splice(t.hands.indexOf(h), 1, ...pair);
  } else {
    if (move === "double") h.bet *= 2;
    if (move !== "stand") h.cards.push(shoe.pop()!);
    h.done = move !== "hit" || total(h.cards) >= 21;
  }
  return extra;
}
export function settleBlackjack(c: Casino, shoe: Card[]) {
  c.dealer.push(shoe.shift()!);
  const bj = total(c.dealer) === 21;
  if (
    c.bets.some((t) =>
      t.hands.some(
        (h) => h.result !== "surrender" && !natural(h) && total(h.cards) <= 21,
      ),
    )
  ) {
    while (total(c.dealer) < 17) c.dealer.push(shoe.pop()!);
  }
  const dealer = total(c.dealer);
  for (const t of c.bets) {
    t.returned = bj ? (t.insured ?? 0) * 3 : 0;
    for (const h of t.hands) {
      if (h.result === "surrender" && !bj) {
        t.returned += h.bet / 2;
        continue;
      }
      const points = total(h.cards);
      h.done = true;
      h.result =
        points > 21
          ? "bust"
          : natural(h)
            ? bj
              ? "push"
              : "natural"
            : bj
              ? "lose"
              : dealer > 21 || points > dealer
                ? "win"
                : points === dealer
                  ? "push"
                  : "lose";
      t.returned +=
        h.bet * { natural: 2.5, win: 2, push: 1, lose: 0, bust: 0 }[h.result];
    }
  }
}
