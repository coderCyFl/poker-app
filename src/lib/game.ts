import { blind, type PracticeRules } from "./practiceRules";
import { highDescription } from "./information";
import { emit, type HandEvent } from "./events";
import {
  type Variant,
  streets,
  initialCards,
  upcards,
  studAnte,
  studBringIn,
  bestHigh,
  highKey,
  compareKeys,
  highLabel,
} from "./variants";
import { Card, mulberry32, freshDeck, shuffle, SUITS, cardId } from "./cards";
import { compare27, evaluate27, shortWinnerLabel } from "./evaluate";

export const BB = 100;
export const SB = 50;
export const STARTING_STACK = 5000; // play chips

export type Street = (typeof streets)[Variant][number] | "showdown";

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

export type ActionSource =
  "player" | "bot" | "timeout" | "disconnect" | "leave" | "dealer";
export type RoundInfo = {
  shownSeat?: number;
  rules?: PracticeRules;
  reserve?: Record<number, number>;
  serial?: number;
  notice?: {
    hand: number;
    serial: number;
    seat: number;
    action: "check" | "fold" | "standpat";
    source: ActionSource;
  };
  ledger?: import("./ledger").Ledger;
  dealSeconds?: number;
  casino?: import("./casino").Casino;
  mix?: import("./mixed").Rotation;
  history?: {
    variant: Variant;
    hand: number;
    awards: { seat: number; amount: number }[];
  }[];
  deadline?: number;
  paused?: boolean;
  awards?: { seat: number; amount: number }[];
  away?: number[];
};
export type GameState = RoundInfo & {
  fixedStud?: boolean;
  fastFold?: boolean;
  practice?: { seed: number; draws: { seat: number; indices: number[] }[] };
  solo?: SoloOptions;
  sessionId?: string;
  events?: HandEvent[];
  variant: Variant;
  board: Card[];
  bringInSeat: number | null;
  startedAt: number;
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

export type Difficulty = "easy" | "normal" | "hard";
export type SoloOptions = {
  opponents: number;
  difficulty: Difficulty;
  buyIn: number;
  turnSeconds: number;
};
export const defaultSolo: SoloOptions = {
  opponents: 5,
  difficulty: "normal",
  buyIn: 100,
  turnSeconds: 0,
};
export function soloOptions(input: Partial<SoloOptions> = {}): SoloOptions {
  return {
    opponents:
      input.opponents && [1, 2, 3, 4, 5].includes(input.opponents)
        ? input.opponents
        : defaultSolo.opponents,
    difficulty:
      input.difficulty === "easy" || input.difficulty === "hard"
        ? input.difficulty
        : "normal",
    buyIn: input.buyIn === 50 || input.buyIn === 200 ? input.buyIn : 100,
    turnSeconds: input.turnSeconds === 30 ? 30 : 0,
  };
}
const BOTS = ["Rod", "Viper", "Hale", "Wes", "Ken"];
export function createInitialState(
  variant: Variant = "draw",
  deal = true,
  options: Partial<SoloOptions> = defaultSolo,
): GameState {
  const solo = soloOptions(options),
    chips = solo.buyIn * BB;
  const players: Player[] = [
    makePlayer(0, "You", "你", true, false, chips),
    ...BOTS.map((name, i) =>
      makePlayer(
        i + 1,
        name,
        name,
        false,
        i >= solo.opponents,
        i >= solo.opponents ? 0 : chips,
      ),
    ),
  ];
  const base: GameState = {
    sessionId: crypto.randomUUID(),
    solo,
    variant,
    board: [],
    bringInSeat: null,
    startedAt: Date.now(),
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
  return deal ? startHand(base) : base;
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
    events: state.events?.slice(),
    board: state.board.slice(),
    players: state.players.map((p) => ({ ...p, hole: p.hole.slice() })),
    deck: state.deck.slice(),
    winners: state.winners.slice(),
    previousHero: state.previousHero.slice(),
  };
}

function inHand(p: Player): boolean {
  return !p.sittingOut && !p.folded && p.hole.length > 0;
}

function nextSeat(
  state: GameState,
  from: number,
  pred: (p: Player) => boolean,
): number | null {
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

function post(
  state: GameState,
  seat: number,
  amount: number,
  kind: "ante" | "bring" | "sb" | "bb",
) {
  const p = state.players[seat];
  const pay = Math.min(amount, p.stack);
  p.stack -= pay;
  p.bet += pay;
  p.committed += pay;
  if (p.stack === 0) p.allIn = true;
  emit(state, kind, seat, {
    added: pay,
    total: kind === "ante" ? 0 : p.bet,
    allIn: p.allIn,
  });
}

function collectBets(state: GameState) {
  for (const p of state.players) {
    state.pot += p.bet;
    p.bet = 0;
  }
  state.currentBet = 0;
  state.minRaise = blind(state);
}

export function potTotal(state: GameState): number {
  return state.pot + state.players.reduce((s, p) => s + p.bet, 0);
}

export function startHand(
  prev: GameState,
  rng: () => number = Math.random,
): GameState {
  const state = clone(prev);
  delete state.deadline;
  delete state.shownSeat;
  delete state.awards;
  delete state.reserve;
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
  }

  state.pot = 0;
  state.winners = [];
  state.winnerTextEn = "";
  state.winnerTextZh = "";
  state.toAct = state.sbSeat = state.bbSeat = null;
  state.currentBet = 0;
  state.drawsLeft = state.variant === "draw" ? 1 : 0;
  state.board = [];
  state.bringInSeat = null;
  state.minRaise = blind(state);
  if (state.practice && state.solo && !state.ledger?.online) {
    state.practice = {
      seed: crypto.getRandomValues(new Uint32Array(1))[0],
      draws: [],
    };
    rng = mulberry32(state.practice.seed);
  }
  state.deck = shuffle(freshDeck(), rng);

  const live = state.players.filter((p) => !p.sittingOut && p.stack > 0);
  if (live.length < 2) {
    state.street = "showdown";
    state.toAct = null;
    return state;
  }

  state.handNo += 1;
  state.serial = 0;
  state.events = [];
  const dealer = nextSeat(
    state,
    state.dealer,
    (p) => !p.sittingOut && p.stack > 0,
  );
  state.dealer = dealer ?? state.dealer;

  const dealt = live;
  for (let round = 0; round < initialCards[state.variant]; round++) {
    for (const p of dealt) p.hole.push(state.deck.pop()!);
  }
  state.street = streets[state.variant][0];
  if (state.variant === "stud") {
    for (const p of dealt) post(state, p.id, studAnte, "ante");
    for (const p of dealt) emit(state, "expose", p.id);
    collectBets(state);
    const low = [...dealt].sort(
      (a, b) =>
        a.hole[2].rank - b.hole[2].rank ||
        SUITS.indexOf(b.hole[2].suit) - SUITS.indexOf(a.hole[2].suit),
    )[0];
    const bring = low.allIn ? nextSeat(state, low.id, canActBetting) : low.id;
    state.bringInSeat = bring;
    if (bring !== null) post(state, bring, studBringIn, "bring");
  } else {
    state.sbSeat =
      dealt.length === 2 ? state.dealer : nextSeat(state, state.dealer, inHand);
    state.bbSeat = nextSeat(state, state.sbSeat!, inHand);
    post(state, state.sbSeat!, blind(state) / 2, "sb");
    post(state, state.bbSeat!, blind(state), "bb");
  }
  state.currentBet = Math.max(...dealt.map((p) => p.bet));
  if (state.variant !== "stud" && dealt.filter(canActBetting).length >= 2)
    state.currentBet = blind(state);
  state.toAct = nextSeat(
    state,
    state.bringInSeat ?? state.bbSeat ?? state.dealer,
    canActBetting,
  );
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
    return only.bet >= state.currentBet;
  }
  return actors.every((p) => p.acted && p.bet === state.currentBet);
}

