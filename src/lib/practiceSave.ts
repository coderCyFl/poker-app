import { freshDeck, mulberry32, shuffle, type Card } from "./cards";
import { initialCards, streets } from "./variants";
import { potTotal, type GameState } from "./game";
import { bought } from "./ledger";
import { turnId } from "./turn";

export const practiceKey = "pk.practice.tab";
export type SavedClock = { key: string; left: number };
export function packPractice(g: GameState, clock?: SavedClock) {
  if (
    !g.practice ||
    !g.ledger ||
    g.ledger.online ||
    g.ledger.ended ||
    (!g.solo && !g.casino)
  )
    return;
  const { deck, players, ...rest } = g;
  return JSON.stringify({
    version: 1,
    clock,
    remaining: deck.length,
    state: {
      ...rest,
      players: players.map(({ hole, ...row }) => ({
        ...row,
        count: hole.length,
      })),
    },
  });
}

// Re-deal local practice from its shuffle and consumed card counts. The
// checkpoint never contains a deck, private opponent hands or a room token.
export function unpackPractice(text: string) {
  const {
    version,
    state: g,
    remaining,
    clock,
  } = JSON.parse(text) as {
    version: number;
    state: GameState;
    remaining: number;
    clock?: SavedClock;
  };
  const l = g.ledger,
    c = g.casino;
  if (
    version !== 1 ||
    !g.practice ||
    !Number.isInteger(g.practice.seed) ||
    !l ||
    l.online ||
    l.ended ||
    l.id !== g.sessionId ||
    !l.people[0]?.id ||
    l.people.some(
      (e, i) => e.bot !== i > 0 || e.seat !== i || !Array.isArray(e.rebuys),
    ) ||
    !Array.isArray(l.recent) ||
    !Array.isArray(g.practice.draws) ||
    !Array.isArray(g.players) ||
    !Object.hasOwn(streets, g.variant) ||
    ![
      "holdem",
      "omaha",
      "stud",
      "draw",
      "mixed",
      "blackjack",
      "baccarat",
    ].includes(l.mode) ||
    (g.mix &&
      (!Array.isArray(g.mix.order) || !g.mix.order.includes(g.variant))) ||
    (g.events && !Array.isArray(g.events)) ||
    (g.solo &&
      (!Number.isInteger(g.solo.opponents) ||
        g.solo.opponents < 1 ||
        g.solo.opponents > 5)) ||
    g.rules !== undefined ||
    !Array.isArray(g.board) ||
    g.board.length > 5 ||
    !Array.isArray(g.winners) ||
    (!c && !g.solo) ||
    !Number.isInteger(g.handNo) ||
    g.handNo < 1 ||
    (g.street !== "showdown" &&
      !(streets[g.variant] as readonly string[]).includes(g.street)) ||
    g.players.length !== 6 ||
    g.players.some(
      (p, i) => p.id !== i || !Number.isSafeInteger(p.stack) || p.stack < 0,
    ) ||
    !Number.isInteger(remaining) ||
    remaining < 0 ||
    (clock &&
      (clock.key !== turnId(g) ||
        !Number.isFinite(clock.left) ||
        clock.left < 0 ||
        clock.left > 60000)) ||
    (g.toAct !== null && !g.players[g.toAct])
  )
    throw Error("Invalid practice checkpoint");
  const counts = g.players.map((p) => {
    const row = p as typeof p & { count?: number };
    const n = row.count!;
    delete row.count;
    if (!Number.isInteger(n) || n < 0 || n > 7) throw Error("Invalid count");
    p.hole = [];
    return n;
  });
  const deck = shuffle(
    Array.from({ length: c ? (c.kind === "blackjack" ? 6 : 8) : 1 }, () =>
      freshDeck(),
    ).flat(),
    mulberry32(g.practice.seed),
  );
  if (c) {
    if (
      !["blackjack", "baccarat"].includes(c.kind) ||
      !["betting", "playing", "insurance", "settled"].includes(c.phase) ||
      !Array.isArray(c.bets) ||
      !Array.isArray(c.dealer) ||
      !Array.isArray(c.player) ||
      !Array.isArray(c.road) ||
      c.bets.some((t) => t.seat !== 0 || !Array.isArray(t.hands)) ||
      remaining > deck.length ||
      !clock
    )
      throw Error("Invalid casino checkpoint");
    const playing = c.kind === "blackjack" && c.dealer.length === 1;
    if (playing) {
      const extra = c.bets[0].hands.reduce((n, h) => n + h.cards.length, 0) - 2;
      const reserved = deck[remaining - 1 + extra];
      if (!reserved) throw Error("Missing dealer card");
      g.deck = [reserved, ...deck.slice(0, remaining - 1)];
    } else g.deck = deck.slice(0, remaining);
    if (
      g.players[0].stack +
        (c.phase === "settled" ? 0 : (c.bets[0]?.spent ?? 0)) !==
      l.people[0].stack
    )
      throw Error("Invalid balance");
  } else {
    for (let i = 0; i < 7; i++)
      for (const p of g.players) if (counts[p.id] > i) p.hole.push(deck.pop()!);
    if (
      g.variant !== "stud" &&
      counts.some((n) => n && n !== initialCards[g.variant])
    )
      throw Error("Invalid hand");
    for (const draw of g.practice.draws) {
      if (g.variant !== "draw") throw Error("Unexpected draw");
      for (const i of draw.indices) {
        if (!g.players[draw.seat].hole[i]) throw Error("Invalid draw");
        g.players[draw.seat].hole[i] = deck.pop()!;
      }
    }
    const board: Card[] = [];
    while (board.length < g.board.length) {
      deck.pop();
      for (let n = board.length ? 1 : 3; n > 0; n--) board.push(deck.pop()!);
    }
    if (
      JSON.stringify(board) !== JSON.stringify(g.board) ||
      deck.length !== remaining ||
      g.players.reduce((n, p) => n + p.stack, potTotal(g)) !==
        l.people.reduce((n, r) => n + bought(r), 0)
    )
      throw Error("Invalid practice deal");
    g.deck = deck;
  }
  return { game: g, clock };
}
