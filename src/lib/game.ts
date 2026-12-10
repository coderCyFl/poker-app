import { Card, freshDeck, mulberry32, shuffle } from "./cards";
import { compare27, evaluate27, shortWinnerLabel } from "./evaluate";

export const BB = 100;
export const SB = 50;
export const STARTING_STACK = 5000; // play chips

export type Street = "predraw" | "draw" | "postdraw" | "showdown";

export type SeatAction =
  | "fold"
  | "check"
  | "call"
  | "bet"
  | "raise"
  | "allin"
  | "discard"
  | "standpat";

export type Player = {
  id: number;
  nameEn: string;
  nameZh: string;
  stack: number;
  hole: Card[];
  bet: number;
  committed: number;
  folded: boolean;
  sittingOut: boolean;
  allIn: boolean;
  acted: boolean;
  drew: number | null;
  lastAction: SeatAction | null;
  isHero: boolean;
};

export type GameState = {
  players: Player[];
  dealer: number;
  deck: Card[];
  pot: number;
  street: Street;
  toAct: number | null;
  currentBet: number;
  minRaise: number;
  drawsLeft: number;
  handNo: number;
  winners: number[];
  winnerTextEn: string;
  winnerTextZh: string;
  previousHero: Card[];
  sbSeat: number | null;
  bbSeat: number | null;
};

const BOTS: { en: string; zh: string; stack: number; sittingOut: boolean }[] = [
  { en: "Rod", zh: "Rod", stack: 5199, sittingOut: false },
  { en: "Viper", zh: "Viper", stack: 4775, sittingOut: true },
  { en: "Hale", zh: "Hale", stack: 4001, sittingOut: false },
  { en: "Wes", zh: "Wes", stack: 4700, sittingOut: true },
  { en: "Ken", zh: "Ken", stack: 4700, sittingOut: true },
];

export function createInitialState(): GameState {
  const players: Player[] = [
    makePlayer(0, "You", "你", true, false, 11325),
    ...BOTS.map((b, i) => makePlayer(i + 1, b.en, b.zh, false, b.sittingOut, b.stack)),
  ];
  const base: GameState = {
    players,
    dealer: 5,
    deck: [],
    pot: 0,
    street: "showdown",
    toAct: null,
    currentBet: 0,
    minRaise: BB,
    drawsLeft: 1,
    handNo: 0,
    winners: [],
    winnerTextEn: "",
    winnerTextZh: "",
    previousHero: [],
    sbSeat: null,
    bbSeat: null,
  };
  return startHand(base, mulberry32(20261210));
}

function makePlayer(
  id: number,
  nameEn: string,
  nameZh: string,
  isHero: boolean,
  sittingOut: boolean,
  stack: number,
): Player {
  return {
    id,
    nameEn,
    nameZh,
    stack,
    hole: [],
    bet: 0,
    committed: 0,
    folded: false,
    sittingOut,
    allIn: false,
    acted: false,
    drew: null,
    lastAction: null,
    isHero,
  };
}

function clone(state: GameState): GameState {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p, hole: p.hole.slice() })),
    deck: state.deck.slice(),
    winners: state.winners.slice(),
    previousHero: state.previousHero.slice(),
  };
}

function inHand(p: Player): boolean {
  return !p.sittingOut && !p.folded && p.hole.length > 0;
}

function nextSeat(state: GameState, from: number, pred: (p: Player) => boolean): number | null {
  const n = state.players.length;
  for (let step = 1; step <= n; step++) {
    const id = (from + step) % n;
    if (pred(state.players[id])) return id;
  }
  return null;
}

function canActBetting(p: Player): boolean {
  return inHand(p) && !p.allIn && p.stack > 0;
}

function post(state: GameState, seat: number, amount: number) {
  const p = state.players[seat];
  const pay = Math.min(amount, p.stack);
  p.stack -= pay;
  p.bet += pay;
  p.committed += pay;
  if (p.stack === 0) p.allIn = true;
}

function collectBets(state: GameState) {
  for (const p of state.players) {
    state.pot += p.bet;
    p.bet = 0;
  }
  state.currentBet = 0;
  state.minRaise = BB;
}

export function potTotal(state: GameState): number {
  return state.pot + state.players.reduce((s, p) => s + p.bet, 0);
}