function drawRoundComplete(state: GameState): boolean {
  return contenders(state).every((p) => p.drew !== null);
}

function nextBettingActor(state: GameState, from: number): number | null {
  return nextSeat(
    state,
    from,
    (p) => canActBetting(p) && !(p.acted && p.bet === state.currentBet),
  );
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

  if (state.variant !== "draw") {
    const order: readonly Street[] = streets[state.variant];
    const next = order[order.indexOf(state.street) + 1];
    if (!next) return finishHand(state);
    state.street = next;
    if (state.variant === "stud") {
      // A shortened Stud stub cannot supply a separate final card for
      // every contender. Use one face-up community card for everyone.
      if (
        next === "seventh" &&
        state.deck.length < alive.length &&
        state.deck.length > 0
      ) {
        state.board = [state.deck.pop()!];
        emit(state, "board");
      } else for (const p of alive) p.hole.push(state.deck.pop()!);
      if (next === "seventh") emit(state, "street");
      else for (const p of alive) emit(state, "expose", p.id);
      // On equal exposed hands, first in clockwise order after the dealer acts.
      const actors = alive
        .filter(canActBetting)
        .sort(
          (a, b) =>
            ((a.id + 5 - state.dealer) % 6) - ((b.id + 5 - state.dealer) % 6),
        );
      actors.sort((a, b) =>
        compareKeys(highKey(upcards(b.hole)), highKey(upcards(a.hole))),
      );
      state.toAct = actors[0]?.id ?? null;
    } else {
      state.deck.pop(); // burn before each board street
      for (let n = next === "flop" ? 3 : 1; n > 0; n--)
        state.board.push(state.deck.pop()!);
      emit(state, "board");
      state.toAct = nextBettingActor(state, state.dealer);
    }
    return bettingRoundComplete(state) ? advanceStreet(state) : state;
  }
  if (state.street === "predraw") {
    state.street = "draw";
    emit(state, "street");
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
    emit(state, "street");
    state.drawsLeft = 0;
    const first = nextBettingActor(state, state.dealer);
    state.toAct = first;
    if (bettingRoundComplete(state)) return finishHand(state);
    return state;
  }

  return finishHand(state);
}

