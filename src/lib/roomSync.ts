import {
  type Ledger,
  current,
  enroll,
  rebuy,
  record,
  requestExit,
} from "./ledger";
import { scheduleTurn, chargeReserve } from "./practiceRules";
import { turnId, automaticAction, leavingAction } from "./turn";
import { archive } from "./archive";
import { casinoTick, casinoAction } from "./casino";
import { rotation } from "./mixed";
import { advancePoker } from "./rounds";
import type { Card } from "./cards";
import { applyAction, buyBack, startHand, type GameState } from "./game";
import {
  occupiedSeats,
  prepareOnlineState,
  viewFromRoom,
  packRoom,
  type PackExtras,
  type RoomDoc,
  type SeatClaim,
} from "./firebaseRoom";
import {
  loadRoomKeyPair,
  openJson,
  sealJson,
  type DealerBundle,
  type SealedBlob,
} from "./roomSeal";

export async function sealRoomExtras(
  state: GameState,
  seats: Record<string, SeatClaim>,
  dealerClientId: string,
): Promise<PackExtras> {
  const sealedHands: Record<string, SealedBlob> = {};
  const hands: Record<string, Card[]> = {};
  for (const p of state.players) {
    hands[String(p.id)] = p.hole.slice();
    const pub = seats[String(p.id)]?.publicKey;
    if (pub && p.hole.length > 0) {
      sealedHands[String(p.id)] = await sealJson(p.hole, pub);
    }
  }
  const dealerSeat = Object.entries(seats).find(
    ([, claim]) => claim.clientId === dealerClientId,
  )?.[0];
  const dealerKey = dealerSeat ? seats[dealerSeat]?.publicKey : undefined;
  let dealerSealed: SealedBlob | undefined;
  if (dealerKey) {
    const bundle: DealerBundle = { deck: (state.deck ?? []).slice(), hands };
    dealerSealed = await sealJson(bundle, dealerKey);
  }
  const shown = state.players.filter((p) => !p.folded && p.hole.length > 0);
  const sealedShowdown: Record<string, SealedBlob> = {};
  if (
    state.street === "showdown" &&
    (shown.length > 1 ||
      (state.rules && shown.length === 1 && shown[0].id === state.shownSeat))
  ) {
    const reveal = Object.fromEntries(shown.map((p) => [p.id, p.hole]));
    for (const [id, claim] of Object.entries(seats)) {
      if (claim.publicKey && hands[id]?.length)
        sealedShowdown[id] = await sealJson(reveal, claim.publicKey);
    }
  }
  return { dealerClientId, sealedHands, dealerSealed, sealedShowdown };
}

async function readBook(doc: RoomDoc, seat: number) {
  const copy = doc.books?.[seat];
  if (!copy) {
    if (doc.sessionId && doc.seats[seat]?.clientId === doc.dealerClientId)
      throw Error("keys");
    return undefined;
  }
  const book = await openJson<Ledger>(
    copy,
    (await loadRoomKeyPair()).privateKey,
  );
  if (book.id !== doc.sessionId || !book.people.some((r) => r.seat === seat))
    throw Error("keys");
  return book;
}
export async function playerView(doc: RoomDoc, seat: number) {
  const own = await openOwnHole(doc, seat);
  if (own.length !== doc.public.players[seat].holeCount)
    throw new Error("keys");
  const reveal = doc.sealedShowdown?.[seat];
  const known = reveal
    ? await openJson<Record<string, Card[]>>(
        reveal,
        (await loadRoomKeyPair()).privateKey,
      )
    : {};
  const game = viewFromRoom(doc, seat, own, known);
  game.ledger = await readBook(doc, seat);
  game.events =
    game.ledger?.live ??
    game.ledger?.recent.find((h) => h.hand === game.handNo)?.events;
  return game;
}

export async function openOwnHole(
  doc: RoomDoc,
  mySeat: number,
): Promise<Card[]> {
  const blob = doc.sealedHands?.[String(mySeat)];
  if (!blob) return [];
  try {
    const keys = await loadRoomKeyPair();
    const hole = await openJson<Card[]>(blob, keys.privateKey);
    return Array.isArray(hole) ? hole : [];
  } catch {
    return [];
  }
}