export function startHand(prev: GameState, rng: () => number = Math.random): GameState {
  const state = clone(prev);
  const hero = state.players.find((p) => p.isHero);
  if (hero && hero.hole.length === 5 && state.street === "showdown") {
    state.previousHero = hero.hole.slice();
  }

  for (const p of state.players) {
    p.hole = [];
    p.bet = 0;
    p.committed = 0;
    p.folded = false;
    p.allIn = false;
    p.acted = false;
    p.drew = null;
    p.lastAction = null;
    if (!p.sittingOut && p.stack <= 0) {
      p.stack = STARTING_STACK; // play-chip rebuy
    }
  }

  state.pot = 0;
  state.winners = [];
  state.winnerTextEn = "";
  state.winnerTextZh = "";
  state.handNo += 1;
  state.drawsLeft = 1;
  state.deck = shuffle(freshDeck(), rng);

  const live = state.players.filter((p) => !p.sittingOut && p.stack > 0);
  if (live.length < 2) {
    state.street = "showdown";
    state.toAct = null;
    return state;
  }

  const dealer = nextSeat(state, state.dealer, (p) => !p.sittingOut && p.stack > 0);
  state.dealer = dealer ?? state.dealer;

  const dealt = state.players.filter((p) => !p.sittingOut && p.stack > 0);
  // heads-up: dealer posts SB
  if (dealt.length === 2) {
    state.sbSeat = state.dealer;
    state.bbSeat = nextSeat(state, state.dealer, (p) => !p.sittingOut && p.stack > 0);
  } else {
    state.sbSeat = nextSeat(state, state.dealer, (p) => !p.sittingOut && p.stack > 0);
    state.bbSeat = nextSeat(state, state.sbSeat!, (p) => !p.sittingOut && p.stack > 0);
  }

  if (state.sbSeat !== null) post(state, state.sbSeat, SB);
  if (state.bbSeat !== null) post(state, state.bbSeat, BB);

  for (let round = 0; round < 5; round++) {
    for (const p of dealt) {
      const card = state.deck.pop();
      if (card) p.hole.push(card);
    }
  }

  state.street = "predraw";
  state.currentBet = Math.max(...state.players.map((p) => p.bet));
  state.minRaise = BB;
  for (const p of state.players) p.acted = false;

  const first = nextSeat(state, state.bbSeat ?? state.dealer, canActBetting);
  state.toAct = first;
  if (bettingRoundComplete(state)) {
    return advanceStreet(state);
  }
  return state;
}

function contenders(state: GameState): Player[] {
  return state.players.filter(inHand);
}

function bettingRoundComplete(state: GameState): boolean {
  const alive = contenders(state);
  if (alive.length <= 1) return true;
  const actors = alive.filter((p) => !p.allIn);
  if (actors.length === 0) return true;
  if (actors.length === 1) {
    const only = actors[0];
    return only.acted && only.bet >= state.currentBet;
  }
  return actors.every((p) => p.acted && p.bet === state.currentBet);
}

function drawRoundComplete(state: GameState): boolean {
  return contenders(state).every((p) => p.drew !== null);
}

function nextBettingActor(state: GameState, from: number): number | null {
  return nextSeat(state, from, (p) => canActBetting(p) && !(p.acted && p.bet === state.currentBet));
}

function nextDrawActor(state: GameState, from: number): number | null {
  return nextSeat(state, from, (p) => inHand(p) && p.drew === null);
}

function advanceStreet(state: GameState): GameState {
  collectBets(state);
  for (const p of state.players) p.acted = false;

  const alive = contenders(state);
  if (alive.length <= 1) {
    return finishHand(state);
  }

  if (state.street === "predraw") {
    state.street = "draw";
    state.drawsLeft = 1;
    const first = nextDrawActor(state, state.dealer);
    state.toAct = first;
    if (state.toAct === null || drawRoundComplete(state)) {
      return advanceStreet(state);
    }
    return state;
  }

  if (state.street === "draw") {
    state.street = "postdraw";
    state.drawsLeft = 0;
    const first = nextBettingActor(state, state.dealer);
    state.toAct = first;
    if (bettingRoundComplete(state)) return finishHand(state);
    return state;
  }

  return finishHand(state);
}

function awardSidePots(state: GameState): { seat: number; amount: number }[] {
  const contributors = state.players.filter((p) => p.committed > 0);
  const levels = [...new Set(contributors.map((p) => p.committed))].sort((a, b) => a - b);
  const awards: { seat: number; amount: number }[] = [];
  let prev = 0;
  for (const level of levels) {
    const slice = level - prev;
    const involved = contributors.filter((p) => p.committed >= level);
    const amount = slice * involved.length;
    const eligible = involved.filter((p) => !p.folded && p.hole.length === 5);
    if (eligible.length === 0) {
      prev = level;
      continue;
    }
    let best = eligible[0];
    let winners = [best];
    for (let i = 1; i < eligible.length; i++) {
      const cmp = compare27(eligible[i].hole, best.hole);
      if (cmp < 0) {
        best = eligible[i];
        winners = [best];
      } else if (cmp === 0) {
        winners.push(eligible[i]);
      }
    }
    const share = Math.floor(amount / winners.length);
    let remainder = amount - share * winners.length;
    for (const w of winners) {
      const extra = remainder > 0 ? 1 : 0;
      remainder -= extra;
      awards.push({ seat: w.id, amount: share + extra });
    }
    prev = level;
  }
  return awards;
}