// Refund the unmatched excess once. Folded contributions fund a pot,
// but only an eligible player's cap can start another side pot.
function refund(g: GameState) {
  const [top, second] = [...g.players].sort(
    (a, b) => b.committed - a.committed,
  );
  const excess = top.committed - second.committed;
  if (!excess) return;
  top.stack += excess;
  top.committed -= excess;
  g.pot -= excess;
  emit(g, "return", top.id, { added: -excess });
}
function awardSidePots(state: GameState): { seat: number; amount: number }[] {
  const contributors = state.players.filter((p) => p.committed > 0);
  const levels = [
    ...new Set(contributors.filter(inHand).map((p) => p.committed)),
  ].sort((a, b) => a - b);
  const awards: { seat: number; amount: number }[] = [];
  let prev = 0,
    pool = 0,
    remaining = state.pot;
  for (const level of levels) {
    const eligible = contributors.filter(
      (p) => inHand(p) && p.committed >= level,
    );
    const amount =
      level === levels.at(-1)
        ? remaining
        : contributors.reduce(
            (sum, p) => sum + Math.max(0, Math.min(level, p.committed) - prev),
            0,
          );
    let best = eligible[0];
    let winners = [best];
    for (let i = 1; i < eligible.length; i++) {
      const cmp =
        state.variant === "draw"
          ? compare27(eligible[i].hole, best.hole)
          : compareKeys(
              bestHigh(state.variant, best.hole, state.board),
              bestHigh(state.variant, eligible[i].hole, state.board),
            );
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
      remaining -= share + extra;
      emit(state, "award", w.id, {
        pool,
        split: winners.length > 1,
        added: share + extra,
        pot: remaining,
      });
    }
    prev = level;
    pool++;
  }
  return awards;
}