export async function openDealerBundle(
  doc: RoomDoc,
  clientId: string,
): Promise<DealerBundle | null> {
  const dealerId = doc.dealerClientId ?? doc.seats?.["0"]?.clientId;
  if (!doc.dealerSealed || dealerId !== clientId) return null;
  try {
    const keys = await loadRoomKeyPair();
    const bundle = await openJson<DealerBundle>(
      doc.dealerSealed,
      keys.privateKey,
    );
    return {
      deck: Array.isArray(bundle.deck) ? bundle.deck : [],
      hands: bundle.hands ?? {},
    };
  } catch {
    return null;
  }
}

export function applyDealerBundle(
  state: GameState,
  bundle: DealerBundle | null,
): GameState {
  if (!bundle) return state;
  return {
    ...state,
    deck: (bundle.deck ?? []).slice(),
    players: state.players.map((p) => ({
      ...p,
      hole: (bundle.hands?.[String(p.id)] ?? p.hole ?? []).slice(),
    })),
  };
}

export async function packSealedRoom(
  state: GameState,
  seats: Record<string, SeatClaim>,
  rev: number,
  dealerClientId: string,
  pending: RoomDoc["pending"] = null,
): Promise<RoomDoc> {
  const extras = await sealRoomExtras(state, seats, dealerClientId);
  extras.pending = pending;
  const doc = packRoom(state, seats, rev, extras);
  const book = state.ledger;
  if (book) {
    delete doc.public.ledger;
    delete doc.public.history;
    doc.sessionId = book.id;
    doc.closing = !!book.ending;
    doc.finished = !!book.ended;
    const books: Record<string, SealedBlob> = {};
    await Promise.all(
      Object.entries(seats).map(async ([id, claim]) => {
        if (claim.publicKey && book.people.some((r) => r.seat === Number(id)))
          books[id] = await sealJson(
            {
              ...book,
              live: state.street === "showdown" ? undefined : state.events,
            },
            claim.publicKey,
          );
      }),
    );
    doc.books = books;
  }
  return doc;
}

export function bundleFromState(state: GameState): DealerBundle {
  const hands: Record<string, Card[]> = {};
  for (const p of state.players) hands[String(p.id)] = (p.hole ?? []).slice();
  return { deck: (state.deck ?? []).slice(), hands };
}

export function seatOfClient(
  seats: Record<string, SeatClaim>,
  clientId: string,
): number {
  for (const [seat, claim] of Object.entries(seats)) {
    if (claim.clientId === clientId) return Number(seat);
  }
  return -1;
}

function seatNeedsCards(state: GameState, occupied: Set<number>): boolean {
  return state.players.some(
    (p) => occupied.has(p.id) && p.stack > 0 && p.hole.length === 0,
  );
}

function seatingOutOfDate(doc: RoomDoc, occupied: Set<number>): boolean {
  return (doc.public.players ?? []).some(
    (p) => occupied.has(p.id) && p.sittingOut,
  );
}

function sealedHandMissing(
  doc: RoomDoc,
  state: GameState,
  occupied: Set<number>,
): boolean {
  return state.players.some((p) => {
    if (!occupied.has(p.id) || p.hole.length === 0) return false;
    const seat = doc.seats[String(p.id)];
    if (!seat?.publicKey) return false;
    return !doc.sealedHands?.[String(p.id)];
  });
}

function nobodyActed(state: GameState): boolean {
  return state.players.every((p) => !p.acted && p.lastAction == null);
}