function finishHand(state: GameState): GameState {
  collectBets(state);
  state.street = "showdown";
  state.toAct = null;
  const alive = contenders(state);
  if (alive.length === 1) {
    const winner = alive[0];
    winner.stack += state.pot;
    state.winners = [winner.id];
    state.winnerTextEn = "WINS";
    state.winnerTextZh = "勝出";
    state.pot = 0;
    return state;
  }
  const awards = awardSidePots(state);
  const won = new Map<number, number>();
  for (const a of awards) won.set(a.seat, (won.get(a.seat) ?? 0) + a.amount);
  for (const [seat, amount] of won) state.players[seat].stack += amount;
  state.winners = [...won.keys()];
  const show = state.winners[0];
  if (show !== undefined && state.players[show].hole.length === 5) {
    state.winnerTextEn = shortWinnerLabel(state.players[show].hole, false);
    state.winnerTextZh = shortWinnerLabel(state.players[show].hole, true);
  }
  state.pot = 0;
  return state;
}

export type HeroAction =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  | { type: "bet"; amount: number }
  | { type: "raise"; amount: number }
  | { type: "draw"; discard: number[] };

export function applyAction(prev: GameState, seat: number, action: HeroAction): GameState {
  const state = clone(prev);
  if (state.toAct !== seat) return state;
  const p = state.players[seat];

  if (state.street === "draw") {
    if (action.type !== "draw") return state;
    const discard = [...new Set(action.discard)].filter((i) => i >= 0 && i < p.hole.length);
    const nextHole = p.hole.slice();
    for (const i of discard) {
      const card = state.deck.pop();
      if (card) nextHole[i] = card;
    }
    p.hole = nextHole;
    p.drew = discard.length;
    p.lastAction = discard.length === 0 ? "standpat" : "discard";
    const next = nextDrawActor(state, seat);
    if (next === null || drawRoundComplete(state)) return advanceStreet(state);
    state.toAct = next;
    return state;
  }

  if (state.street !== "predraw" && state.street !== "postdraw") return state;

  const toCall = Math.max(0, state.currentBet - p.bet);

  if (action.type === "fold") {
    p.folded = true;
    p.acted = true;
    p.lastAction = "fold";
  } else if (action.type === "check") {
    if (toCall > 0) return state;
    p.acted = true;
    p.lastAction = "check";
  } else if (action.type === "call") {
    const pay = Math.min(toCall, p.stack);
    p.stack -= pay;
    p.bet += pay;
    p.committed += pay;
    if (p.stack === 0) p.allIn = true;
    p.acted = true;
    p.lastAction = p.allIn ? "allin" : "call";
  } else if (action.type === "bet" || action.type === "raise") {
    // amount is the total street bet we raise TO
    const target = Math.max(action.amount, 0);
    const maxTarget = p.bet + p.stack;
    const raiseTo = Math.min(target, maxTarget);
    if (raiseTo <= p.bet) return state;
    if (toCall === 0 && action.type === "raise") {
      // treat as bet
    }
    const minTo = state.currentBet === 0 ? BB : state.currentBet + state.minRaise;
    const isAllIn = raiseTo === maxTarget;
    if (raiseTo < minTo && !isAllIn) return state;
    const pay = raiseTo - p.bet;
    p.stack -= pay;
    p.bet = raiseTo;
    p.committed += pay;
    if (p.stack === 0) p.allIn = true;
    const raiseSize = raiseTo - state.currentBet;
    if (raiseSize > 0) {
      if (state.currentBet > 0) state.minRaise = Math.max(state.minRaise, raiseSize);
      else state.minRaise = Math.max(BB, raiseTo);
      state.currentBet = raiseTo;
      for (const other of state.players) {
        if (other.id !== seat) other.acted = false;
      }
    }
    p.acted = true;
    if (p.allIn) p.lastAction = "allin";
    else p.lastAction = toCall === 0 && state.currentBet === raiseTo ? "bet" : "raise";
  } else {
    return state;
  }

  if (contenders(state).length <= 1) return finishHand(state);
  if (bettingRoundComplete(state)) return advanceStreet(state);
  const next = nextBettingActor(state, seat);
  state.toAct = next;
  if (next === null) return advanceStreet(state);
  return state;
}

export function toCallAmount(state: GameState, seat: number): number {
  const p = state.players[seat];
  return Math.max(0, state.currentBet - p.bet);
}

export function minRaiseTo(state: GameState): number {
  if (state.currentBet === 0) return BB;
  return state.currentBet + state.minRaise;
}

export function formatChips(chips: number): string {
  return Math.round(chips).toLocaleString("en-US");
}

export function handLabel(cards: Card[], zh: boolean): string {
  if (cards.length !== 5) return "";
  const ev = evaluate27(cards);
  return zh ? ev.labelZh : ev.labelEn;
}
