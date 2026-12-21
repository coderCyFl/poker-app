import type { SeatClaim } from "./firebaseRoom";
import type { Ledger, Settlement } from "./ledger";
import { firebaseDatabaseUrl } from "./room";
import { loadRoomKeyPair, openJson, sealJson } from "./roomSeal";

type Page = { session: string; previous?: string; rows: Settlement[] };
function url(key: string) {
  if (!/^[a-f0-9-]{36}$/.test(key)) throw Error("invalid page");
  return firebaseDatabaseUrl() + "/rooms/pk-" + key + ".json";
}
// Write an immutable encrypted page first. Only the successful room CAS
// publishes its reference. An interrupted upload leaves the live tail intact.
export async function archive(l: Ledger, seats: Record<string, SeatClaim>) {
  if (l.recent.length <= 24) return;
  const page: Page = {
    session: l.id,
    previous: l.page,
    rows: l.recent.slice(0, 20),
  };
  const key = crypto.randomUUID();
  const copies = Object.fromEntries(
    await Promise.all(
      Object.values(seats)
        .filter((c) => c.publicKey)
        .map(async (c) => {
          const row = l.people.findLast((r) => seats[r.seat] === c)!;
          return [row.id, await sealJson(page, c.publicKey!)];
        }),
    ),
  );
  const res = await fetch(url(key), {
    method: "PUT",
    headers: { "If-Match": "null_etag", "Content-Type": "application/json" },
    body: JSON.stringify(copies),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw Error("offline");
  l.page = key;
  l.recent = l.recent.slice(20);
}
export async function older(key: string, session: string, me: string) {
  if (!/^[a-f0-9-]{36}$/.test(me)) throw Error("invalid participant");
  const res = await fetch(url(key).replace(".json", "/" + me + ".json"), {
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw Error("offline");
  const page = await openJson<Page>(
    await res.json(),
    (await loadRoomKeyPair()).privateKey,
  );
  if (page.session !== session) throw Error("keys");
  return page;
}
