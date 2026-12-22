import { configureRoom, type PracticeRules } from "@/lib/practiceRules";
import { usePrefs } from "./ThemeProvider";
import { enroll, current as member, type Ledger } from "@/lib/ledger";
import { openJson } from "@/lib/roomSeal";
import { saveHistory } from "@/lib/history";
import { useEffect, useRef, useState } from "react";
import { makeRoomCode } from "@/lib/room";
import { createTable } from "@/lib/rounds";
import { type GameState } from "@/lib/game";
import {
  claimSeat,
  viewFromRoom,
  fetchRoom,
  withPending,
  writeRoom,
  sameTurn,
  type PendingAction,
  type Snapshot,
} from "@/lib/firebaseRoom";
import { appendChat, readChat, type ChatMessage } from "@/lib/roomChat";
import type { Mode, Mix } from "@/lib/mixed";
import { dealerAdvance, packSealedRoom, playerView } from "@/lib/roomSync";
import { loadRoomKeyPair } from "@/lib/roomSeal";

type Session = {
  messages: ChatMessage[];
  code: string;
  seat: number;
  id: string;
  game: GameState;
  pending: boolean;
  me?: string;
  seen: Record<string, number>;
  detached?: boolean;
};
export type RoomError = "missing" | "full" | "offline" | "conflict" | "keys";
function message(error: unknown): RoomError {
  if (error instanceof Error)
    switch (error.message) {
      case "full":
      case "missing":
      case "keys":
      case "conflict":
        return error.message;
    }
  return "offline";
}

const heartbeats = (doc: Snapshot["doc"]) =>
  Object.fromEntries(
    Object.entries(doc.seats).map(([key, c]) => [key, c.seen ?? Date.now()]),
  );