function finishHand(state: GameState): GameState {
  collectBets(state);
  refund(state);
  state.street = "showdown";
  state.toAct = null;
  const alive = contenders(state);
  if (alive.length === 1) {
    const winner = alive[0];
    winner.stack += state.pot;
    state.awards = [{ seat: winner.id, amount: state.pot }];
    emit(state, "award", winner.id, { added: state.pot, pool: 0, pot: 0 });
    state.winners = [winner.id];
    state.winnerTextEn = "Uncontested";
    state.winnerTextZh = "其他玩家已棄牌";
    state.pot = 0;
    return state;
  }
  const awards = awardSidePots(state);
  const won = new Map<number, number>();
  for (const a of awards) won.set(a.seat, (won.get(a.seat) ?? 0) + a.amount);
  for (const [seat, amount] of won) state.players[seat].stack += amount;
  state.winners = [...won.keys()];
  state.awards = Array.from(won, ([seat, amount]) => ({ seat, amount }));
  const show = state.winners[0];
  if (show !== undefined && state.variant !== "draw") {
    const key = bestHigh(state.variant, state.players[show].hole, state.board);
    state.winnerTextEn = highLabel(key, false);
    state.winnerTextZh = highLabel(key, true);
  } else if (show !== undefined && state.players[show].hole.length === 5) {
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

export function applyAction(
  prev: GameState,
  seat: number,
  action: HeroAction,
  rng: () => number = Math.random,
  source: ActionSource = "player",
): GameState {
  const state = clone(prev);
  if (state.toAct !== seat) return prev;
  state.serial = (prev.serial ?? 0) + 1;
  if (source === "timeout" || source === "disconnect" || source === "leave") {
    state.notice = {
      hand: state.handNo,
      serial: state.serial,
      seat,
      source,
      action:
        action.type === "draw"
          ? "standpat"
          : action.type === "check"
            ? "check"
            : "fold",
    };
  }
  const p = state.players[seat];

  if (state.street === "draw") {
    if (action.type !== "draw" || !Array.isArray(action.discard)) return prev;
    const discard = [...new Set(action.discard)].filter(
      (i) => Number.isInteger(i) && i >= 0 && i < p.hole.length,
    );
    if (discard.length !== action.discard.length) return prev;
    if (discard.length > state.deck.length) {
      // A single draw can exhaust the stub. Only earlier discards are
      // outside the held hands (including folded hands) and remaining stub.
      const accounted = new Set(
        [...state.deck, ...state.players.flatMap((player) => player.hole)].map(
          cardId,
        ),
      );
      const prior = freshDeck().filter((card) => !accounted.has(cardId(card)));
      state.deck = shuffle([...state.deck, ...prior], rng);
    }
    const nextHole = p.hole.slice();
    for (const i of discard) {
      const card = state.deck.pop();
      if (card) nextHole[i] = card;
    }
    if (state.practice)
      state.practice = {
        ...state.practice,
        draws: [...state.practice.draws, { seat, indices: discard }],
      };
    p.hole = nextHole;
    p.drew = discard.length;
    p.lastAction = discard.length === 0 ? "standpat" : "discard";
    emit(
      state,
      discard.length ? "draw" : "standpat",
      seat,
      { count: discard.length },
      source,
    );
    const next = nextDrawActor(state, seat);
    if (next === null || drawRoundComplete(state)) return advanceStreet(state);
    state.toAct = next;
    return state;
  }

  if (state.street === "showdown" || !canActBetting(p)) return prev;

  const toCall = Math.max(0, state.currentBet - p.bet);

  if (action.type === "fold") {
    p.folded = true;
    p.acted = true;
    p.lastAction = "fold";
  } else if (action.type === "check") {
    if (toCall > 0) return prev;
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
    if (!Number.isSafeInteger(action.amount) || !canRaise(state, seat))
      return prev;
    const target = Math.max(action.amount, 0);
    const maxTarget = p.bet + p.stack;
    if (target > maxRaiseTo(state, seat)) return prev;
    const raiseTo = target;
    if (raiseTo <= state.currentBet) return prev;
    const opening = state.currentBet === 0;
    const minTo = minRaiseTo(state);
    const isAllIn = raiseTo === maxTarget;
    if (raiseTo < minTo && !isAllIn) return prev;
    const pay = raiseTo - p.bet;
    p.stack -= pay;
    p.bet = raiseTo;
    p.committed += pay;
    if (p.stack === 0) p.allIn = true;
    const raiseSize = raiseTo - state.currentBet;
    if (raiseSize > 0) {
      if (state.currentBet > 0)
        state.minRaise = Math.max(state.minRaise, raiseSize);
      else state.minRaise = Math.max(blind(state), raiseTo);
      state.currentBet = raiseTo;
      for (const other of state.players) {
        if (
          other.id !== seat &&
          raiseSize >= (studUnit(state) ? studUnit(state) / 2 : state.minRaise)
        )
          other.acted = false;
      }
    }
    p.acted = true;
    if (p.allIn) p.lastAction = "allin";
    else p.lastAction = opening ? "bet" : "raise";
  } else {
    return prev;
  }

  emit(
    state,
    action.type === "bet" || action.type === "raise"
      ? prev.currentBet
        ? "raise"
        : "bet"
      : action.type,
    seat,
    { added: p.bet - prev.players[seat].bet, total: p.bet, allIn: p.allIn },
    source,
  );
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

export function studUnit(g: GameState) {
  return g.solo && g.fixedStud && g.variant === "stud"
    ? g.street === "third" || g.street === "fourth"
      ? 100
      : 200
    : 0;
}
export function minRaiseTo(state: GameState): number {
  const unit = studUnit(state);
  if (unit) return state.currentBet < unit ? unit : state.currentBet + unit;
  if (state.currentBet === 0) return blind(state);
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

export function canRaise(state: GameState, seat: number) {
  const p = state.players[seat];
  return (
    (!studUnit(state) || minRaiseTo(state) <= 4 * studUnit(state)) &&
    p.stack + p.bet > state.currentBet &&
    (!p.acted ||
      state.currentBet - p.bet >=
        (studUnit(state) ? studUnit(state) / 2 : state.minRaise)) &&
    state.players.some((other) => other.id !== seat && canActBetting(other))
  );
}

export function buyBack(state: GameState, seat: number) {
  const player = state.players[seat];
  if (
    state.street !== "showdown" ||
    !player ||
    state.rules?.rebuy === false ||
    player.stack !== 0 ||
    (player.sittingOut && !state.away?.includes(seat))
  )
    return state;
  const next = clone(state);
  next.players[seat].stack = state.solo
    ? BB * state.solo.buyIn
    : (state.rules?.stack ?? STARTING_STACK);
  next.players[seat].allIn = false;
  return next;
}

export function displayHand(cards: Card[]) {
  return cards
    .map((card, index) => ({ card, index }))
    .sort(
      (a, b) =>
        SUITS.indexOf(a.card.suit) - SUITS.indexOf(b.card.suit) ||
        b.card.rank - a.card.rank,
    );
}

export function formatBB(chips: number) {
  return Number((chips / BB).toFixed(2)) + " BB";
}

export function maxRaiseTo(state: GameState, seat: number) {
  const player = state.players[seat],
    stack = player.bet + player.stack;
  if (studUnit(state))
    return Math.min(stack, minRaiseTo(state), 4 * studUnit(state));
  return state.variant === "omaha"
    ? Math.min(
        stack,
        state.currentBet + potTotal(state) + toCallAmount(state, seat),
      )
    : stack;
}
export function currentLabel(state: GameState, seat: number, zh: boolean) {
  const { variant, players } = state,
    hole = players[seat].hole;
  if (!hole.length) return "";
  return variant === "draw"
    ? handLabel(hole, zh)
    : highDescription(state, seat, zh);
}
