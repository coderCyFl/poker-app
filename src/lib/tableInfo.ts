import { type GameState, potTotal, toCallAmount, BB } from "./game";
import type { Settlement } from "./ledger";
export function position(g: GameState, seat: number) {
  const seats = g.players
    .filter((p) => p.hole.length)
    .map((p) => p.id)
    .sort((a, b) => ((a - g.dealer + 6) % 6) - ((b - g.dealer + 6) % 6));
  if (g.variant === "stud") return "";
  const labels = [
    [],
    [],
    ["BTN/SB", "BB"],
    ["BTN", "SB", "BB"],
    ["BTN", "SB", "BB", "CO"],
    ["BTN", "SB", "BB", "UTG", "CO"],
    ["BTN", "SB", "BB", "UTG", "HJ", "CO"],
  ];
  return labels[seats.length]?.[seats.indexOf(seat)] ?? "";
}
export function tableInfo(g: GameState, seat: number) {
  const hero = g.players[seat],
    cost = Math.min(hero.stack, toCallAmount(g, seat));
  const live = g.players.filter((p) => !p.folded && !!p.hole.length);
  const limit = hero.committed + cost;
  const eligible = g.players.reduce(
    (sum, p) => sum + Math.min(limit, p.committed),
    0,
  );
  const effective = Math.min(
    hero.stack,
    Math.max(
      0,
      ...live
        .filter((p) => p.id !== seat)
        .map((p) => p.stack + p.bet - hero.bet),
    ),
  );
  const price = cost && !hero.folded ? (100 * cost) / (eligible + cost) : 0;
  const caps = [
    ...new Set(
      live
        .filter((p) => p.allIn)
        .map((p) => p.committed)
        .concat(Math.max(...g.players.map((p) => p.committed))),
    ),
  ].sort((a, b) => a - b);
  const pots = caps
    .map((max, i) => {
      const low = caps[i - 1] ?? 0;
      return {
        amount: g.players.reduce(
          (n, p) => n + Math.max(0, Math.min(max, p.committed) - low),
          0,
        ),
        eligible: live
          .filter((p) => p.committed + p.stack > low)
          .map((p) => p.id),
      };
    })
    .filter((p) => p.amount);
  return {
    price,
    effective,
    spr: potTotal(g) ? effective / potTotal(g) : undefined,
    pots,
    aggressor: g.events?.findLast((e) => e.type === "bet" || e.type === "raise")
      ?.name,
  };
}

export function stats(hands: Settlement[], id: string) {
  let sample = 0,
    vpip = 0,
    pfr = 0,
    opportunities = 0,
    three = 0,
    aggressive = 0,
    calls = 0,
    profit = 0;
  for (const h of hands) {
    const row = h.rows.find((r) => r.id === id);
    if (
      !row ||
      !h.events?.length ||
      (h.game !== "holdem" && h.game !== "omaha")
    )
      continue;
    sample++;
    profit += row.delta / (h.blind ?? BB);
    const pre = h.events.filter((e) => e.street === "preflop");
    const mine = pre.filter((e) => e.participant === id);
    if (mine.some((e) => e.type === "call" || e.type === "raise")) vpip++;
    if (mine.some((e) => e.type === "raise")) pfr++;
    let raises = 0;
    for (const e of pre) {
      if (
        e.participant === id &&
        raises === 1 &&
        ["fold", "call", "raise"].includes(e.type)
      ) {
        opportunities++;
        if (e.type === "raise") three++;
        break;
      }
      if (e.type === "raise") raises++;
    }
    for (const e of h.events.filter(
      (e) => e.street !== "preflop" && e.participant === id,
    )) {
      if (e.type === "bet" || e.type === "raise") aggressive++;
      if (e.type === "call") calls++;
    }
  }
  const percent = (n: number, d: number) =>
    d ? Math.round((100 * n) / d) + "%" : "—";
  return {
    sample,
    vpip: percent(vpip, sample),
    pfr: percent(pfr, sample),
    opportunities,
    three: percent(three, opportunities),
    af: calls ? (aggressive / calls).toFixed(2) : "—",
    aggressive,
    calls,
    rate: sample ? ((100 * profit) / sample).toFixed(1) : "—",
  };
}
// Explicit allowlist, including the only two event types with public cards.
export function exportHands(rows: Settlement[], id: string) {
  return rows.map(({ hand, game, at, events, rows }) => ({
    hand,
    game,
    at,
    net: rows.find((r) => r.id === id)?.delta,
    events: events?.map(
      ({ street, type, seat, added, total, count, pot, cards }) => ({
        street,
        type,
        seat,
        added,
        total,
        count,
        pot,
        cards:
          type === "board" || type === "expose"
            ? cards?.map(({ rank, suit }) => ({ rank, suit }))
            : undefined,
      }),
    ),
  }));
}
