"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { chooseBotAction } from "@/lib/bots";
import {
  BB,
  GameState,
  applyAction,
  createInitialState,
  formatChips,
  handLabel,
  minRaiseTo,
  potTotal,
  startHand,
  toCallAmount,
  type HeroAction,
} from "@/lib/game";
import { Lang, t } from "@/lib/i18n";
import {
  claimSeat,
  dealtHoleCount,
  fetchRoom,
  occupiedSeats,
  prepareOnlineState,
  viewFromRoom,
  withPending,
  writeRoom,
  type PendingAction,
  type RoomDoc,
  type SeatClaim,
  type SyncStatus,
} from "@/lib/firebaseRoom";
import { loadRoomKeyPair, type DealerBundle } from "@/lib/roomSeal";
import {
  applyDealerBundle,
  bundleFromState,
  openDealerBundle,
  openOwnHole,
  packSealedRoom,
} from "@/lib/roomSync";
import { makeRoomCode, normalizeRoomCode, roomLink } from "@/lib/room";
import { PlayingCard } from "./PlayingCard";


function seatName(state: GameState, id: number, lang: Lang): string {
  const p = state.players[id];
  return lang === "zh" ? p.nameZh : p.nameEn;
}

export function PokerApp() {
  const [game, setGame] = useState<GameState>(() => createInitialState());
  const [lang, setLang] = useState<Lang>("en");
  const [selected, setSelected] = useState<number[]>([]);
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [tourney, setTourney] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const [roomCode, setRoomCode] = useState("");
  const [joinDraft, setJoinDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const [levelLeft, setLevelLeft] = useState(76);
  const [mySeat, setMySeat] = useState(0);
  const [onlineCode, setOnlineCode] = useState("");
  const [syncStatus, setSyncStatus] = useState<SyncStatus | "idle">("idle");
  const clientId = useSyncExternalStore(subscribeNoop, readClientId, () => "server");
  const remoteDocRef = useRef<RoomDoc | null>(null);
  const dealerBundleRef = useRef<DealerBundle | null>(null);
  const roomRevRef = useRef(0);
  const mySeatRef = useRef(0);
  const clientIdRef = useRef(clientId);
  const urlRoom = useSyncExternalStore(subscribeNoop, readUrlRoom, () => "");

  useEffect(() => {
    clientIdRef.current = clientId;
    mySeatRef.current = mySeat;
  }, [clientId, mySeat]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setLevelLeft((s) => (s <= 0 ? 8 * 60 : s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!game || game.toAct === null) return;
    const actor = game.players[game.toAct];
    if (onlineCode || actor.isHero || actor.sittingOut) return;
    const timer = window.setTimeout(() => {
      setGame((prev) => {
        if (!prev || prev.toAct === null) return prev;
        const seat = prev.toAct;
        if (prev.players[seat].isHero) return prev;
        return applyAction(prev, seat, chooseBotAction(prev, seat));
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [game, onlineCode]);


  useEffect(() => {
    if (!onlineCode) return;
    let stop = false;
    const tick = async () => {
      const fetched = await fetchRoom(onlineCode);
      if (stop) return;
      if (fetched.status !== "connected" || !fetched.doc) {
        setSyncStatus(fetched.status);
        return;
      }
      setSyncStatus("connected");
      let doc = fetched.doc;
      const me = clientIdRef.current;
      if (doc.dealerClientId === me) {
        const advanced = await dealerAdvance(doc, me);
        if (stop) return;
        if (advanced) {
          const status = await writeRoom(onlineCode, advanced.doc);
          if (stop) return;
          setSyncStatus(status);
          if (status === "connected") doc = advanced.doc;
        }
      }
      remoteDocRef.current = doc;
      const seat = mySeatRef.current;
      const own = await openOwnHole(doc, seat);
      const bundle = await openDealerBundle(doc, me);
      if (bundle) dealerBundleRef.current = bundle;
      if (stop) return;
      if ((doc.rev ?? 0) <= roomRevRef.current) return;
      roomRevRef.current = doc.rev ?? 0;
      let view = viewFromRoom(doc, seat, own, bundle?.hands ?? {});
      view = applyDealerBundle(view, bundle);
      setGame(view);
    };
    const id = window.setInterval(() => { void tick(); }, 1200);
    void tick();
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [onlineCode]);

  const hero = game?.players[mySeat];
  const heroTurn = !!game && game.toAct === mySeat;
  const betting = game?.street === "predraw" || game?.street === "postdraw";
  const drawing = game?.street === "draw";
  const showdown = game?.street === "showdown";

  const callAmt = game ? toCallAmount(game, mySeat) : 0;

  const raiseOptions = useMemo(() => {
    if (!game || !hero) return [];
    const minTo = minRaiseTo(game);
    const maxTo = hero.bet + hero.stack;
    const presets = [minTo, BB * 2, BB * 3, Math.round(potTotal(game) * 0.75)];
    const uniq = [...new Set(presets.map((n) => Math.min(Math.max(n, minTo), maxTo)))]
      .filter((n) => n > hero.bet)
      .sort((a, b) => a - b);
    if (maxTo > hero.bet && !uniq.includes(maxTo)) uniq.push(maxTo);
    return uniq.slice(0, 4);
  }, [game, hero]);

  if (!game || !hero) {
    return <div className="stage"><div className="phone" /></div>;
  }

  const act = (action: HeroAction) => {
    if (onlineCode) {
      void submitOnlineAction({ kind: "action", seat: mySeat, action });
      return;
    }
    setGame((prev) => {
      if (!prev) return prev;
      return applyAction(prev, mySeat, action);
    });
  };

  const submitOnlineAction = async (pending: PendingAction) => {
    const doc = remoteDocRef.current;
    if (!doc || !onlineCode) return;
    const dealerId = doc.dealerClientId ?? clientId;
    if (dealerId === clientId) {
      const advanced = await dealerAdvance({ ...doc, pending }, clientId);
      if (!advanced) return;
      const status = await writeRoom(onlineCode, advanced.doc);
      setSyncStatus(status);
      if (status !== "connected") return;
      remoteDocRef.current = advanced.doc;
      roomRevRef.current = advanced.doc.rev;
      dealerBundleRef.current = bundleFromState(advanced.state);
      setGame(advanced.state);
      return;
    }
    const rev = (doc.rev ?? 0) + 1;
    const queued = withPending(doc, pending, rev);
    const status = await writeRoom(onlineCode, queued);
    setSyncStatus(status);
    if (status === "connected") {
      remoteDocRef.current = queued;
      roomRevRef.current = rev;
    }
  };

  const createRoom = async () => {
    const keys = await loadRoomKeyPair();
    const code = makeRoomCode();
    const seats = { "0": { clientId, publicKey: keys.publicKey } };
    let next = prepareOnlineState(game, new Set([0]));
    next = startHand(next);
    const doc = await packSealedRoom(next, seats, 1, clientId, null);
    const status = await writeRoom(code, doc);
    setRoomCode(code);
    setJoinDraft(code);
    setCopied(false);
    setSyncStatus(status);
    if (status === "connected") {
      setOnlineCode(code);
      setMySeat(0);
      mySeatRef.current = 0;
      roomRevRef.current = 1;
      remoteDocRef.current = doc;
      dealerBundleRef.current = bundleFromState(next);
      setGame(viewFromRoom(doc, 0, next.players[0]?.hole ?? [], bundleFromState(next).hands));
    }
  };

  const joinRoom = async (raw: string) => {
    const code = normalizeRoomCode(raw);
    if (code.length !== 6) return;
    const fetched = await fetchRoom(code);
    setRoomCode(code);
    setJoinDraft(code);
    setCopied(false);
    if (fetched.status !== "connected" || !fetched.doc) {
      setSyncStatus(fetched.status);
      return;
    }
    const keys = await loadRoomKeyPair();
    const claimed = claimSeat(fetched.doc.seats ?? {}, clientId, keys.publicKey);
    const rev = (fetched.doc.rev ?? 0) + 1;
    const joined: RoomDoc = {
      ...fetched.doc,
      rev,
      seats: claimed.seats,
      dealerClientId: fetched.doc.dealerClientId ?? Object.values(fetched.doc.seats)[0]?.clientId,
    };
    const status = await writeRoom(code, joined);
    setSyncStatus(status);
    if (status === "connected") {
      setOnlineCode(code);
      setMySeat(claimed.seat);
      mySeatRef.current = claimed.seat;
      roomRevRef.current = rev;
      remoteDocRef.current = joined;
      const own = await openOwnHole(joined, claimed.seat);
      setGame(viewFromRoom(joined, claimed.seat, own));
    }
  };

  const drawLabel =
    game.street === "postdraw" || game.street === "showdown"
      ? t(lang, "drawsLeft0")
      : t(lang, "drawLeft");

  const centerBanner =
    showdown && game.winnerTextEn
      ? lang === "zh"
        ? game.winnerTextZh
        : game.winnerTextEn
      : drawLabel;

  return (
    <div className="stage">
      <div className="phone">
        <div className="topbar">
          <button className="icon-btn" type="button" aria-label="back">←</button>
          <div className="top-actions">
            <button className="icon-btn room-entry" type="button" onClick={() => setRoomOpen(true)}>{t(lang, "room")}</button>
            <button className="icon-btn" type="button" aria-label={t(lang, "tournament")} onClick={() => setTourney(true)}>⋯</button>
          </div>
        </div>
        <button className="lang-btn" type="button" onClick={() => setLang(lang === "en" ? "zh" : "en")}>
          {t(lang, "lang")}
        </button>

        <div className="table-wrap">
          <div className="oval" />
          <div className="center-logo">POKER</div>

          <div className="pot-stack">
            <div className="pot-pill">
              <span className="chip-dot" />
              {formatChips(game.pot > 0 ? game.pot : potTotal(game))}
            </div>
            <div className="pot-total">
              {t(lang, "total")} {formatChips(potTotal(game))}
            </div>
          </div>

          <div className="draw-pill">{centerBanner}</div>

          <div className="table-meta">
            {t(lang, "tableName")} #{game.handNo}
            <br />
            Lvl 1 - 50 / 100 (25)
            <br />
            1 / 103
          </div>

          {game.players.map((p) => {
            if (p.id === mySeat) return null;
            return (
              <div key={p.id} className={`seat seat-${visualSeat(p.id, mySeat)} ${game.toAct === p.id ? "seat-active" : ""}`}>
                <div className="avatar">
                  {!p.sittingOut && p.hole.length > 0 && !p.folded ? (
                    <div className="backs">
                      {p.hole.map((card, i) => {
                        const reveal = showdown;
                        const rot = (i - 2) * 8;
                        const x = (i - 2) * 12;
                        return (
                          <span key={i} className="fan" style={{ left: `calc(50% + ${x}px)`, transform: `translateX(-50%) rotate(${rot}deg)` }}>
                            <PlayingCard card={card} faceDown={!reveal} size="sm" />
                          </span>
                        );
                      })}
                    </div>
                  ) : p.sittingOut ? (
                    <div className="backs">
                      {[0, 1, 2, 3, 4].map((i) => {
                        const rot = (i - 2) * 8;
                        const x = (i - 2) * 12;
                        return (
                          <span key={i} className="fan" style={{ left: `calc(50% + ${x}px)`, transform: `translateX(-50%) rotate(${rot}deg)` }}>
                            <PlayingCard faceDown size="sm" />
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                  <span>{seatName(game, p.id, lang).slice(0, 1)}</span>
                </div>
                <div className="nameplate">
                  {p.sittingOut ? <div className="sitout">{t(lang, "sittingOut")}</div> : null}
                  <div className="pname">{seatName(game, p.id, lang)}</div>
                  <div className="pstack">{formatChips(p.stack)}</div>
                  {game.dealer === p.id ? <div className="badge badge-d">D</div> : null}
                  {p.drew !== null && p.drew > 0 ? <div className="badge" style={{ right: -8, bottom: -6, background: "#1d4ed8", color: "white" }}>{p.drew}</div> : null}
                </div>
              </div>
            );
          })}

          {game.players.map((p) =>
            p.bet > 0 ? (
              <div key={`bet-${p.id}`} className={`bet-chip bet-${visualSeat(p.id, mySeat)}`}>
                <span className="chip-dot" />
                {formatChips(p.bet)}
              </div>
            ) : null,
          )}
        </div>

        <div className="strength">
          <div className="clock">15</div>
          <div>{hero.hole.length === 5 ? handLabel(hero.hole, lang === "zh") : ""}</div>
        </div>
        <div className="side-icon" aria-hidden />

        <div className="hero-cards">
          {hero.hole.map((card, i) => {
            const rot = (i - 2) * 7;
            const x = (i - 2) * 36;
            const y = Math.abs(i - 2) * 6;
            const canPick = drawing && heroTurn;
            return (
              <span
                key={`${card.rank}${card.suit}-${i}`}
                className="fan"
                style={{
                  transform: `translateX(calc(-50% + ${x}px)) translateY(${y}px) rotate(${rot}deg)`,
                  zIndex: i + 1,
                }}
              >
                <PlayingCard
                  card={card}
                  size="lg"
                  selected={selected.includes(i)}
                  dimmed={hero.folded}
                  onClick={
                    canPick
                      ? () =>
                          setSelected((prev) =>
                            prev.includes(i) ? prev.filter((n) => n !== i) : [...prev, i],
                          )
                      : undefined
                  }
                />
              </span>
            );
          })}
          {hero.drew !== null && hero.drew > 0 ? (
            <span className="badge" style={{ right: 18, bottom: 8, background: "#1d4ed8", color: "#fff" }}>{hero.drew}</span>
          ) : null}
        </div>

        <div className="hero-plate">
          <div className="pname">{seatName(game, mySeat, lang)}</div>
          <div className="pstack">{formatChips(hero.stack)}</div>
          <div className="bar" />
          {game.dealer === mySeat ? <div className="badge badge-d">D</div> : null}
        </div>

        {renderActions()}

        {raiseOpen && heroTurn && betting ? (
          <div className="raise-sheet">
            {raiseOptions.map((amount) => (
              <button
                key={amount}
                type="button"
                onClick={() => {
                  act({ type: callAmt === 0 ? "bet" : "raise", amount });
                  setRaiseOpen(false);
                }}
              >
                {formatChips(amount)}
              </button>
            ))}
          </div>
        ) : null}

        {tourney ? <Tournament lang={lang} levelLeft={levelLeft} heroStack={hero.stack} onClose={() => setTourney(false)} /> : null}
        {roomOpen ? (
          <RoomPanel
            lang={lang}
            code={roomCode || normalizeRoomCode(urlRoom)}
            joinDraft={joinDraft}
            copied={copied}
            syncStatus={syncStatus}
            onJoinDraft={setJoinDraft}
            onCreate={() => {
              void createRoom();
            }}
            onJoin={() => {
              void joinRoom(joinDraft || urlRoom);
            }}
            onCopy={async () => {
              const code = roomCode || normalizeRoomCode(urlRoom);
              if (!code) return;
              const link = roomLink(code, window.location.origin, window.location.pathname.replace(/\/$/, ""));
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
            onClose={() => setRoomOpen(false)}
          />
        ) : null}
      </div>
    </div>
  );

  function renderActions() {
    if (!game) return null;
    if (showdown) {
      return (
        <div className="actions one">
          <button className="act act-call" type="button" onClick={() => {
            if (onlineCode) {
              void submitOnlineAction({ kind: "nextHand", seat: mySeat });
              return;
            }
            setGame(startHand(game));
          }}>
            {t(lang, "nextHand")}
          </button>
        </div>
      );
    }
    if (drawing) {
      if (!heroTurn) {
        return (
          <div className="actions one">
            <button className="act act-fold dashed" type="button" disabled>
              {t(lang, "fold")}
            </button>
          </div>
        );
      }
      const n = selected.length;
      return (
        <div className="actions two">
          <button className="act act-stand" type="button" onClick={() => act({ type: "draw", discard: [] })}>
            {t(lang, "standPat")}
          </button>
          <button className="act act-raise" type="button" onClick={() => act({ type: "draw", discard: selected })}>
            {n === 0 ? t(lang, "discard") : `${t(lang, "discard")} ${n}`}
          </button>
        </div>
      );
    }
    if (betting && heroTurn) {
      if (callAmt === 0) {
        return (
          <div className="actions">
            <button className="act act-fold" type="button" onClick={() => act({ type: "fold" })}>{t(lang, "fold")}</button>
            <button className="act act-call" type="button" onClick={() => act({ type: "check" })}>{t(lang, "check")}</button>
            <button className="act act-raise" type="button" onClick={() => setRaiseOpen((v) => !v)}>{t(lang, "bet")}</button>
          </div>
        );
      }
      return (
        <div className="actions">
          <button className="act act-fold" type="button" onClick={() => act({ type: "fold" })}>{t(lang, "fold")}</button>
          <button className="act act-call" type="button" onClick={() => act({ type: "call" })}>
            {t(lang, "call")}
            <small>{formatChips(Math.min(callAmt, hero!.stack))}</small>
          </button>
          <button className="act act-raise" type="button" onClick={() => setRaiseOpen((v) => !v)}>{t(lang, "raise")}</button>
        </div>
      );
    }
    return (
      <div className="actions one">
        <button className="act act-fold dashed" type="button" disabled>
          {t(lang, "fold")}
        </button>
      </div>
    );
  }
}


function readClientId(): string {
  const key = "poker-client-id";
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const created = window.crypto.randomUUID();
  window.localStorage.setItem(key, created);
  return created;
}


function seatOfClient(seats: Record<string, SeatClaim>, clientId: string): number {
  for (const [seat, claim] of Object.entries(seats)) {
    if (claim.clientId === clientId) return Number(seat);
  }
  return 0;
}

async function dealerAdvance(doc: RoomDoc, clientId: string): Promise<{ doc: RoomDoc; state: GameState } | null> {
  if ((doc.dealerClientId ?? clientId) !== clientId) return null;
  const bundle = await openDealerBundle(doc, clientId);
  const dealerSeat = seatOfClient(doc.seats, clientId);
  let state = viewFromRoom(doc, dealerSeat, [], bundle?.hands ?? {});
  state = applyDealerBundle(state, bundle);
  const occupied = occupiedSeats(doc.seats);
  state = prepareOnlineState(state, occupied);

  let changed = false;
  if (doc.pending) {
    if (doc.pending.kind === "nextHand") {
      state = startHand(state);
    } else {
      state = applyAction(state, doc.pending.seat, doc.pending.action);
    }
    changed = true;
  } else if (occupied.size >= 2 && state.street === "showdown" && dealtHoleCount(doc) === 0) {
    state = startHand(state);
    changed = true;
  }
  if (!changed) return null;
  const rev = (doc.rev ?? 0) + 1;
  const packed = await packSealedRoom(state, doc.seats, rev, doc.dealerClientId ?? clientId, null);
  return { doc: packed, state };
}

function visualSeat(seat: number, mySeat: number): number {
  return (seat - mySeat + 6) % 6;
}


function subscribeNoop() {
  return () => {};
}

function readUrlRoom(): string {
  return normalizeRoomCode(new URLSearchParams(window.location.search).get("room") ?? "");
}

function RoomPanel({
  lang,
  code,
  joinDraft,
  copied,
  syncStatus,
  onJoinDraft,
  onCreate,
  onJoin,
  onCopy,
  onClose,
}: {
  lang: Lang;
  code: string;
  joinDraft: string;
  copied: boolean;
  syncStatus: SyncStatus | "idle";
  onJoinDraft: (value: string) => void;
  onCreate: () => void;
  onJoin: () => void;
  onCopy: () => void;
  onClose: () => void;
}) {
  const failed = syncStatus === "not-connected" || syncStatus === "error";
  const missing = syncStatus === "missing-room";
  const connected = syncStatus === "connected";
  return (
    <div className="room-panel" role="dialog" aria-label={t(lang, "room")}>
      <div className="tourney-head">
        <div className="tourney-kicker">{t(lang, "room")}</div>
        <button className="close-x" type="button" onClick={onClose} aria-label={t(lang, "close")}>×</button>
      </div>
      {connected ? <p className="sync-flag">{t(lang, "syncOn")}</p> : null}
      {failed ? <p className="sync-flag">{t(lang, "syncOff")}</p> : null}
      {failed ? <p className="sync-detail">{t(lang, "syncOffDetail")}</p> : null}
      {missing ? <p className="sync-flag">{t(lang, "roomMissing")}</p> : null}
      <button className="room-primary" type="button" onClick={onCreate}>{t(lang, "createRoom")}</button>
      {code ? (
        <div className="room-code">
          <span>{t(lang, "roomCode")}</span>
          <b>{code}</b>
          <button type="button" onClick={onCopy}>{copied ? t(lang, "copied") : t(lang, "copyLink")}</button>
        </div>
      ) : null}
      <label className="room-join">
        <span>{t(lang, "joinRoom")}</span>
        <input
          value={joinDraft}
          onChange={(e) => onJoinDraft(normalizeRoomCode(e.target.value))}
          maxLength={6}
          autoCapitalize="characters"
          spellCheck={false}
        />
      </label>
      <button className="room-primary ghost" type="button" onClick={onJoin}>{t(lang, "joinRoom")}</button>
      {syncStatus === "idle" ? <p className="sync-detail">{t(lang, "localTable")}</p> : null}
    </div>
  );
}

function Tournament({
  lang,
  levelLeft,
  heroStack,
  onClose,
}: {
  lang: Lang;
  levelLeft: number;
  heroStack: number;
  onClose: () => void;
}) {
  const mm = String(Math.floor(levelLeft / 60)).padStart(2, "0");
  const ss = String(levelLeft % 60).padStart(2, "0");
  const progress = 1 - levelLeft / (8 * 60);
  const circ = 2 * Math.PI * 96;
  return (
    <div className="tourney">
      <div className="tourney-head">
        <div>
          <div className="tourney-kicker">2-7 NL SINGLE DRAW FREEROLL</div>
          <div className="tourney-sub">LEVEL 1 · {mm}:{ss} · 50 / 100 (25)</div>
          <div className="tourney-count">103 / 107</div>
        </div>
        <button className="close-x" type="button" onClick={onClose} aria-label={t(lang, "close")}>×</button>
      </div>
      <div className="tabs" aria-hidden>
        <span>☆</span>
        <span className="on">ⓘ</span>
        <span>♠</span>
        <span>☺</span>
        <span>☰</span>
        <span>$</span>
      </div>
      <div className="ring-wrap">
        <svg viewBox="0 0 220 220">
          <circle cx="110" cy="110" r="96" fill="none" stroke="rgba(20,80,72,0.8)" strokeWidth="10" />
          <circle
            cx="110"
            cy="110"
            r="96"
            fill="none"
            stroke="#2ec4b0"
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${circ * Math.max(0.08, progress)} ${circ}`}
          />
        </svg>
        <div className="ring-center">
          <div className="lvl">{lang === "zh" ? "目前級別" : "Current Level"}</div>
          <div className="blinds">50 / 100 (25)</div>
          <div className="time">{mm}:{ss}</div>
          <div className="next">60 / 120 (30)</div>
          <div className="next">{lang === "zh" ? "下一級" : "Next Level"}</div>
        </div>
      </div>
      <div className="stack-line">
        <div className="my-stack">
          <b>{formatCompact(heroStack)}</b>
          {lang === "zh" ? "我的籌碼" : "My Stack"}
        </div>
        <div className="line" />
        <div className="stack-dot" style={{ left: "8%" }} />
        <div className="stack-dot" style={{ left: "48%" }} />
        <div className="stack-me" style={{ left: "92%" }} />
        <div className="stack-labels">
          <div><b>1.60K</b><span>{t(lang, "minStack")}</span></div>
          <div><b>5.19K</b><span>{t(lang, "avgStack")}</span></div>
          <div><b>11.35K</b><span>{t(lang, "maxStack")}</span></div>
        </div>
      </div>
      <div className="tourney-stats">
        <div><b>16:17</b><span>{t(lang, "lateReg")}</span></div>
        <div><b>104 / 108</b><span>{t(lang, "players")}</span></div>
        <div><b>46m 17s</b><span>{t(lang, "nextBreak")}</span></div>
      </div>
      <p style={{ textAlign: "center", color: "rgba(214,232,228,0.55)", marginTop: 28 }}>{t(lang, "playChips")}</p>
    </div>
  );
}

function formatCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(2).replace(/0$/, "")}K`;
  return formatChips(n);
}
