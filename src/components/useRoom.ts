import { useEffect, useRef, useState } from "react";
import { makeRoomCode } from "@/lib/room";
import { createTable } from "@/lib/rounds";
import { type GameState } from "@/lib/game";
import {
  claimSeat,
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

export function useRoom() {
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

  async function enter(requested?: string, variant: Mode = "draw", mix?: Mix) {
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
        const doc = await packSealedRoom(
          initial,
          { "0": { clientId: id, publicKey } },
          1,
          id,
        );
        await writeRoom(code, doc, "null_etag");
      } else {
        for (let attempt = 0; ; attempt++) {
          const { doc, etag } = await fetchRoom(code);
          const claimed = claimSeat(doc.seats, id, publicKey);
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
      setSession({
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

  useEffect(() => {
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
        if (doc.seats[index]?.clientId !== client) throw new Error("keys");
        if (before && doc.rev < before.doc.rev) throw new Error("conflict");
        if (before?.etag !== etag) {
          const game = await playerView(doc, index);
          const chat = await readChat(doc, index, messages.current);
          if (stopped || locked.current || before !== snapshot.current) return;
          snapshot.current = next;
          messages.current = chat;
          setSession({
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
          actor !== null && now - (doc.seats[actor]?.seen ?? now) > 25000;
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
  }, [code, id, seat]);

  async function submit(action: PendingAction) {
    const base = snapshot.current;
    if (!code || !base || base.doc.pending || locked.current) return;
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
    } catch (e) {
      setError(message(e));
    } finally {
      snapshot.current = null;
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
    send,
    clearError: () => setError(null),
  };
}
