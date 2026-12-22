import type { GameState } from "./game";
import type { Card } from "./cards";
import type { Ledger, Settlement } from "./ledger";
export type Snapshot = {
  ledger: Ledger;
  me: string;
  at: number;
  paused: boolean;
  pending: boolean;
};
const key = "pk.sessions";
const read = <T>(k: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
};
export const listHistory = () =>
  read<string[]>(key, [])
    .map((id) => read<Snapshot | null>("pk.result." + id, null))
    .filter((x) => x != null);
export function clearHistory() {
  for (const k of Object.keys(localStorage))
    if (
      k.startsWith("pk.result.") ||
      k.startsWith("pk.own.") ||
      k.startsWith("pk.note.") ||
      k.startsWith("pk.page.") ||
      k === key
    )
      localStorage.removeItem(k);
}
const pageKey = (id: string, n: number) =>
  "pk.page." + id + "." + Math.floor((n - 1) / 20);
export const pageOf = (id: string, n: number) =>
  read<Settlement[]>(pageKey(id, n), []);
export function cacheRows(id: string, rows: Settlement[]) {
  for (const k of new Set(rows.map((h) => pageKey(id, h.hand)))) {
    const all = new Map(read<Settlement[]>(k, []).map((r) => [r.hand, r]));
    for (const h of rows) if (pageKey(id, h.hand) === k) all.set(h.hand, h);
    localStorage.setItem(
      k,
      JSON.stringify([...all.values()].sort((a, b) => a.hand - b.hand)),
    );
  }
}
export function saveHistory(s: Snapshot) {
  try {
    const old = read<Snapshot | null>("pk.result." + s.me, null);
    if (
      old &&
      (old.ledger.ended ||
        old.ledger.people.find((r) => r.id === s.me)?.left ||
        old.ledger.last > s.ledger.last)
    )
      return;
    const ids = read<string[]>(key, []);
    const { ledger: l } = s;
    if (l.last !== old?.ledger.last) cacheRows(s.me, l.recent);
    localStorage.setItem(
      "pk.result." + s.me,
      JSON.stringify({ ...s, ledger: { ...l, live: undefined, recent: [] } }),
    );
    if (!ids.includes(s.me))
      localStorage.setItem(key, JSON.stringify([s.me, ...ids]));
  } catch {
    window.dispatchEvent(new Event("pk.storage-full"));
  }
}

// This device-only cache is never added to a Ledger, archive page or room.
type PrivateHand = {
  before?: Card[];
  cards: Card[];
  shown?: { name: string; cards: Card[] }[];
};
const ownKey = (id: string, n: number) => "pk.own." + id + "." + n;
export const ownHand = (id: string, n: number) =>
  read<PrivateHand | undefined>(ownKey(id, n), undefined);
export function rememberCards(g: GameState, me: string) {
  const row = g.ledger?.people.find((r) => r.id === me);
  if (
    !row ||
    g.casino ||
    !g.handNo ||
    (row.left && row.left !== g.ledger?.ended)
  )
    return;
  const p = g.players[row.seat];
  if (!p?.hole.length) return;
  const old = ownHand(me, g.handNo);
  if (old?.shown && g.street !== "showdown") return;
  const live = g.players.filter((x) => !x.folded && x.hole.length);
  const shown =
    g.street === "showdown" && live.length > 1
      ? live
          .filter((x) => x.id !== p.id)
          .map((x) => ({
            name:
              g.ledger!.people.findLast((r) => r.seat === x.id)?.name ??
              x.nameEn,
            cards: x.hole,
          }))
      : undefined;
  const before =
    g.variant === "draw"
      ? (old?.before ?? (p.drew === null ? p.hole : undefined))
      : undefined;
  const value = JSON.stringify({ before, cards: p.hole, shown });
  if (value === JSON.stringify(old)) return;
  try {
    localStorage.setItem(ownKey(me, g.handNo), value);
  } catch {
    window.dispatchEvent(new Event("pk.storage-full"));
  }
}
