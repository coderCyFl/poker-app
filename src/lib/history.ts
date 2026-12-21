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
    if (k.startsWith("pk.result.") || k.startsWith("pk.page.") || k === key)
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
      JSON.stringify({ ...s, ledger: { ...l, recent: [] } }),
    );
    if (!ids.includes(s.me))
      localStorage.setItem(key, JSON.stringify([s.me, ...ids]));
  } catch {
    window.dispatchEvent(new Event("pk.storage-full"));
  }
}