async function exitSnapshot(doc: Snapshot["doc"], me: string) {
  const copy = doc.receipts?.[me];
  if (!copy) return;
  const ledger = await openJson<Ledger>(
    copy,
    (await loadRoomKeyPair()).privateKey,
  );
  const row = ledger.people.find((r) => r.id === me);
  if (!row?.left || ledger.id !== doc.sessionId) throw Error("keys");
  saveHistory({ me, ledger, at: row.left, paused: false, pending: false });
  return ledger;
}
export function useRoom() {
  const { p } = usePrefs();
  const profile = { nickname: p.nickname, avatar: p.avatar };

  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<RoomError | null>(null);
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0);
  const messages = useRef<ChatMessage[]>([]);
  const snapshot = useRef<Snapshot | null>(null);
  const locked = useRef(false);
  const wake = useRef(() => {});
  const code = session?.code,
    id = session?.id,
    seat = session?.seat;

  async function enter(
    requested?: string,
    variant: Mode = "draw",
    mix?: Mix,
    options?: PracticeRules,
  ) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      const id = localStorage.getItem("poker-client-id") || crypto.randomUUID();
      localStorage.setItem("poker-client-id", id);
      const { publicKey } = await loadRoomKeyPair();
      const code = requested || makeRoomCode();
      let seat = 0;
      if (!requested) {
        const initial = createTable(variant, true, mix);
        if (options) configureRoom(initial, options);
        initial.dealSeconds = p.delay;
        const claims = { 0: { clientId: id, publicKey, ...profile } };
        enroll(initial, initial.startedAt, claims);
        const doc = await packSealedRoom(initial, claims, 1, id);
        await writeRoom(code, doc, "null_etag");
      } else {
        for (let attempt = 0; ; attempt++) {
          const { doc, etag } = await fetchRoom(code);
          const previous = localStorage.getItem("pk.member." + code);
          if (
            previous &&
            doc.receipts?.[previous] &&
            doc.seats[0]?.clientId !== id
          ) {
            const ledger = await exitSnapshot(doc, previous);
            if (ledger) {
              const seat = ledger.people.find((r) => r.id === previous)!.seat;
              const game = viewFromRoom(doc, seat);
              game.ledger = ledger;
              setSession({
                code,
                seat,
                id,
                me: previous,
                game,
                seen: {},
                messages: [],
                pending: false,
                detached: true,
              });
              return true;
            }
          }
          if (
            (doc.finished || doc.closing) &&
            !Object.values(doc.seats).some((c) => c.clientId === id)
          )
            throw Error("missing");
          const claimed = claimSeat(
            doc.seats,
            id,
            publicKey,
            doc.public.rules?.seats ?? 6,
          );
          seat = claimed.seat;
          if (seat < 0) throw new Error("full");
          if (doc.seats[seat]?.publicKey) {
            if (doc.seats[seat].publicKey?.n !== publicKey.n)
              throw new Error("keys");
          }
          try {
            const seats = {
              ...claimed.seats,
              [seat]: {
                ...profile,
                ...claimed.seats[seat],
                seen: { ".sv": "timestamp" } as unknown as number,
              },
            };
            await writeRoom(code, { ...doc, seats, rev: doc.rev + 1 }, etag);
            break;
          } catch (e) {
            if (message(e) !== "conflict" || attempt >= 3) throw e;
          }
        }
      }
      const current = await fetchRoom(code);
      const game = await playerView(current.doc, seat);
      messages.current = await readChat(current.doc, seat);
      snapshot.current = current;
      localStorage.setItem("pk.resume", code);
      const me =
        member(game.ledger, seat)?.id ??
        (current.doc.finished || current.doc.seats[seat]?.retired
          ? game.ledger?.people.findLast((r) => r.seat === seat)?.id
          : undefined);
      if (me) localStorage.setItem("pk.member." + code, me);
      setSession({
        me,
        seen: heartbeats(current.doc),
        messages: messages.current,
        code,
        id,
        seat,
        game,
        pending: !!current.doc.pending,
      });
      history.replaceState(null, "", "?room=" + code);
      return true;
    } catch (e) {
      setError(message(e));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const detached = session?.detached;
  useEffect(() => {
    if (detached) return;
    if (!code || !id || seat === undefined) return;
    let stopped = false,
      timer = 0,
      running = false,
      checked = "",
      beat = 0,
      clockOffset = 0;
    async function tick(room: string, client: string, index: number) {
      if (stopped || running) return;
      running = true;
      let delay = 550;
      try {
        if (locked.current) return;
        const before = snapshot.current;
        const next = await fetchRoom(room);
        if (stopped || locked.current || before !== snapshot.current) return;
        const { doc, etag } = next;
        if (doc.seats[index]?.clientId !== client) {
          const me = localStorage.getItem("pk.member." + room);
          const ledger = me && (await exitSnapshot(doc, me));
          if (!ledger) throw Error("keys");
          if (stopped) return;
          stopped = true;
          snapshot.current = null;
          setSession(
            (s) =>
              s && {
                ...s,
                me: me!,
                game: { ...s.game, ledger },
                pending: false,
                detached: true,
              },
          );
          return;
        }
        if (before && doc.rev < before.doc.rev) throw new Error("conflict");
        if (before?.etag !== etag) {
          const game = await playerView(doc, index);
          const chat = await readChat(doc, index, messages.current);
          if (stopped || locked.current || before !== snapshot.current) return;
          snapshot.current = next;
          messages.current = chat;
          const me =
            member(game.ledger, index)?.id ??
            game.ledger?.people.findLast((r) => r.seat === index)?.id;
          if (me) localStorage.setItem("pk.member." + room, me);
          setSession({
            me,
            seen: heartbeats(doc),
            messages: chat,
            code: room,
            id: client,
            seat: index,
            game,
            pending: !!doc.pending,
          });
        }
        setError(null);
        const now = Date.now() + clockOffset;
        if (doc.finished) {
          stopped = true;
          return;
        }
        const host = (doc.dealerClientId ?? doc.seats[0]?.clientId) === client;
        // Firebase resolves the timestamp in the conditional PUT response. Measure
        // clock skew once per heartbeat, including after a reconnect.
        if (Date.now() >= beat && !doc.pending) {
          const sent = Date.now();
          const seats = {
            ...doc.seats,
            [index]: {
              ...doc.seats[index],
              seen: { ".sv": "timestamp" } as unknown as number,
            },
          };
          const response = await writeRoom(
            room,
            { ...doc, seats, rev: doc.rev + 1 },
            etag,
          );
          const stamp = (await response.json()).seats[index].seen;
          if (stopped) return;
          clockOffset = Math.round(stamp - (sent + Date.now()) / 2);
          setOffset(clockOffset);
          beat = sent + 8000 + index * 230;
          delay = 0;
          return;
        }
        const expired = doc.public.deadline && now >= doc.public.deadline;
        const actor = doc.public.toAct;
        const stale =
          actor !== null &&
          now - (doc.seats[actor]?.seen ?? now) >
            (doc.public.rules?.disconnect ?? 25) * 1000;
        if ((checked !== etag || expired || stale) && host) {
          const advanced = await dealerAdvance(doc, client, now);
          if (!advanced) checked = etag;
          if (
            advanced &&
            !stopped &&
            !locked.current &&
            snapshot.current?.etag === etag
          ) {
            await writeRoom(room, advanced.doc, etag);
            delay = 0;
          }
        }
      } catch (e) {
        if (!stopped) {
          setError(message(e));
          delay = message(e) === "conflict" ? 100 : 1900;
        }
      } finally {
        running = false;
        if (!stopped) timer = window.setTimeout(run, delay);
      }
    }
    const run = () => {
      clearTimeout(timer);
      void tick(code, id, seat);
    };
    wake.current = run;
    run();
    window.addEventListener("online", run);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", run);
    };
  }, [code, id, seat, detached]);

  async function submit(action: PendingAction) {
    const base = snapshot.current;
    if (
      !code ||
      !base ||
      base.doc.pending ||
      locked.current ||
      action.seat !== seat ||
      base.doc.seats[seat]?.clientId !== id
    )
      return;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      if (action.kind === "casino")
        action = {
          ...action,
          submitted: { ".sv": "timestamp" } as unknown as number,
        };
      // Never replay a decision into a new turn.
      let current = base;
      for (let attempt = 0; ; attempt++) {
        try {
          await writeRoom(
            code,
            withPending(current.doc, action, current.doc.rev + 1),
            current.etag,
          );
          break;
        } catch (e) {
          if (message(e) !== "conflict" || attempt >= 4) throw e;
          current = await fetchRoom(code);
          // Another seat may have placed a bet since the last poll. Only
          // rebase an unfilled ticket in the very same open betting window.
          if (action.kind === "casino" && action.move.type === "bet") {
            for (let retry = 0; current.doc.pending && retry < 6; retry++) {
              await new Promise((resolve) => setTimeout(resolve, 250));
              current = await fetchRoom(code);
            }
            const round = current.doc.public;
            if (
              current.doc.pending ||
              current.doc.seats[action.seat]?.clientId !== id ||
              round.handNo !== base.doc.public.handNo ||
              round.deadline !== base.doc.public.deadline ||
              round.casino?.phase !== "betting" ||
              round.casino.bets.some((t) => t.seat === action.seat)
            )
              throw e;
            action = { ...action, serial: round.casino.serial };
          } else if (!sameTurn(base.doc, current.doc)) throw e;
        }
      }
      setSession((s) => s && { ...s, pending: true });
      return true;
    } catch (e) {
      setError(message(e));
    } finally {
      snapshot.current = null;
      locked.current = false;
      setBusy(false);
      wake.current();
    }
  }
  async function hostCommand(
    command: "finish" | "return" | number | { remove: string },
  ) {
    const base = snapshot.current;
    if (
      !base ||
      !id ||
      !code ||
      seat !== 0 ||
      locked.current ||
      base.doc.pending
    )
      return;
    locked.current = true;
    setBusy(true);
    try {
      const advanced = await dealerAdvance(
        base.doc,
        id,
        Date.now() + offset,
        command,
      );
      if (advanced) await writeRoom(code, advanced.doc, base.etag);
    } catch (e) {
      setError(message(e));
    } finally {
      locked.current = false;
      setBusy(false);
      wake.current();
    }
  }
  async function send(text: string) {
    if (!code || seat === undefined || !id) return false;
    const key = crypto.randomUUID();
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { doc, etag } = await fetchRoom(code);
        if (doc.seats[seat]?.clientId !== id) return false;
        if (!doc.chat?.some((m) => m.id === key))
          await writeRoom(code, await appendChat(doc, seat, text, key), etag);
        wake.current();
        return true;
      } catch (e) {
        if (message(e) !== "conflict") return false;
      }
    }
    return false;
  }
  function leave() {
    if (locked.current) return;
    const base = snapshot.current;
    if (
      base &&
      code &&
      seat !== undefined &&
      base.doc.seats[seat]?.clientId === id &&
      !base.doc.finished
    ) {
      const { doc, etag } = base;
      const seats = { ...doc.seats, [seat]: { ...doc.seats[seat], seen: 0 } };
      void writeRoom(code, { ...doc, seats, rev: doc.rev + 1 }, etag).catch(
        () => {},
      );
    }
    if (session?.detached) localStorage.removeItem("pk.member." + session.code);
    snapshot.current = null;
    setSession(null);
    setError(null);
    history.replaceState(null, "", location.pathname);
  }
  return {
    offset,
    session,
    busy,
    error,
    enter,
    leave,
    submit,
    hostCommand,
    send,
    clearError: () => setError(null),
  };
}
