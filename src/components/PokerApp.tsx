"use client";
import {
  useEffect,
  createContext,
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { QRCodeSVG } from "qrcode.react";
import { commitment, units } from "@/lib/information";
import { casinoAction, casinoTick } from "@/lib/casino";
import { CasinoTable } from "./CasinoTable";
import { defaultMix, type Mode } from "@/lib/mixed";
import { useSoloClock } from "./useSoloClock";
import { exitSolo } from "@/lib/exit";
import { canFoldNow, turnId, resolveSolo, automaticAction } from "@/lib/turn";
import { createTable } from "@/lib/rounds";

import {
  BB,
  STARTING_STACK,
  applyAction,
  buyBack,
  canRaise,
  displayHand,
  formatChips as chips,
  maxRaiseTo,
  currentLabel,
  minRaiseTo,
  potTotal,
  toCallAmount,
  type GameState,
  type HeroAction,
} from "@/lib/game";
import { gameName, strings, type Lang, type Words } from "@/lib/i18n";
import { normalizeRoomCode, roomLink } from "@/lib/room";
import { cardId, type Card } from "@/lib/cards";
import { PlayingCard } from "./PlayingCard";
import { Icon, Brand, Portrait, base, CountdownTimer } from "./Artwork";
import { AppearanceSettings, Profile, t, usePrefs } from "./ThemeProvider";
import { Results, History, Receipt, signed } from "./Results";
import {
  enroll,
  net,
  current,
  soloStep,
  requestExit,
  started,
} from "@/lib/ledger";
import { ActionLog } from "./ActionLog";
import { rememberCards, saveHistory, type Snapshot } from "@/lib/history";

import { RoomChat } from "./RoomChat";
import { variants, studRows, upcards, winningFive } from "@/lib/variants";
import { Settings, Guide, MixEditor } from "./Settings";
import type { ChatMessage } from "@/lib/roomChat";
import { SoloSetup } from "./SoloSetup";
import { Lobby, modes } from "./Lobby";
import { WalletButton, PlayOnly, crystalArt } from "./Crystal";
import { useCrystal, type WalletClient } from "./useCrystal";
import { readCrystalLink } from "@/lib/crystal";
import { ShareCrystal } from "./CrystalLinks";
import { CrystalWallet, giftText, walletError } from "./CrystalWallet";
import { useRoom } from "./useRoom";

type Panel =
  | "wallet"
  | "appearance"
  | "history"
  | "zoom"
  | "log"
  | "results"
  | "confirmEnd"
  | "confirmBet"
  | "mix"
  | "guide"
  | "settings"
  | "room"
  | "chat"
  | "rules"
  | "join"
  | "invite"
  | "exit"
  | "raise";
const TurnAlert = createContext<ReactNode>(null);
export function SettingsModal({
  title,
  children,
  close,
  w,
  pending,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  w: Words;
  pending?: boolean;
}) {
  const alert = useContext(TurnAlert);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    const owner = el.ownerDocument.defaultView ?? window;
    const viewport = owner.visualViewport;
    const resize = () => {
      el.style.setProperty(
        "--vh",
        (viewport?.height ?? owner.innerHeight) + "px",
      );
      el.style.setProperty("--top", (viewport?.offsetTop ?? 0) + "px");
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    return () => {
      el.close();
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby="dialog-title"
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <div className="sheet-title">
          <h2 id="dialog-title">
            {title}
            <button aria-label={w.close} disabled={pending} onClick={close}>
              ×
            </button>
          </h2>
          {alert}
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function BettingControls({
  game,
  seat,
  w,
  place,
}: {
  game: GameState;
  seat: number;
  w: Words;
  place: (a: HeroAction) => void;
}) {
  const estimate = units(game, usePrefs().p.units);
  const max = maxRaiseTo(game, seat),
    maxName =
      max === game.players[seat].bet + game.players[seat].stack
        ? w.all
        : w.potMax,
    min = Math.min(max, minRaiseTo(game));
  const [amount, setAmount] = useState(String(min));
  const value = Number(amount),
    ok = Number.isInteger(value) && value >= min && value <= max;
  const action = game.currentBet ? "raise" : "bet";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) place({ type: action, amount: value });
      }}
    >
      <label>
        {w.amount} · {w.chips}{" "}
        {ok && estimate !== chips && " · " + estimate(value)}
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      {min < max && (
        <>
          <input
            aria-label={w.amount}
            type="range"
            min={min}
            max={max}
            value={value}
            onChange={(e) => setAmount(e.target.value)}
          />
          <div className="presets">
            {[
              ...new Map([
                [min, w.min] as const,
                ...[25, 33, 50, 75, 100]
                  .map(
                    (f) =>
                      [
                        game.currentBet +
                          Math.round(
                            ((potTotal(game) + toCallAmount(game, seat)) * f) /
                              100,
                          ),
                        f === 100 ? t(w, "Pot", "底池") : f + "%",
                      ] as const,
                  )
                  .filter(([n]) => n > min && n < max),
                [max, maxName] as const,
              ]),
            ].map(([n, label]) => (
              <button
                type="button"
                key={n}
                onClick={() => setAmount(String(n))}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      <button className="primary" disabled={!ok}>
        {value === max ? maxName : w[action]} {ok && chips(value)}
      </button>
    </form>
  );
}
function ExitNow({
  game,
  seat,
  w,
  leave,
  disabled,
}: {
  game: GameState;
  seat: number;
  w: Words;
  leave: () => void;
  disabled: boolean;
}) {
  return (
    <>
      <small>
        {t(
          w,
          "Leaving now folds only on your betting turn and stands pat on a draw. All-in hands stay eligible. Find your receipt in History.",
          "立即離桌會在輪到你下注時棄牌，換牌時不換牌。全押仍會參與結算，收據可在紀錄查看。",
        )}
      </small>
      <button className="fold" disabled={disabled} onClick={leave}>
        {canFoldNow(game, seat)
          ? t(w, "Fold & leave now", "棄牌並立即離桌")
          : t(w, "Leave now", "立即離桌")}
      </button>
    </>
  );
}
function AllIn({
  game,
  seat,
  w,
  action,
}: {
  game: GameState;
  seat: number;
  w: Words;
  action: HeroAction;
}) {
  const { prior, street, add, total, left } = commitment(game, seat, action);
  return (
    <dl className="confirm-amount">
      <dt>{t(w, "Already committed", "本輪已投入")}</dt>
      <dd>{chips(street)}</dd>
      <dt>{t(w, "Add", "追加")}</dt>
      <dd>{chips(add)}</dd>
      <dt>{t(w, "Total this street", "本輪合計")}</dt>
      <dd>{chips(total)}</dd>
      <dt>{t(w, "Remaining", "剩餘")}</dt>
      <dd>{chips(left)}</dd>
      {prior > 0 && (
        <>
          <dt>{t(w, "Earlier streets and ante", "先前投注及前注")}</dt>
          <dd>{chips(prior)}</dd>
        </>
      )}
    </dl>
  );
}
function Invite({ code, w }: { code: string; w: Words }) {
  const link = roomLink(code, location.origin, location.pathname);
  const [state, setState] = useState<"copy" | "copied" | "copyError">("copy");
  return (
    <>
      <p>
        P.K · {t(w, "Practice room", "練習房間")} · {w.code}
      </p>
      <strong className="code">{code}</strong>
      <QRCodeSVG
        title={t(w, "Scan to join", "掃描加入房間")}
        className="room-qr"
        value={link}
        size={184}
        marginSize={4}
        level="M"
      />
      <button
        className="primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            setState("copied");
          } catch {
            setState("copyError");
          }
        }}
      >
        {w[state]}
      </button>
      <input
        aria-label={w.copy}
        readOnly
        value={link}
        onFocus={(e) => e.target.select()}
      />
      {typeof navigator.share === "function" ? (
        <button
          onClick={() =>
            void navigator
              .share({
                title: "P.K",
                text:
                  "P.K · " +
                  t(w, "Practice", "練習") +
                  " · " +
                  w.join +
                  " " +
                  code,
                url: link,
              })
              .catch(() => {})
          }
        >
          {t(w, "Share", "分享")}
        </button>
      ) : (
        <a
          className="share-link"
          href={"mailto:?subject=P.K&body=" + encodeURIComponent(link)}
        >
          {t(w, "Share by email", "以電郵分享")}
        </a>
      )}
      <p>{w.host}</p>
    </>
  );
}
// Static export has no access to the invite URL or the saved language.
const subscribe = () => () => {};
const isBrowser = () => true;
const isServer = () => false;
export function PokerApp() {
  const hydrated = useSyncExternalStore(subscribe, isBrowser, isServer);
  const [language, setLang] = useState<Lang>();
  const lang =
    language ??
    (hydrated && localStorage.getItem("river-lang") === "zh" ? "zh" : "en");
  const target = hydrated
    ? readCrystalLink(location.href, location.origin, base)
    : undefined;
  const code = hydrated
    ? normalizeRoomCode(new URLSearchParams(location.search).get("room") || "")
    : "";
  const { p, update } = usePrefs();
  const [solo, rawSolo] = useState<GameState | null>(null);
  const [chosenPanel, setPanel] = useState<Panel | null>();
  const [editedCode, setDraft] = useState<string>();
  const draft = editedCode ?? code;
  const [selectedGame, selectGame] = useState<Mode>("holdem");
  const [mix, updateMix] = useState(defaultMix);
  const [localChat, setChat] = useState<ChatMessage[]>([]);
  const client = useCrystal();
  const [inLobby, showLobby] = useState(false);
  const room = useRoom(),
    { busy, error } = room;
  const session = inLobby ? null : room.session;
  const background = inLobby ? room.session : null;
  const hosting =
    !!background && background.seat === 0 && !background.game.ledger?.ended;
  useEffect(() => {
    const ledger = background?.game.ledger,
      me = background?.me;
    if (ledger && me) {
      rememberCards(background.game, me);
      saveHistory({
        ledger,
        me,
        at: Date.now(),
        paused: false,
        pending: started(background.game),
      });
    }
    const receipt = client.account?.lastReceipt;
    if (receipt)
      saveHistory({
        ...receipt,
        at:
          receipt.ledger.people.find((r) => r.id === receipt.me)?.left ??
          Date.now(),
        paused: false,
        pending: false,
      });
  }, [background, client.account?.lastReceipt]);
  const w = strings[lang],
    game = session?.game ?? solo,
    seat = session?.seat ?? 0;
  const mode = game?.casino?.kind ?? (game?.mix ? "mixed" : game?.variant);
  const startSolo = (v: Mode) => {
    if (!background) room.leave();
    setChat([]);
    const fresh = createTable(v, false, mix, undefined, undefined, p.solo);
    fresh.dealSeconds = p.delay;
    fresh.players[0].nameEn = p.nickname;
    enroll(fresh, fresh.startedAt);
    fresh.ledger!.people[0].avatar = p.avatar;
    rawSolo(fresh);
    setClock(fresh.startedAt);
    setPanel(null);
  };
  const casinoSeconds = useCountdown(
    game?.casino ? game.deadline : undefined,
    session ? room.offset : 0,
  );
  const { speed, sound } = p;
  const [risk, setRisk] = useState<HeroAction>();
  const [zoomSeat, zoom] = useState(0);
  const [clock, setClock] = useState(Date.now);
  const [storageError, storageFailed] = useState(false);
  useEffect(() => {
    const fail = () => storageFailed(true);
    window.addEventListener("pk.storage-full", fail);
    return () => window.removeEventListener("pk.storage-full", fail);
  }, []);
  useEffect(() => {
    if (!mode) return;
    const id = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(id);
  }, [mode]);
  const book = game?.ledger;
  const me = session ? session.me : book?.people[0]?.id;
  const row = book?.people.find((r) => r.id === me);
  const now = clock + (session ? room.offset : 0);
  const lost = Object.entries(session?.seen ?? {})
    .filter(([, stamp]) => now - stamp > 25000)
    .map(([id]) => Number(id));
  const suspended =
    !!session && !book?.ended && (lost.includes(0) || error === "offline");
  const snapshot: Snapshot | undefined =
    book && me && row && game
      ? {
          ledger: book,
          me,
          at: row.left ?? book.ended ?? Math.max(now, book.started),
          paused: !!game.paused || suspended,
          pending: !row.left && started(game),
        }
      : undefined;
  useEffect(() => {
    if (!book || !me || !game || !book.people.some((r) => r.id === me)) return;
    rememberCards(game, me);
    saveHistory({
      ledger: book,
      me,
      at: book.ended ?? Date.now() + (session ? room.offset : 0),
      paused: !!game.paused || suspended,
      pending: started(game),
    });
  }, [book, me, game, session, room.offset, suspended]);
  const setSolo = (
    value: GameState | null | ((g: GameState | null) => GameState | null),
  ) =>
    rawSolo((prev) => {
      const next = typeof value === "function" ? value(prev) : value;
      return next && prev ? soloStep(prev, next) : next;
    });

  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (!sound) return;
    function enable() {
      if (window.AudioContext) {
        audio.current ??= new AudioContext();
        void audio.current.resume();
      }
    }
    document.addEventListener("click", enable);
    return () => document.removeEventListener("click", enable);
  }, [sound]);
  const cue = game?.casino
    ? game.casino.phase + game.casino.serial
    : game && [game.handNo, game.street, game.toAct].join("-");
  const paid = game?.casino
    ? game.casino.phase === "settled"
    : !!game?.winners.length;
  useEffect(() => {
    const ctx = audio.current;
    if (!sound || !ctx || !cue) return;
    const tone = ctx.createOscillator(),
      volume = ctx.createGain();
    tone.frequency.value = paid ? 880 : 440;
    volume.gain.setValueAtTime(0.04, ctx.currentTime);
    volume.gain.exponentialRampToValueAtTime(
      0.0001,
      ctx.currentTime + (paid ? 0.35 : 0.09),
    );
    tone.connect(volume).connect(ctx.destination);
    tone.start();
    tone.stop(ctx.currentTime + 0.4);
  }, [cue, paid, sound]);
  useEffect(
    () => () => {
      void audio.current?.close();
    },
    [],
  );
  const messages = session?.messages ?? localChat;
  const change = (l: Lang) => {
    setLang(l);
    localStorage.setItem("river-lang", l);
    if (!session) room.clearError();
  };
  const panel =
    row?.left && chosenPanel !== "results"
      ? null
      : chosenPanel === undefined
        ? !game && target
          ? "wallet"
          : !game && code
            ? "join"
            : null
        : chosenPanel;
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-Hant" : "en";
    document.title = game ? w.app + " · " + gameName(w, mode!) : w.app;
  }, [lang, w, game, mode]);
  const [actionTurn, setActionTurn] = useState("");
  const bettingPanel = panel === "raise" || panel === "confirmBet";
  const freeze = !!panel && !bettingPanel;
  const timer = useSoloClock(solo, rawSolo, speed, freeze);
  useEffect(() => {
    if (!solo?.casino || solo.ledger?.ended) return;
    const timer = setTimeout(
      () => {
        const next = casinoTick(solo, Math.max(solo.deadline!, Date.now()));
        setSolo((prev) => (prev === solo ? next : prev));
      },
      Math.max(0, solo.deadline! - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [solo]);
  const close = () => {
    if (busy) return;
    if (!session) room.clearError();
    if (target && panel === "wallet")
      history.replaceState(null, "", location.pathname);
    setPanel(null);
  };
  const enter = async (code?: string) => {
    if (await room.enter(code, selectedGame, mix)) {
      showLobby(false);
      if (solo?.ledger)
        saveHistory({
          me: solo.ledger.people[0].id,
          ledger: solo.ledger,
          at: Date.now(),
          paused: true,
          pending: started(solo),
        });
      setSolo(null);
      setPanel(code ? null : "invite");
    }
  };
  const hero = game?.players[seat];
  const act = (a: HeroAction, confirmed = false) => {
    if (
      !game ||
      game.toAct !== seat ||
      (!session && (freeze || game.paused || document.hidden))
    )
      return;
    const key = turnId(game);
    if (!session && timer.expired()) {
      close();
      const result = resolveSolo(game, key, Date.now());
      setSolo((old) => (old === game ? result : old));
      return;
    }
    if (
      !confirmed &&
      p.confirm &&
      hero &&
      game &&
      ((a.type === "call" && toCallAmount(game, seat) >= hero.stack) ||
        ("amount" in a && a.amount === hero.bet + hero.stack))
    ) {
      setActionTurn(key);
      setRisk(a);
      setPanel("confirmBet");
      return;
    }
    close();
    if (session)
      void room.submit({ kind: "action", action: a, seat, turn: key });
    else setSolo((prev) => (prev === game ? applyAction(prev, seat, a) : prev));
  };
  const next = (rebuy: boolean) => {
    if (session)
      void room.submit(
        rebuy
          ? { kind: "buyBack", seat }
          : seat === 0
            ? { kind: "pause", seat, value: !game?.paused }
            : { kind: "away", seat, value: !game?.away?.includes(seat) },
      );
    else if (solo)
      setSolo(
        rebuy
          ? buyBack(solo, seat)
          : { ...solo, paused: !solo.paused, deadline: undefined },
      );
  };
  function home() {
    if (busy) return;
    if (snapshot && !row?.left && !book?.ended)
      saveHistory({ ...snapshot, paused: true });
    if (session) {
      setDraft(session.code);
      if (
        (session.detached || book?.ended) &&
        localStorage.getItem("pk.resume") === session.code
      )
        localStorage.removeItem("pk.resume");
    }
    if (session?.seat === 0 && row?.left && !book?.ended) showLobby(true);
    else if (!background) {
      room.leave();
      showLobby(false);
    }
    rawSolo(null);
    close();
  }
  async function immediateExit() {
    if (!game || !me || busy) return;
    if (solo) {
      const settled = exitSolo(solo, Date.now());
      rememberCards(settled, me);
      saveHistory({
        ledger: settled.ledger!,
        me,
        at: Date.now(),
        paused: false,
        pending: false,
      });
      rawSolo(null);
      setPanel("history");
    } else if (
      session &&
      (await room.submit({
        kind: "leave",
        seat,
        participant: me,
        immediate: true,
        turn: turnId(game),
      }))
    ) {
      showLobby(true);
      setPanel(null);
    }
  }
  function finish(end: boolean) {
    if (solo) {
      const copy = structuredClone(solo);
      requestExit(copy, seat, true, Date.now());
      rawSolo(copy);
    } else if (end) void room.hostCommand("finish");
    else if (me) void room.submit({ kind: "leave", seat, participant: me });
    close();
  }
  const resume = hydrated
    ? (localStorage.getItem("pk.resume") ?? undefined)
    : undefined;
  const resultTitle = t(w, "Results", "戰績");
  const finalTitle = t(w, "Final standings", "最終排名");
  const appearance = t(w, "Appearance", "外觀");
  const walletButton = (
    <WalletButton
      w={w}
      balance={client.account?.available}
      open={() => {
        setPanel("wallet");
      }}
    />
  );
  const soloPlay = (v: Mode) => {
    selectGame(v);
    if (v === "mixed") setPanel("mix");
    else startSolo(v);
  };
  const create = (v: Mode) => {
    selectGame(v);
    setPanel("room");
  };
  const err = error ? (
    <div className="error" role="alert">
      {w[error]}
    </div>
  ) : null;
  if (hydrated && client.playing && client.account && !game)
    return <CrystalGame c={client} lang={lang} change={change} />;
  if (!hydrated)
    return (
      <main className="splash">
        <Brand />
      </main>
    );
  return (
    <TurnAlert.Provider
      value={
        game && !game.casino && game.toAct === seat && !row?.left ? (
          bettingPanel && timer.turn !== undefined ? (
            <div role="status" className={timer.turn <= 5 ? "warning" : ""}>
              {timer.turn}
              {w.seconds} · {t(w, "On expiry", "時間到後")}{" "}
              {automaticAction(game).type === "fold" ? w.fold : w.check}
            </div>
          ) : bettingPanel ? null : (
            <button className="turn-return" aria-live="polite" onClick={close}>
              {w.yourTurn} ·{" "}
              {session
                ? t(w, "Unlimited", "不限時")
                : t(w, "Paused", "暫停") +
                  (timer.turn !== undefined
                    ? " · " + timer.turn + w.seconds
                    : "")}{" "}
              · {t(w, "Back to table", "返回牌桌")}
            </button>
          )
        ) : null
      }
    >
      <main
        style={crystalArt}
        className={game ? (game.mix ? "playing mixed" : "playing") : "lobby"}
      >
        {storageError && (
          <button className="caption" onClick={() => storageFailed(false)}>
            {t(
              w,
              "Browser storage full. Local history could not be saved.",
              "瀏覽器空間已滿，無法儲存本機紀錄。",
            )}
          </button>
        )}
        {game && (
          <header>
            <button
              className="quiet"
              aria-label={w.home}
              onClick={() => setPanel("exit")}
            >
              <Icon name="back" />
              <Brand />
            </button>
            <div className="title">
              <b>{gameName(w, game.casino?.kind ?? game.variant)}</b>
              {!game.handNo && !game.casino ? (
                <small>
                  {session?.code} · {w.waiting}
                </small>
              ) : game.mix ? (
                <span className="mix-status">
                  {w.hand} {game.handNo} · {game.mix.hand}/{game.mix.limit} →{" "}
                  {gameName(w, game.mix.next)}
                </span>
              ) : (
                <small>
                  {session
                    ? session.code
                    : game.casino
                      ? w.solo
                      : game.variant === "stud"
                        ? w.ante + " 10"
                        : "50 / 100"}{" "}
                  · {game.casino ? w.round : w.hand} {game.handNo}
                </small>
              )}
            </div>
            <nav>
              <button
                className="results-button"
                disabled={!row}
                onClick={() => setPanel("results")}
              >
                <Icon name="sort" size={16} />
                {resultTitle}
                {row && <span>{signed(w, net(row))}</span>}
              </button>
              <button
                aria-label={w.roomTitle}
                onClick={() => {
                  selectGame(mode!);
                  if (game.mix) updateMix(game.mix);
                  setPanel(session ? "invite" : "room");
                }}
              >
                <Icon name="group" />
              </button>
              <button aria-label={w.chat} onClick={() => setPanel("chat")}>
                <Icon name="chat" />
              </button>
              <button
                aria-label={w.settings}
                onClick={() => setPanel("settings")}
              >
                <Icon name="settings" />
              </button>
            </nav>
          </header>
        )}
        {game?.mix && game.mix.hand === 1 && game.handNo > 1 && (
          <GameTransition key={game.handNo} game={game} w={w} />
        )}
        {game && (book?.ending || row?.leaving || suspended) && !row?.left && (
          <div className="pending">
            {suspended
              ? t(w, "Host offline · Paused", "房主離線 · 已暫停")
              : t(w, "Pending · Finish this hand", "待結算 · 請完成本局")}
          </div>
        )}
        {!game ? (
          <Lobby
            w={w}
            roomAction={walletButton}
            solo={soloPlay}
            create={create}
            choose={(v) => {
              selectGame(v);
              setPanel("guide");
            }}
            join={() => setPanel("join")}
            resume={resume}
            rejoin={() => (background ? showLobby(false) : void enter(resume))}
            open={setPanel}
            change={() => change(lang === "zh" ? "en" : "zh")}
          >
            {background && (
              <button
                className="room-progress"
                onClick={() => {
                  showLobby(false);
                  setPanel(null);
                }}
              >
                {hosting
                  ? t(
                      w,
                      "Hosting · Keep this tab open",
                      "主持中 · 請保持分頁開啟",
                    )
                  : background.detached || background.game.ledger?.ended
                    ? t(w, "Exit receipt", "離桌收據")
                    : t(
                        w,
                        "Settlement pending · Return to table",
                        "待結算 · 返回牌桌",
                      )}{" "}
                · {background.code}
              </button>
            )}
            {!panel && err}
            {busy && <p>{w.sending}</p>}
          </Lobby>
        ) : game.casino ? (
          <CasinoTable
            key={game.handNo}
            g={game}
            seat={seat}
            w={w}
            seconds={casinoSeconds}
            blocked={
              busy
                ? w.sending
                : suspended
                  ? w.paused
                  : error
                    ? w[error]
                    : session?.pending
                      ? w.pending
                      : ""
            }
            play={(move) => {
              const serial = game.casino!.serial;
              if (session)
                void room.submit({ kind: "casino", move, seat, serial });
              else
                setSolo(
                  (prev) =>
                    prev &&
                    casinoAction(prev, seat, move, serial, Date.now(), true),
                );
            }}
          />
        ) : (
          <PokerTable
            lost={lost}
            key={(session?.code ?? "solo") + game.handNo}
            {...{ game, seat, w, lang, act, next }}
            offset={session ? room.offset : 0}
            online={!!session}
            blocked={
              busy
                ? w.sending
                : suspended
                  ? w.paused
                  : error && error !== "conflict"
                    ? w[error]
                    : session?.pending
                      ? w.pending
                      : ""
            }
            zoom={(id) => {
              zoom(id);
              setPanel("zoom");
            }}
            turnSeconds={timer.turn}
            dealRemaining={timer.deal}
            raise={() => {
              setActionTurn(turnId(game));
              setPanel("raise");
            }}
            reset={() => startSolo(mode!)}
            invite={() => setPanel("invite")}
          />
        )}
        {game && error === "conflict" && err}
        {game && messages.length > 0 && (
          <div className="caption" role="status" key={messages.at(-1)!.id}>
            <b>
              {messages.at(-1)!.seat === seat
                ? w.you
                : w.player + " " + (messages.at(-1)!.seat + 1)}
            </b>{" "}
            {messages.at(-1)!.text}
          </div>
        )}
        {panel === "chat" && game && (
          <SettingsModal title={w.chat} w={w} close={close}>
            <RoomChat
              w={w}
              seat={seat}
              messages={messages}
              sent={close}
              send={
                session
                  ? room.send
                  : async (text) => {
                      const item = { id: crypto.randomUUID(), seat, text };
                      setChat((previous) => [...previous, item].slice(-25));
                      return true;
                    }
              }
            />
          </SettingsModal>
        )}
        {client.notice && !panel && !game && (
          <button
            className="caption cr-notice"
            onClick={() => {
              client.dismiss();
              setPanel("wallet");
            }}
          >
            {giftText(w, client.notice)}
          </button>
        )}
        {panel === "wallet" && (
          <SettingsModal
            title={t(w, "Wallet", "錢包")}
            pending={client.busy}
            w={w}
            close={close}
          >
            <CrystalWallet
              w={w}
              client={client}
              close={close}
              target={target}
              canEnter={!game}
            />
          </SettingsModal>
        )}
        {panel === "history" && (
          <SettingsModal title={t(w, "History", "紀錄")} w={w} close={close}>
            <History w={w} />
          </SettingsModal>
        )}
        {panel === "appearance" && (
          <SettingsModal title={appearance} w={w} close={close}>
            <AppearanceSettings w={w} />
          </SettingsModal>
        )}
        {panel === "settings" && (
          <SettingsModal title={w.settings} w={w} close={close}>
            <button className="primary" onClick={() => setPanel("appearance")}>
              <Icon name="theme" />
              {appearance}
            </button>
            {walletButton}
            {game && (
              <button onClick={() => setPanel("history")}>
                {t(w, "History", "紀錄")}
              </button>
            )}
            {!game && <Profile w={w} />}
            {!session && (
              <label>
                {t(w, "Solo play speed", "單人遊戲速度")}
                <select
                  value={speed}
                  onChange={(e) => update({ speed: e.target.value })}
                >
                  {(["slow", "normal", "fast"] as const).map((k) => (
                    <option key={k} value={k}>
                      {w[k]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {seat === 0 && (
              <label>
                {t(w, "Next deal delay", "下一局等候時間")}
                <select
                  disabled={busy || session?.pending}
                  value={game?.dealSeconds ?? p.delay}
                  onChange={(e) => {
                    const delay = Number(e.target.value);
                    update({ delay });
                    if (session) void room.hostCommand(delay);
                    else if (solo) rawSolo({ ...solo, dealSeconds: delay });
                  }}
                >
                  {[3, 5, 8, 12].map((n) => (
                    <option key={n} value={n}>
                      {n}
                      {w.seconds}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {game && !game.casino && (
              <button
                disabled={busy || session?.pending}
                onClick={() => {
                  next(false);
                  close();
                }}
              >
                {seat === 0
                  ? game.paused
                    ? w.resume
                    : w.pause
                  : game.away?.includes(seat)
                    ? w.backIn
                    : w.away}
              </button>
            )}
            {session && seat === 0 && !game?.casino && (
              <button
                disabled={busy || session.pending}
                onClick={() => {
                  void room.submit({
                    kind: "away",
                    seat,
                    value: !game?.away?.includes(seat),
                  });
                  close();
                }}
              >
                {game?.away?.includes(seat) ? w.backIn : w.away}
              </button>
            )}
            {game ? (
              <Settings game={game} w={w} lang={lang} change={change} />
            ) : (
              <button onClick={() => change(lang === "zh" ? "en" : "zh")}>
                {w.languageTitle} · {w.change}
              </button>
            )}
          </SettingsModal>
        )}
        {game && panel === "zoom" && (
          <CardZoom g={game} id={zoomSeat} seat={seat} w={w} close={close} />
        )}
        {game && me && panel === "log" && (
          <SettingsModal
            title={t(w, "Action log", "行動紀錄")}
            w={w}
            close={close}
          >
            <ActionLog g={game} w={w} me={me} />
            <button onClick={() => setPanel("results")}>{resultTitle}</button>
          </SettingsModal>
        )}
        {game && snapshot && (panel === "results" || row?.left) && (
          <SettingsModal
            title={
              book?.ended && (!solo || panel === "results")
                ? finalTitle
                : row?.left && panel !== "results"
                  ? t(w, "Exit receipt", "離桌收據")
                  : resultTitle
            }
            w={w}
            close={row?.left ? home : close}
          >
            {!row?.left && !game.casino && (
              <div className="log-nav">
                <button onClick={() => setPanel("log")}>
                  {t(w, "Action log", "行動紀錄")}
                </button>
                <button onClick={() => setPanel("history")}>
                  {t(w, "History", "紀錄")}
                </button>
              </div>
            )}
            {row?.left && (!book?.ended || solo) && panel !== "results" ? (
              <>
                <Receipt w={w} s={snapshot} />
                <button onClick={() => setPanel("results")}>
                  {t(w, "View full results", "查看完整戰績")}
                </button>
              </>
            ) : (
              <Results
                game={game}
                s={
                  solo && !row?.left ? { ...snapshot, paused: true } : snapshot
                }
                w={w}
                away={game.away}
                lost={lost}
                live={!row?.left}
              />
            )}
            {row?.left && session && seat === 0 && !book?.ended && (
              <>
                <p>{w.host}</p>
                <button
                  disabled={busy || session.pending}
                  onClick={() => {
                    void room.hostCommand("return");
                    close();
                  }}
                >
                  {w.buy} · 5,000
                </button>
              </>
            )}
            {row?.left && (
              <button className="primary" onClick={home}>
                {w.home}
              </button>
            )}
          </SettingsModal>
        )}
        {panel === "mix" && (
          <SettingsModal title={w.custom} close={close} w={w}>
            <MixEditor w={w} mix={mix} update={updateMix} />
            <button
              className="primary"
              disabled={mix.order.length < 2}
              onClick={() => startSolo("mixed")}
            >
              {w.playNow}
            </button>
          </SettingsModal>
        )}
        {panel === "guide" && (
          <SettingsModal title={w.rules} close={close} w={w}>
            <div
              className="selection"
              style={{
                backgroundImage:
                  "url(" +
                  base +
                  "/art/" +
                  modes.indexOf(selectedGame) +
                  ".svg)",
              }}
            />
            <Guide v={selectedGame} w={w} />
            <p>
              {w.seats} · {w.play}
            </p>
            {selectedGame !== "blackjack" && selectedGame !== "baccarat" && (
              <SoloSetup w={w} mode={selectedGame} />
            )}
            <button className="primary" onClick={() => soloPlay(selectedGame)}>
              <Icon name="play" />
              {t(w, "Play solo", "單人遊戲")}
            </button>
            <button onClick={() => create(selectedGame)}>
              <Icon name="group" />
              {t(w, "Play with friends", "與朋友玩")}
            </button>
          </SettingsModal>
        )}
        {panel === "rules" && (
          <SettingsModal title={w.rules} w={w} close={close}>
            {([...variants, "mixed", "blackjack", "baccarat"] as const).map(
              (v) => (
                <Guide key={v} v={v} w={w} />
              ),
            )}
            <p>{w.scale}</p>
          </SettingsModal>
        )}
        {(panel === "join" || panel === "room") && hosting && (
          <SettingsModal title={w.roomTitle} w={w} close={close}>
            <p>
              {t(
                w,
                "You are still hosting. Return to the room to finish it before starting another room.",
                "你仍是房主，請返回並結束房間，才開啟另一房間。",
              )}
            </p>
            <button
              onClick={() => {
                showLobby(false);
                close();
              }}
            >
              {w.resume} {background?.code}
            </button>
          </SettingsModal>
        )}
        {panel === "room" && !session && !hosting && (
          <SettingsModal pending={busy} title={w.create} w={w} close={close}>
            <p>{error ? w.roomOffline : w.friendsInfo}</p>
            <small>
              {t(
                w,
                "Practice room · Chips stay at this table",
                "練習房間 · 籌碼只限本桌使用",
              )}
            </small>
            <label>
              {w.game}
              <select
                value={selectedGame}
                disabled={busy}
                onChange={(e) => selectGame(e.target.value as Mode)}
              >
                {([...variants, "mixed", "blackjack", "baccarat"] as const).map(
                  (v) => (
                    <option key={v} value={v}>
                      {gameName(w, v)}
                    </option>
                  ),
                )}
              </select>
            </label>
            {selectedGame === "mixed" && (
              <MixEditor w={w} mix={mix} update={updateMix} />
            )}
            <button
              className="primary"
              disabled={
                busy || (selectedGame === "mixed" && mix.order.length < 2)
              }
              onClick={() => enter()}
            >
              {busy ? w.sending : w.create}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                room.clearError();
                setPanel("join");
              }}
            >
              {w.join}
            </button>
            {err}
          </SettingsModal>
        )}
        {panel === "join" && !session && !hosting && (
          <SettingsModal pending={busy} title={w.join} w={w} close={close}>
            <small>
              {t(
                w,
                "Practice room · Chips stay at this table",
                "練習房間 · 籌碼只限本桌使用",
              )}
            </small>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.length === 6) void enter(draft);
              }}
            >
              <label>
                {w.link}
                <input
                  autoFocus
                  value={draft}
                  maxLength={6}
                  placeholder="ABC123"
                  autoComplete="off"
                  onChange={(e) => setDraft(normalizeRoomCode(e.target.value))}
                />
              </label>
              {err}
              <button className="primary" disabled={busy || draft.length !== 6}>
                {busy ? w.sending : w.join}
              </button>
            </form>
          </SettingsModal>
        )}
        {panel === "invite" && session && (
          <SettingsModal title={w.invite} w={w} close={close}>
            <p>{error ? w.roomOffline : w.roomConnected}</p>
            <Invite w={w} code={session.code} />
          </SettingsModal>
        )}
        {panel === "exit" && game && (
          <SettingsModal title={w.leave} w={w} close={close}>
            {session && (
              <>
                <p>
                  {w.exit} · {session.code}
                </p>
                <button onClick={home} disabled={busy}>
                  {t(w, "Disconnect & resume later", "暫離，稍後返回")}
                </button>
              </>
            )}
            <p>
              {session
                ? t(
                    w,
                    "Cash out your play chips and release your seat after all wagers settle. The room stays open.",
                    "結算後取出遊戲籌碼並釋放座位，房間保持開放。",
                  )
                : w.soloExit}{" "}
              {game.casino &&
                started(game) &&
                t(
                  w,
                  "Keep playing until this hand settles.",
                  "請繼續完成本局。",
                )}
            </p>
            {session && seat === 0 && (
              <p>
                {t(
                  w,
                  "Keep this tab open to host from the lobby. Disconnecting pauses the room until you return.",
                  "可在大廳繼續主持，請保持此分頁開啟。離線後房間會暫停，直至你返回。",
                )}
              </p>
            )}
            {!game.casino && started(game) && (
              <ExitNow
                {...{ game, seat, w }}
                disabled={busy || !!session?.pending || !row || !!row.autoLeave}
                leave={() => void immediateExit()}
              />
            )}
            <button
              className="primary"
              disabled={
                busy || session?.pending || !row || row.leaving || book?.ending
              }
              onClick={() => finish(false)}
            >
              {started(game)
                ? t(w, "Leave after this hand", "本局後離桌")
                : t(w, "Leave table", "離開牌桌")}
            </button>
            {session && seat === 0 && (
              <button
                className="fold"
                disabled={busy || session.pending || book?.ending}
                onClick={() => setPanel("confirmEnd")}
              >
                {t(w, "End session for everyone", "結束所有人的牌局")}
              </button>
            )}
            <button onClick={close}>{w.back}</button>
          </SettingsModal>
        )}
        {panel === "confirmEnd" && (
          <SettingsModal
            title={t(w, "End session?", "結束牌局？")}
            w={w}
            close={close}
          >
            <p>
              {t(
                w,
                "Settle this round, stop dealing and show everyone the final standings.",
                "結算本局後停止發牌，並顯示最終排名。",
              )}
            </p>
            <button
              className="fold"
              disabled={busy || session?.pending}
              onClick={() => finish(true)}
            >
              {t(w, "Confirm end", "確認結束")}
            </button>
            <button onClick={close}>{w.back}</button>
          </SettingsModal>
        )}
        {panel === "confirmBet" &&
          risk &&
          game?.toAct === seat &&
          turnId(game) === actionTurn &&
          hero && (
            <SettingsModal title={w.all + "?"} w={w} close={close}>
              <AllIn game={game} seat={seat} action={risk} w={w} />
              <button className="primary" onClick={() => act(risk, true)}>
                {w.all}
              </button>
              <button onClick={close}>{w.back}</button>
            </SettingsModal>
          )}
        {panel === "raise" &&
          game &&
          turnId(game) === actionTurn &&
          hero &&
          game.toAct === seat && (
            <SettingsModal
              title={game.currentBet ? w.raise : w.bet}
              w={w}
              close={close}
            >
              <BettingControls game={game} seat={seat} w={w} place={act} />
            </SettingsModal>
          )}
      </main>
    </TurnAlert.Provider>
  );
}

export function useCountdown(deadline: number | undefined, offset: number) {
  const [sample, setSample] = useState(() => ({ deadline, now: Date.now() }));
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(
      () => setSample({ deadline, now: Date.now() }),
      200,
    );
    return () => clearInterval(timer);
  }, [deadline]);
  if (!deadline || sample.deadline !== deadline) return 0;
  return Math.max(0, Math.ceil((deadline - sample.now - offset) / 1000));
}
type TableProps = {
  zoom?: (seat: number) => void;
  turnSeconds?: number;
  dealRemaining?: number;
  boundary?: ReactNode;
  lost: number[];
  game: GameState;
  seat: number;
  offset: number;
  online: boolean;
  w: Words;
  lang: Lang;
  blocked: string;
  act: (a: HeroAction) => void;
  next: (buy: boolean) => void;
  raise: () => void;
  reset: () => void;
  invite: () => void;
};
export function PokerTable({
  boundary,
  zoom,
  turnSeconds,
  dealRemaining,
  lost,
  offset,
  game: g,
  seat,
  online,
  w,
  lang,
  blocked,
  act,
  next,
  raise,
  reset,
  invite,
}: TableProps) {
  const { p: preferences } = usePrefs();
  const chips = units(g, preferences.units);
  const shared = useCountdown(g.deadline, offset);
  const countdown = dealRemaining ?? shared;
  const [picked, setPicked] = useState<number[]>([]);
  const hero = g.players[seat],
    turn = g.toAct === seat,
    draw = g.street === "draw",
    done = g.street === "showdown",
    waiting = done && !g.winners.length;
  const live = g.players.filter((p) => !p.sittingOut && p.stack > 0).length;
  const reveal =
    done &&
    g.players.filter((p) => !p.folded && p.hole.length).length > 1 &&
    hero.hole.length > 0;
  const name = (id: number) =>
    id === seat
      ? w.you
      : (current(g.ledger, id)?.name ??
        (online
          ? (g.ledger?.people.findLast((r) => r.seat === id)?.name ??
            w.player + " " + (id + 1))
          : g.players[id].nameEn));
  const wins = new Set(
    g.winners.flatMap((id) => {
      const hole = g.players[id].hole;
      if (!reveal && id !== seat) return [];
      return (
        g.variant === "draw" ? hole : winningFive(g.variant, hole, g.board).best
      ).map(cardId);
    }),
  );
  const marker = (id: number) => (
    <span className="markers">
      {g.bringInSeat === id && g.street === "third" && (
        <b aria-label={w.bring}>BI</b>
      )}
      {g.dealer === id && <b aria-label={w.deal}>D</b>}
      {g.sbSeat === id && <b aria-label={w.sb}>SB</b>}
      {g.bbSeat === id && <b aria-label={w.bb}>BB</b>}
    </span>
  );
  const bet = (id: number) =>
    g.players[id].bet > 0 ? (
      <span
        key={g.players[id].bet}
        className="wager"
        aria-label={w.betLabel + " " + g.players[id].bet}
      >
        <ChipStack />
        {chips(g.players[id].bet)}
      </span>
    ) : null;
  const call = Math.min(hero.stack, toCallAmount(g, seat));
  const paused = !online && g.paused;
  const canPick = draw && turn && !blocked && !paused;
  const warning = turnSeconds !== undefined && turnSeconds <= 5;
  const fallback = turn ? automaticAction(g).type : null;
  const timing =
    turnSeconds === undefined
      ? t(w, "Unlimited", "不限時")
      : turnSeconds +
        w.seconds +
        (warning
          ? " → " +
            (fallback === "draw"
              ? w.pat
              : fallback === "fold"
                ? w.fold
                : w.check)
          : "");
  const away = g.away?.includes(seat);
  const status =
    blocked ||
    ((done || !online) && g.paused
      ? online
        ? w.paused
        : t(w, "Paused", "暫停")
      : done && (g.deadline || dealRemaining !== undefined)
        ? w.next + " · " + countdown + w.seconds
        : "") ||
    (waiting
      ? w.waiting
      : done
        ? !hero.stack
          ? w.out
          : live < 2
            ? online
              ? w.ready
              : w.end
            : w.showdown
        : !hero.hole.length
          ? w.late
          : turn
            ? draw
              ? w.pick
              : w.yourTurn
            : w.wait + " " + name(g.toAct!));
  function controls() {
    if (blocked) return null;
    if (paused)
      return (
        <button className="primary" onClick={() => next(false)}>
          {w.resume}
        </button>
      );
    if (done) {
      if (boundary) return boundary;
      if (!hero.stack)
        return (
          <button className="primary" onClick={() => next(true)}>
            {w.buy} · {chips(g.solo ? BB * g.solo.buyIn : STARTING_STACK)}
          </button>
        );
      if (online && seat !== 0)
        return (
          <button onClick={() => next(false)}>
            {away ? w.backIn : w.away}
          </button>
        );
      if (live < 2)
        return (
          <button onClick={online ? invite : reset}>
            {online ? w.invite : w.reset}
          </button>
        );
      if (!waiting)
        return (
          <button className="primary" onClick={() => next(false)}>
            {g.paused ? w.resume : w.pause}
          </button>
        );
      return null;
    }
    if (!turn) return null;
    if (draw)
      return (
        <>
          <button onClick={() => act({ type: "draw", discard: [] })}>
            {w.pat}
          </button>
          <button
            className="primary"
            disabled={!picked.length}
            onClick={() => act({ type: "draw", discard: picked })}
          >
            {w.discard} {picked.length || ""}
          </button>
        </>
      );
    return (
      <>
        <button className="fold" onClick={() => act({ type: "fold" })}>
          {w.fold}
        </button>
        <button
          className="call"
          onClick={() => act({ type: call ? "call" : "check" })}
        >
          {call ? w.call + " " + chips(call) : w.check}
        </button>
        {canRaise(g, seat) && (
          <button className="primary" onClick={raise}>
            {g.currentBet ? w.raise : w.bet}
          </button>
        )}
      </>
    );
  }
  return (
    <>
      <div
        className={"board " + g.variant + (online ? " online" : " practice")}
      >
        <div className="felt" />
        <div className={"pot" + (done ? " paid" : "")} aria-live="polite">
          <div className="stamp">
            <Brand />
          </div>
          {waiting ? (
            <>
              <strong>
                {g.players.filter((p) => !p.sittingOut).length} / 6
              </strong>
              <small>{w.joined}</small>
            </>
          ) : (
            <>
              <strong>
                <ChipStack />
                <small>{done ? w.paid : t(w, "Pot", "底池")}</small>
                {chips(
                  done
                    ? (g.awards?.reduce((n, a) => n + a.amount, 0) ?? 0)
                    : potTotal(g),
                )}
              </strong>
              {(g.variant === "holdem" || g.variant === "omaha") && (
                <div className="community">
                  {Array.from({ length: 5 }, (_, i) =>
                    g.board[i] ? (
                      <PlayingCard
                        key={cardId(g.board[i])}
                        card={g.board[i]}
                        order={i}
                        winning={wins.has(cardId(g.board[i]))}
                      />
                    ) : (
                      <i key={i} />
                    ),
                  )}
                </div>
              )}
              <div className="phase">
                {done
                  ? lang === "zh"
                    ? g.winnerTextZh
                    : g.winnerTextEn
                  : w[g.street]}
              </div>
              {g.variant === "draw" && !done && (
                <small>{g.drawsLeft ? w.drawOne : w.drawZero}</small>
              )}
            </>
          )}
        </div>
        {g.players
          .filter((p) => p.id !== seat && (online || !p.sittingOut))
          .map((p) => (
            <PlayerSeat
              key={p.id}
              id={p.id}
              {...{ g, w, seat, reveal, online, wins }}
              zoom={() => zoom?.(p.id)}
              name={name(p.id)}
              lost={lost.includes(p.id)}
              marker={marker(p.id)}
              bet={bet(p.id)}
            />
          ))}
        <div
          className={
            "hero" +
            (turn ? " active" : "") +
            (g.winners.includes(seat) ? " winner" : "")
          }
        >
          {g.variant === "stud" ? (
            <StudHand
              dealt={hero.hole}
              wins={wins}
              w={w}
              revealed={reveal && !hero.folded}
            />
          ) : (
            <div className="hand">
              {displayHand(hero.hole).map(({ card, index }, order) => (
                <div className="slot" key={cardId(card)}>
                  <PlayingCard
                    card={card}
                    order={order}
                    winning={wins.has(cardId(card))}
                    selected={canPick && picked.includes(index)}
                    onClick={
                      canPick
                        ? () =>
                            setPicked((prev) =>
                              prev.includes(index)
                                ? prev.filter((i) => i !== index)
                                : [...prev, index],
                            )
                        : undefined
                    }
                  />
                </div>
              ))}
            </div>
          )}
          <div className="identity">
            <Portrait seat={current(g.ledger, seat)?.avatar ?? 0} />
            {marker(seat)}
            {w.you}
            <b>{chips(hero.stack)}</b>
            {turn && turnSeconds !== undefined && (
              <span className={warning ? "seconds warning" : "seconds"}>
                {turnSeconds}
                {w.seconds}
              </span>
            )}
            {bet(seat)}
          </div>
        </div>
      </div>
      <footer>
        {g.notice?.seat === seat && (
          <TurnNotice
            key={g.notice.hand + "-" + g.notice.serial}
            w={w}
            notice={g.notice}
          />
        )}
        <div role="status" className={turn ? "on-turn" : ""}>
          {done &&
            g.awards?.map((a) => (
              <span className="award" key={a.seat}>
                {name(a.seat)} +{chips(a.amount)} ·{" "}
              </span>
            ))}
          {countdown > 0 && (
            <CountdownTimer seconds={countdown} total={g.dealSeconds ?? 5} />
          )}
          {status}{" "}
          {turn && !paused && (
            <span className={warning ? "turn-time warning" : "turn-time"}>
              {" "}
              · {timing}
            </span>
          )}
          {!done && (
            <small>
              {hero.folded
                ? w.folded
                : hero.allIn
                  ? w.all
                  : currentLabel(g, seat, lang === "zh")}
            </small>
          )}
        </div>
        <div className="actions">{controls()}</div>
      </footer>
    </>
  );
}

function TurnNotice({
  w,
  notice: n,
}: {
  w: Words;
  notice: NonNullable<GameState["notice"]>;
}) {
  const [hidden, hide] = useState(false);
  return hidden ? null : (
    <button className="turn-notice" onClick={() => hide(true)}>
      {w.hand} {n.hand} ·{" "}
      {n.source === "timeout"
        ? t(w, "Time expired", "時間已到")
        : n.source === "leave"
          ? w.leave
          : t(w, "Disconnected", "已斷線")}{" "}
      ·{" "}
      {n.action === "standpat"
        ? w.patDone
        : n.action === "fold"
          ? w.folded
          : t(w, "Checked", "已過牌")}{" "}
      ×
    </button>
  );
}
function StudHand({
  dealt,
  wins,
  w,
  revealed,
}: {
  dealt: Card[];
  wins: Set<string>;
  w: Words;
  revealed: boolean;
}) {
  if (!dealt.length) return null;
  const { exposed, concealed } = studRows(dealt);
  function row(cards: Card[], down: boolean) {
    const label = !down
      ? w.up
      : revealed
        ? t(w, "Revealed", "已公開")
        : t(w, "Private", "暗牌");
    const description = !down
      ? t(w, "Visible to everyone at the table", "所有玩家均可看見")
      : revealed
        ? t(w, "Revealed at showdown", "已在攤牌時公開")
        : t(w, "Only you can see these cards", "只有你能看見這些牌");
    return (
      <div
        className="stud-row"
        role="group"
        aria-label={label + " · " + description}
      >
        <span className="stud-label" aria-hidden>
          {down && !revealed && <Icon name="lock" size={13} />}
          {label}
        </span>
        <div className="stud-cards">
          {cards.map((card, i) => (
            <PlayingCard
              key={cardId(card)}
              card={card}
              order={i}
              winning={wins.has(cardId(card))}
            />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="hand stud-hand">
      {row(exposed, false)}
      {row(concealed, true)}
    </div>
  );
}

function ChipStack() {
  return <i aria-hidden className="chip-stack" />;
}
function GameTransition({ game, w }: { game: GameState; w: Words }) {
  return (
    <div role="status" className="transition">
      <strong>{gameName(w, game.variant)}</strong>
      <small>{w[`${game.variant}Short`]}</small>
    </div>
  );
}
function VisibleCards({
  p,
  reveal,
  w,
  wins,
}: {
  p: GameState["players"][number];
  reveal: boolean;
  w: Words;
  wins?: Set<string>;
}) {
  const visible = reveal ? p.hole : upcards(p.hole);
  const back = (i: number) => (
    <i
      key={i}
      className="back"
      role="img"
      aria-label={t(w, "Concealed", "暗牌")}
    />
  );
  return (
    <>
      {!reveal && [0, 1].map(back)}
      {visible.map((c) => (
        <PlayingCard key={cardId(c)} card={c} winning={wins?.has(cardId(c))} />
      ))}
      {!reveal && p.hole.length === 7 && back(6)}
    </>
  );
}
function CardZoom({
  g,
  id,
  seat,
  w,
  close,
}: {
  g: GameState;
  id: number;
  seat: number;
  w: Words;
  close: () => void;
}) {
  const p = g.players[id];
  const reveal =
    g.street === "showdown" &&
    g.players[seat].hole.length > 0 &&
    g.players.filter((x) => !x.folded && x.hole.length).length > 1;
  return (
    <SettingsModal
      title={current(g.ledger, id)?.name ?? p.nameEn}
      w={w}
      close={close}
    >
      <div className="card-zoom">
        {p.hole.length && !p.folded && (g.variant === "stud" || reveal) ? (
          <VisibleCards {...{ p, reveal, w }} />
        ) : (
          w.folded
        )}
      </div>
    </SettingsModal>
  );
}
function PlayerSeat({
  g,
  id,
  w,
  seat,
  reveal,
  online,
  wins,
  name,
  zoom,
  lost,
  marker,
  bet,
}: {
  g: GameState;
  id: number;
  w: Words;
  seat: number;
  reveal: boolean;
  online: boolean;
  wins: Set<string>;
  name: string;
  zoom: () => void;
  lost: boolean;
  marker: ReactNode;
  bet: ReactNode;
}) {
  const chips = units(g, usePrefs().p.units);
  const p = g.players[id],
    entry = current(g.ledger, id),
    done = g.street === "showdown";
  const vacant = !entry && p.sittingOut;
  const face = (reveal || g.variant === "stud") && !p.folded && p.hole.length;
  const action = p.lastAction;
  const state = lost
    ? w.lost
    : p.sittingOut
      ? w.sit
      : p.folded
        ? w.folded
        : done && !p.stack
          ? w.out
          : p.allIn && !done
            ? w.all
            : p.drew != null && !done
              ? p.drew
                ? w.drawn + " " + p.drew
                : w.patDone
              : action === "allin"
                ? w.all
                : action === "standpat"
                  ? w.patDone
                  : action
                    ? w[action]
                    : "";
  const winner = g.winners.includes(id) && !!p.hole.length;
  return (
    <div
      className={[
        "seat",
        "pos" +
          (online || !g.solo
            ? (id - seat + 6) % 6
            : [[], [3], [2, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 4, 5]][
                g.solo.opponents
              ][id - 1]),
        g.toAct === id ? "active" : "",
        winner ? "winner" : "",
        vacant ? "vacant" : "",
        p.folded ? "folded" : "",
        lost ? "offline" : "",
      ].join(" ")}
    >
      {vacant && online ? (
        <span>{w.empty}</span>
      ) : (
        <>
          {face ? (
            <button
              className="shown"
              onClick={zoom}
              aria-label={
                t(w, "Enlarge visible cards", "放大已公開牌面") + " · " + name
              }
            >
              <VisibleCards {...{ p, reveal, w, wins }} />
            </button>
          ) : (
            !!p.hole.length &&
            !p.folded &&
            !done && (
              <div className="backs">
                {p.hole.map((_, i) => (
                  <i className="back" key={i} />
                ))}
              </div>
            )
          )}
          <div className="plate">
            <Portrait seat={entry?.avatar ?? id} />
            {marker}
            <span title={name}>{name}</span>
            <b>{chips(p.stack)}</b>
          </div>
          <small>
            {winner ? w.winner : state} {bet}
          </small>
        </>
      )}
    </div>
  );
}

function CrystalGame({
  c,
  lang,
  change,
}: {
  c: WalletClient;
  lang: Lang;
  change: (l: Lang) => void;
}) {
  const w = strings[lang];
  const a = c.account!,
    table = a.table;
  const [panel, show] = useState<
    | "wallet"
    | "settings"
    | "exit"
    | "zoom"
    | "log"
    | "results"
    | "raise"
    | "rebuy"
    | "invite"
    | "end"
    | "risk"
  >();
  const [risk, setRisk] = useState<HeroAction>();
  const [zoomSeat, zoom] = useState(0);
  const { p } = usePrefs();
  const [panelTurn, bindTurn] = useState("");
  const close = () => show(undefined);
  useEffect(() => {
    if (table?.game.ledger) {
      rememberCards(table.game, table.me);
      saveHistory({
        me: table.me,
        ledger: table.game.ledger,
        at: table.time,
        paused: !!table.game.paused,
        pending: started(table.game),
      });
    }
    if (!a.lastReceipt) return;
    const { ledger, me } = a.lastReceipt;
    saveHistory({
      ledger,
      me,
      at: ledger.people.find((r) => r.id === me)?.left ?? Date.now(),
      pending: false,
      paused: false,
    });
  }, [a.lastReceipt, table]);
  if (!table)
    return (
      <main className="lobby">
        <SettingsModal
          title={t(w, "Return to wallet", "退回錢包")}
          w={w}
          close={c.home}
        >
          {a.lastReceipt && (
            <Receipt
              w={w}
              s={{
                ...a.lastReceipt,
                at: a.lastReceipt.ledger.people.find(
                  (r) => r.id === a.lastReceipt!.me,
                )!.left!,
                pending: false,
                paused: false,
              }}
            />
          )}
          <p>
            {t(w, "Available balance", "可用餘額")} · {chips(a.available)}
          </p>
          <button className="primary" onClick={c.home}>
            {w.home}
          </button>
          <PlayOnly w={w} />
        </SettingsModal>
      </main>
    );
  const { game: g, seat, me, version } = table,
    ledger = g.ledger!,
    session = ledger.id;
  const row = current(ledger, seat)!,
    hero = g.players[seat];
  const status = c.busy
    ? w.sending
    : c.pending
      ? w.pending
      : c.error === "offline"
        ? walletError(w, c.error)
        : "";
  const act = (action: HeroAction, ok = false) => {
    if (
      p.confirm &&
      !ok &&
      ((action.type === "call" && toCallAmount(g, seat) >= hero.stack) ||
        ("amount" in action && action.amount === hero.bet + hero.stack))
    ) {
      bindTurn(turnId(g));
      setRisk(action);
      show("risk");
      return;
    }
    close();
    void c.execute({ kind: "move", session, version, action });
  };
  const command = (kind: "exit" | "end" | "away" | "pause") => {
    close();
    void c.execute({ kind, session, version });
  };
  const away = g.away?.includes(seat);
  const wallet = t(w, "Wallet", "錢包");
  const returning = ledger.ending || row.leaving;
  return (
    <TurnAlert.Provider
      value={
        g.toAct === seat && panel !== "raise" && panel !== "risk" ? (
          <button className="turn-return" aria-live="polite" onClick={close}>
            {w.yourTurn} ·{" "}
            {t(w, "Unlimited · Back to table", "不限時 · 返回牌桌")}
          </button>
        ) : null
      }
    >
      <main className={"playing" + (g.mix ? " mixed" : "")} style={crystalArt}>
        <header>
          <button
            aria-label={w.leave}
            className="quiet"
            onClick={() => show("exit")}
          >
            <Icon name="back" />
            <Brand />
          </button>
          <div className="title">
            <b>{gameName(w, g.variant)}</b>
            <small>
              {table.code} · {g.handNo ? w.hand + " " + g.handNo : w.waiting}
            </small>
            {g.mix && (
              <span className="mix-status">
                {w.mixed} · {g.mix.hand}/{g.mix.limit} →{" "}
                {gameName(w, g.mix.next)}
              </span>
            )}
          </div>
          <nav>
            <button className="results-button" onClick={() => show("results")}>
              {t(w, "Results", "戰績")}
            </button>
            <button aria-label={w.invite} onClick={() => show("invite")}>
              <Icon name="group" />
            </button>
            <button aria-label={wallet} onClick={() => show("wallet")}>
              <Icon name="wallet" />
            </button>
            <button aria-label={w.settings} onClick={() => show("settings")}>
              <Icon name="settings" />
            </button>
          </nav>
        </header>
        <PokerTable
          key={g.handNo}
          zoom={(id) => {
            zoom(id);
            show("zoom");
          }}
          game={g}
          w={w}
          seat={seat}
          offset={c.offset}
          online
          lang={lang}
          lost={[]}
          act={act}
          blocked={status}
          next={(buy) =>
            buy
              ? show("rebuy")
              : command(table.host && !away ? "pause" : "away")
          }
          raise={() => {
            bindTurn(turnId(g));
            show("raise");
          }}
          reset={c.home}
          invite={() => show("invite")}
          boundary={
            <>
              {!hero.stack && !returning && (
                <button className="primary" onClick={() => show("rebuy")}>
                  {w.buy} · 5,000
                </button>
              )}
              <button onClick={() => command("away")}>
                {away ? w.backIn : w.away}
              </button>
              {g.handNo === 0 ? (
                <button className="primary" onClick={() => show("invite")}>
                  {w.invite}
                </button>
              ) : (
                table.host && (
                  <button onClick={() => command("pause")}>
                    {g.paused ? w.resume : w.pause}
                  </button>
                )
              )}
            </>
          }
        />
        {returning && (
          <div className="pending">
            {t(w, "Pending return · Finish this hand", "待退回 · 請完成本局")}
          </div>
        )}
        {!panel && ((c.notice && g.toAct !== seat) || c.pending || c.error) && (
          <button
            className="caption cr-notice"
            onClick={() => {
              if (g.toAct !== seat) c.dismiss();
              show("wallet");
            }}
          >
            {c.notice && g.toAct !== seat
              ? giftText(w, c.notice)
              : walletError(w, c.pending ? "pending" : c.error)}
          </button>
        )}
        {(panel === "wallet" || panel === "rebuy") && (
          <SettingsModal w={w} title={wallet} pending={c.busy} close={close}>
            <CrystalWallet
              w={w}
              client={c}
              canEnter={false}
              initial={panel === "rebuy" ? "rebuy" : "main"}
              close={close}
            />
          </SettingsModal>
        )}
        {panel === "raise" && g.toAct === seat && panelTurn === turnId(g) && (
          <SettingsModal
            title={g.currentBet ? w.raise : w.bet}
            w={w}
            close={close}
          >
            <BettingControls game={g} w={w} seat={seat} place={act} />
          </SettingsModal>
        )}
        {panel === "risk" &&
          risk &&
          g.toAct === seat &&
          panelTurn === turnId(g) && (
            <SettingsModal title={w.all + "?"} w={w} close={close}>
              <AllIn game={g} seat={seat} action={risk} w={w} />
              <button className="primary" onClick={() => act(risk, true)}>
                {w.all}
              </button>
              <button onClick={close}>{w.back}</button>
            </SettingsModal>
          )}
        {panel === "settings" && (
          <SettingsModal title={w.settings} w={w} close={close}>
            <WalletButton w={w} open={() => show("wallet")} />
            <Settings game={g} w={w} change={change} lang={lang} />
          </SettingsModal>
        )}
        {panel === "zoom" && (
          <CardZoom g={g} id={zoomSeat} seat={seat} w={w} close={close} />
        )}
        {panel === "log" && (
          <SettingsModal
            title={t(w, "Action log", "行動紀錄")}
            w={w}
            close={close}
          >
            <ActionLog g={g} w={w} me={me} />
            <button onClick={() => show("results")}>
              {t(w, "Results", "戰績")}
            </button>
          </SettingsModal>
        )}
        {panel === "results" && (
          <SettingsModal title={t(w, "Results", "戰績")} w={w} close={close}>
            <button onClick={() => show("log")}>
              {t(w, "Action log", "行動紀錄")}
            </button>
            <Results
              s={{
                ledger,
                me,
                at: table.time,
                paused: !!g.paused,
                pending: started(g),
              }}
              w={w}
              game={g}
              away={g.away}
              lost={[]}
              live
            />
          </SettingsModal>
        )}
        {panel === "invite" && (
          <SettingsModal title={w.invite} w={w} close={close}>
            <p>
              {t(
                w,
                "Crystal table · Open Wallet → Play with friends. Buy-in is 5,000 Crystals.",
                "水晶牌桌 · 請在錢包 → 與朋友同玩輸入此編號。買入金額為 5,000 水晶。",
              )}
            </p>
            <b className="code">{table.code}</b>
            <ShareCrystal
              w={w}
              target={{ kind: "crystalRoom", id: table.code }}
            />
            <PlayOnly w={w} />
          </SettingsModal>
        )}
        {panel === "exit" && (
          <SettingsModal
            title={t(w, "Return to wallet", "退回錢包")}
            w={w}
            close={close}
          >
            <p>
              {t(
                w,
                "Chips return to your wallet once the current hand settles.",
                "本局結算後，剩餘籌碼將退回錢包。",
              )}
            </p>
            {started(g) && (
              <ExitNow
                game={g}
                seat={seat}
                w={w}
                disabled={!!status || !!row.autoLeave}
                leave={async () => {
                  const accepted = await c.execute({
                    kind: "leaveNow",
                    session,
                    version,
                  });
                  if (accepted) {
                    close();
                    c.home();
                  }
                }}
              />
            )}
            <button
              className="primary"
              disabled={!!status || !!returning}
              onClick={() => command("exit")}
            >
              {started(g)
                ? t(w, "Leave after this hand", "本局後離桌")
                : t(w, "Return to wallet", "退回錢包")}
            </button>
            {table.host && (
              <button
                className="fold"
                disabled={!!status || !!ledger.ending}
                onClick={() => show("end")}
              >
                {t(w, "End session for everyone", "結束所有人的牌局")}
              </button>
            )}
            <button onClick={c.home}>
              {t(w, "Disconnect & resume later", "暫離，稍後返回")}
            </button>
            <PlayOnly w={w} />
          </SettingsModal>
        )}
        {panel === "end" && (
          <SettingsModal
            title={t(w, "End session?", "結束牌局？")}
            w={w}
            close={close}
          >
            <p>
              {t(
                w,
                "All remaining stacks will return after the last hand settles.",
                "本局結算後，所有玩家剩餘的籌碼將退回錢包。",
              )}
            </p>
            <button
              className="fold"
              disabled={!!status}
              onClick={() => command("end")}
            >
              {t(w, "Confirm end", "確認結束")}
            </button>
            <PlayOnly w={w} />
          </SettingsModal>
        )}
      </main>
    </TurnAlert.Provider>
  );
}
