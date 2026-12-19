import { Card } from "./cards";
import { evaluate27 } from "./evaluate";
import {bestHigh} from "./variants";
import {maxRaiseTo,minRaiseTo, BB, canRaise, GameState, HeroAction } from "./game";

function isSmoothLow(cards: Card[]): boolean {
  const ev = evaluate27(cards);
  if (ev.category !== "low") return false;
  return ev.key[1] <= 8;
}

/** Choose which hole-card indexes to throw away in the one draw. */
export function chooseDiscards(cards: Card[]): number[] {
  if (cards.length !== 5) return [];
  const ev = evaluate27(cards);
  if (isSmoothLow(cards)) return [];

  const byRank = new Map<number, number[]>();
  cards.forEach((c, i) => {
    const list = byRank.get(c.rank) ?? [];
    list.push(i);
    byRank.set(c.rank, list);
  });

  const discard = new Set<number>();

  // Break pairs: keep one card of each rank.
  for (const indexes of byRank.values()) {
    if (indexes.length > 1) {
      for (const i of indexes.slice(1)) discard.add(i);
    }
  }

  // Throw high cards (Q, K, A) and keep the low ones.
  cards.forEach((c, i) => {
    if (c.rank >= 12) discard.add(i);
  });

  // A made flush or straight is bad in 2-7. Break it by tossing the highest card.
  if (ev.category === "flush" || ev.category === "straight" || ev.category === "straightFlush") {
    let worst = 0;
    cards.forEach((c, i) => {
      if (c.rank > cards[worst].rank) worst = i;
    });
    discard.add(worst);
  }

  // Don't throw the whole hand.
  if (discard.size >= 5) {
    const lowest = cards
      .map((c, i) => ({ i, rank: c.rank }))
      .sort((a, b) => a.rank - b.rank)[0];
    discard.delete(lowest.i);
  }

  // Rough pat: 9-low with no pair can stand if we only wanted to drop nothing else.
  if (discard.size === 0 && ev.category === "low" && ev.key[1] <= 9) return [];

  return [...discard].sort((a, b) => a - b);
}

function strength(cards: Card[]): number {
  // Lower key is better. Map to a rough 0..1 "how strong".
  const ev = evaluate27(cards);
  const cat = ev.key[0];
  const high = ev.key[1] ?? 14;
  if (cat === 0) {
    if (high <= 7) return 0.95;
    if (high <= 8) return 0.85;
    if (high <= 9) return 0.7;
    if (high <= 10) return 0.55;
    if (high <= 11) return 0.4;
    return 0.25;
  }
  if (cat === 1) return high <= 5 ? 0.35 : 0.2;
  if (cat === 2) return 0.15;
  return 0.08;
}

export function chooseBotAction(state: GameState, seat: number): HeroAction {
  const p = state.players[seat];
  if (state.street === "draw") {
    return { type: "draw", discard: chooseDiscards(p.hole) };
  }

  const toCall = Math.max(0, state.currentBet - p.bet);
  if(state.variant!=="draw"){
    const key=bestHigh(state.variant,p.hole,state.board);
    const strong=key.length?key[0]>=2:new Set(p.hole.map(c=>c.rank)).size<p.hole.length;
    const target=Math.min(minRaiseTo(state),maxRaiseTo(state,seat));
    if(strong && canRaise(state,seat) && state.currentBet<=BB && !p.acted){
      return {type:state.currentBet?"raise":"bet",amount:target};
    }
    if(toCall>Math.max(3*BB, state.pot) && !strong)return {type:"fold"};
    return {type:toCall?"call":"check"};
  }
  const power = strength(p.hole);
  const pot = state.pot + state.players.reduce((s, x) => s + x.bet, 0);

  if (toCall === 0) {
    if (power >= 0.8 && canRaise(state,seat)) {
      const bet = Math.min(p.stack + p.bet, Math.max(BB, Math.round(pot * 0.6) || BB));
      return { type: "bet", amount: p.bet + Math.min(p.stack, Math.max(BB, bet - p.bet)) };
    }
    return { type: "check" };
  }

  const price = toCall / Math.max(pot, BB);
  if (power < 0.3 && price > 0.25) return { type: "fold" };
  if (power < 0.18) return { type: "fold" };

  if (power >= 0.85 && canRaise(state,seat)) {
    const raiseTo = Math.min(p.bet + p.stack, state.currentBet + Math.max(BB, Math.round(pot * 0.75)));
    const minTo = state.currentBet + state.minRaise;
    if (raiseTo >= minTo || raiseTo === p.bet + p.stack) {
      return { type: "raise", amount: Math.max(raiseTo, Math.min(minTo, p.bet + p.stack)) };
    }
  }
  return { type: "call" };
}
