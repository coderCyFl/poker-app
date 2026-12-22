import type { GameState } from "./game";
import type { Mode } from "./mixed";
import type { SeatClaim } from "./firebaseRoom";

export type Entry = {
  id: string;
  seat: number;
  name: string;
  avatar: number;
  bot: boolean;
  joined: number;
  start: number;
  rebuys: { at: number; amount: number; hand: number }[];
  stack: number;
  out: number;
  left?: number;
  leaving?: boolean;
  autoLeave?: boolean;
  played: number;
  games: Partial<Record<Mode, number>>;
};
export type Settlement = {
  events?: import("./events").HandEvent[];
  hand: number;
  game: Mode;
  at: number;
  house?: number;
  blind?: number;
  rows: { id: string; delta: number; payout: number }[];
};
export type Ledger = {
  live?: import("./events").HandEvent[];
  id: string;
  mode: Mode;
  started: number;
  online: boolean;
  partial: boolean;
  last: number;
  ending?: boolean;
  ended?: number;
  people: Entry[];
  recent: Settlement[];
  page?: string;
};
export const bought = (r: Entry) =>
  r.start + r.rebuys.reduce((s, b) => s + b.amount, 0);
export const net = (r: Entry) => r.stack + r.out - bought(r);
export function standings(people: Entry[]) {
  const sorted = [...people].sort((a, b) => net(b) - net(a));
  let rank = 0;
  return sorted.map((player, i) => {
    if (!i || net(sorted[i - 1]) !== net(player)) rank = i + 1;
    return { player, rank };
  });
}
export const current = (l: Ledger | undefined, seat: number) =>
  l?.people.find((p) => p.seat === seat && !p.left);
export const started = (s: GameState) =>
  s.casino
    ? s.casino.phase !== "settled" && !!s.casino.bets.length
    : s.street !== "showdown";
export function enroll(
  s: GameState,
  now: number,
  seats?: Record<string, SeatClaim>,
  partial = false,
) {
  const mode = s.casino?.kind ?? (s.mix ? "mixed" : s.variant);
  const book: Ledger = s.ledger ?? {
    id: s.sessionId ?? crypto.randomUUID(),
    mode,
    online: !!seats,
    started: now,
    partial,
    last: 0,
    people: [],
    recent: [],
  };
  s.ledger = book;
  s.sessionId = book.id;
  for (const p of s.players) {
    const claim = seats?.[p.id];
    if ((seats ? !claim || claim.retired : p.sittingOut) || current(book, p.id))
      continue;
    const ticket = s.casino?.bets.find((t) => t.seat === p.id);
    const stack = p.stack + (started(s) ? (ticket?.spent ?? p.committed) : 0);
    const nick =
      typeof claim?.nickname === "string"
        ? claim.nickname.slice(0, 14)
        : p.nameEn;
    const name = book.people.some((r) => r.name === nick)
      ? nick + " · " + (book.people.length + 1)
      : nick;
    book.people.push({
      id: crypto.randomUUID(),
      seat: p.id,
      name,
      avatar: claim?.avatar ?? p.id,
      bot: !seats && p.id !== 0,
      joined: now,
      start: stack,
      stack,
      out: 0,
      rebuys: [],
      played: 0,
      games: {},
    });
  }
  if (s.events?.some((e) => e.seat !== undefined && !e.participant))
    s.events = s.events.map((e) => {
      const row = e.seat === undefined ? undefined : current(book, e.seat);
      return !row || e.participant
        ? e
        : { ...e, participant: row.id, name: row.name };
    });
}
export function rebuy(
  s: GameState,
  seat: number,
  previous: number,
  now: number,
) {
  const row = current(s.ledger, seat),
    amount = s.players[seat].stack - previous;
  if (row && amount > 0 && row.stack === previous) {
    row.rebuys.push({ at: now, amount, hand: s.handNo });
    row.stack += amount;
  }
}
// Called in the same revision as the engine transition. Unresolved wagers
// remain in the last settled stack until the final return is known.
export function record(s: GameState, now: number) {
  const l = s.ledger;
  if (!l || l.ended) return;
  const c = s.casino;
  if (
    (c ? c.phase === "settled" : s.street === "showdown" && s.winners.length) &&
    s.handNo > l.last
  ) {
    const game = c?.kind ?? s.variant;
    const rows = [];
    for (const r of l.people) {
      if (r.left) continue;
      const p = s.players[r.seat],
        ticket = c?.bets.find((b) => b.seat === r.seat);
      if (c ? !ticket : !p.hole.length) continue;
      const delta = p.stack - r.stack;
      r.stack = p.stack;
      r.played++;
      r.games[game] = (r.games[game] ?? 0) + delta;
      rows.push({
        id: r.id,
        delta,
        payout:
          ticket?.returned ??
          s.awards?.find((a) => a.seat === r.seat)?.amount ??
          0,
      });
    }
    l.last = s.handNo;
    l.recent.push({
      game,
      blind: s.rules?.blind,
      hand: l.last,
      events: s.events?.slice(),
      rows,
      at: now,
      house: c ? -rows.reduce((n, r) => n + r.delta, 0) : undefined,
    });
    if (!l.online) l.recent = l.recent.slice(-24);
  }
  if (started(s)) return;
  if (l.ending) {
    l.ended = now;
    delete l.ending;
    delete s.deadline;
  }
  for (const r of l.people) {
    if (r.left || (!r.leaving && !l.ended)) continue;
    r.out += r.stack;
    r.stack = 0;
    r.left = now;
    delete r.leaving;
    delete r.autoLeave;
    const p = s.players[r.seat];
    p.stack = 0;
    p.sittingOut = true;
    if (!l.ended) {
      p.hole = [];
      p.bet = 0;
      p.committed = 0;
      p.lastAction = null;
      s.away = s.away?.filter((x) => x !== p.id);
    }
  }
}
export function requestExit(
  s: GameState,
  seat: number,
  finish: boolean,
  now: number,
) {
  const l = s.ledger;
  if (!l || l.ended) return;
  if (finish) {
    if (seat !== 0) return;
    l.ending = true;
  } else {
    const row = current(l, seat);
    if (row) row.leaving = true;
  }
  record(s, now);
}
export function soloStep(prev: GameState, next: GameState, now = Date.now()) {
  if (prev === next || prev.ledger?.ended) return prev;
  next.ledger = structuredClone(prev.ledger);
  if (
    next.players[0].stack > prev.players[0].stack &&
    !started(prev) &&
    prev.handNo === next.handNo &&
    ((prev.casino?.phase === "betting" && !next.casino?.bets.length) ||
      !prev.casino)
  )
    rebuy(next, 0, prev.players[0].stack, now);
  record(next, now);
  return next;
}