export async function dealerAdvance(
  doc: RoomDoc,
  clientId: string,
  now = Date.now(),
  hostCommand?: "finish" | "return" | number | { remove: string },
): Promise<{ doc: RoomDoc; state: GameState } | null> {
  const dealerId = doc.dealerClientId ?? doc.seats["0"]?.clientId ?? clientId;
  if (dealerId !== clientId) return null;
  const bundle = await openDealerBundle(doc, clientId);
  const dealerSeat = seatOfClient(doc.seats, clientId);
  if (!bundle || dealerSeat < 0) throw new Error("keys");
  let state = viewFromRoom(doc, dealerSeat, [], bundle?.hands ?? {});
  state = applyDealerBundle(state, bundle);
  state.ledger = await readBook(doc, dealerSeat);
  state.events =
    state.ledger?.live ??
    state.ledger?.recent.find((h) => h.hand === state.handNo)?.events;
  if (state.ledger) delete state.ledger.live;
  if (state.ledger?.ended) return null;
  const seats = structuredClone(doc.seats);
  const occupied = occupiedSeats(seats);
  if (seats[dealerSeat].retired) {
    if (hostCommand === "return") {
      delete seats[dealerSeat].retired;
      state.players[dealerSeat].stack = state.rules?.stack ?? 5000;
    } else occupied.delete(dealerSeat);
  }
  const oldCount = state.ledger?.people.length;
  const legacy = !state.ledger && state.handNo > 0;
  enroll(state, now, seats, legacy);
  if (
    legacy &&
    (state.casino
      ? state.casino.phase === "settled"
      : state.street === "showdown")
  )
    state.ledger!.last = state.handNo;
  let changed =
    oldCount !== state.ledger!.people.length ||
    !!doc.pending ||
    hostCommand !== undefined;
  if (typeof hostCommand === "number" && [3, 5, 8, 12].includes(hostCommand))
    state.dealSeconds = hostCommand;
  if (hostCommand === "finish") requestExit(state, dealerSeat, true, now);
  if (
    typeof hostCommand === "object" &&
    state.rules &&
    state.street === "showdown" &&
    !state.casino
  ) {
    const row = state.ledger!.people.find(
      (r) => r.id === hostCommand.remove && !r.left && r.seat !== dealerSeat,
    );
    if (row) requestExit(state, row.seat, false, now);
  }
  const pending = doc.pending;
  if (
    pending?.kind === "leave" &&
    occupied.has(pending.seat) &&
    pending.participant === current(state.ledger, pending.seat)?.id &&
    (!pending.turn || pending.turn === turnId(state))
  ) {
    if (pending.immediate && !state.casino)
      current(state.ledger, pending.seat)!.autoLeave = true;
    requestExit(state, pending.seat, false, now);
  }
  state = prepareOnlineState(state, occupied);
  async function publish(next: GameState) {
    record(next, now);
    const ledger = next.ledger!;
    const receipts = { ...doc.receipts };
    if (!ledger.ended)
      for (const r of ledger.people) {
        const claim = seats[r.seat];
        if (
          !r.left ||
          !claim ||
          current(ledger, r.seat) ||
          claim.retired ||
          receipts[r.id]
        )
          continue;
        if (claim.publicKey)
          receipts[r.id] = await sealJson(ledger, claim.publicKey);
        if (r.seat === dealerSeat) claim.retired = true;
        else delete seats[r.seat];
        next.players[r.seat].stack = next.rules?.stack ?? 5000;
        next.players[r.seat].sittingOut = true;
      }
    if (ledger.recent.length > 24) {
      try {
        await archive(ledger, seats);
      } catch {
        /* Keep the complete tail if the deployment disallows separate pages. */
      }
    }
    const packed = await packSealedRoom(next, seats, doc.rev + 1, dealerId);
    packed.receipts = receipts;
    packed.chat = doc.chat;
    return { doc: packed, state: next };
  }
  if (state.ledger?.ended) return publish(state);
  if (state.casino) {
    const action = doc.pending;
    const next =
      action?.kind === "casino" &&
      occupied.has(action.seat) &&
      !current(state.ledger, action.seat)?.left &&
      (action.move.type !== "bet" ||
        (!state.ledger?.ending && !current(state.ledger, action.seat)?.leaving))
        ? casinoAction(
            state,
            action.seat,
            action.move,
            action.serial,
            action.submitted ?? now,
          )
        : changed
          ? state
          : casinoTick(state, now);
    if (action?.kind === "casino" && action.move.type === "refill")
      rebuy(next, action.seat, state.players[action.seat].stack, now);
    if (!changed && next === state && !seatingOutOfDate(doc, occupied))
      return null;
    return publish(next);
  }
  const connected = new Set(
    [...occupied].filter(
      (i) =>
        i === dealerSeat ||
        doc.seats[i].seen === undefined ||
        now - doc.seats[i].seen! < (state.rules?.disconnect ?? 25) * 1000,
    ),
  );

  const priorTurn = turnId(state);
  const expired =
    state.rules?.turn &&
    state.toAct !== null &&
    state.deadline &&
    now >= state.deadline;
  const actor = state.toAct,
    previousDeadline = state.deadline;
  if (expired && actor !== null) {
    chargeReserve(state, now);
    state = applyAction(
      state,
      actor,
      automaticAction(state),
      Math.random,
      "timeout",
    );
    changed = true;
  }
  if (doc.pending) {
    if (!occupied.has(doc.pending.seat)) throw new Error("conflict");
    if (doc.pending.kind === "pause" && doc.pending.seat === dealerSeat) {
      state.paused = doc.pending.value;
      if (state.street === "showdown") delete state.deadline;
    } else if (doc.pending.kind === "away") {
      const away = new Set(state.away);
      if (doc.pending.value) away.add(doc.pending.seat);
      else away.delete(doc.pending.seat);
      state.away = [...away];
    } else if (
      doc.pending.kind === "show" &&
      state.rules &&
      state.street === "showdown" &&
      doc.pending.turn === turnId(state) &&
      state.winners.includes(doc.pending.seat) &&
      state.players.filter((p) => !p.folded && p.hole.length).length === 1
    ) {
      state.shownSeat = doc.pending.seat;
    } else if (doc.pending.kind === "buyBack") {
      const previous = state.players[doc.pending.seat].stack;
      state = buyBack(state, doc.pending.seat);
      rebuy(state, doc.pending.seat, previous, now);
    } else if (doc.pending.kind === "action") {
      if (
        !expired &&
        (doc.pending.turn === turnId(state) ||
          (!state.rules && !doc.pending.turn))
      ) {
        const next = applyAction(state, doc.pending.seat, doc.pending.action);
        if (next !== state) {
          chargeReserve(state, now);
          next.reserve = state.reserve;
          state = next;
        }
      }
    }
    changed = true;
  } else if (
    state.toAct !== null &&
    current(state.ledger, state.toAct)?.autoLeave
  ) {
    state = applyAction(
      state,
      state.toAct,
      leavingAction(state),
      Math.random,
      "leave",
    );
    changed = true;
  } else if (state.toAct !== null && !connected.has(state.toAct)) {
    state = applyAction(
      state,
      state.toAct,
      automaticAction(state),
      Math.random,
      "disconnect",
    );
    changed = true;
  } else if (
    !state.paused &&
    connected.size >= 2 &&
    seatNeedsCards(state, occupied) &&
    state.players.filter((p) => !p.sittingOut && p.stack > 0).length >= 2 &&
    ((state.street === "showdown" && !state.winners.length) ||
      (state.street === "predraw" &&
        nobodyActed(state) &&
        state.players.filter((p) => p.hole.length).length < 2))
  ) {
    // Restore blinds if recovering an incomplete initial deal.
    if (state.street === "predraw")
      for (const player of state.players) player.stack += player.committed;
    state = prepareOnlineState(state, connected);
    if (state.mix && !state.handNo)
      state.mix = rotation(
        state.mix,
        state.variant,
        state.players.filter((p) => !p.sittingOut && p.stack).length,
      );
    if (state.street === "predraw")
      state.handNo = Math.max(state.ledger!.last, state.handNo - 1);
    state = startHand(state);
    changed = true;
  } else if (
    (state.street !== "showdown" &&
      seatingOutOfDate(
        doc,
        new Set([...occupied].filter((i) => !state.away?.includes(i))),
      )) ||
    sealedHandMissing(doc, state, occupied)
  ) {
    changed = true;
  }
  if (
    actor !== null &&
    previousDeadline &&
    state.rules?.turn &&
    turnId(state) !== priorTurn
  )
    delete state.deadline;
  if (state.street !== "showdown") {
    // Keep skipped seats out of the hand even when their heartbeat resumes.
    for (const p of state.players)
      if (!p.hole.length && state.away?.includes(p.id)) p.sittingOut = true;
  }
  if (state.street === "showdown") {
    record(state, now);
    if (state.ledger?.ended) return publish(state);
    for (const id of connected)
      if (!current(state.ledger, id)) connected.delete(id);
    const ready = prepareOnlineState(state, connected);
    const next = advancePoker(
      ready,
      doc.pending ? Math.min(now, (ready.deadline ?? Infinity) - 1) : now,
      false,
    );
    if (
      next !== ready ||
      ready.players.some(
        (p, i) => p.sittingOut !== doc.public.players[i].sittingOut,
      )
    ) {
      state = next;
      changed = true;
    }
  }
  if (
    state.rules?.turn &&
    state.toAct !== null &&
    (!state.deadline || turnId(state) !== priorTurn)
  ) {
    scheduleTurn(state, now);
    changed = true;
  }
  if (!changed) return null;
  return publish(state);
}
