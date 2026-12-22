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
import { RoomRules } from "./PracticeRules";
import { defaults as roomDefaults } from "@/lib/practiceRules";
import { position, tableInfo } from "@/lib/tableInfo";
import { BetPanel } from "./BetPanel";
import { preAction, type PreAction } from "@/lib/betting";
import { useDealPresentation } from "./useDealPresentation";
import {
  practiceKey,
  unpackPractice,
  type SavedClock,
} from "@/lib/practiceSave";
import { useSoloClock } from "./useSoloClock";
import { exitSolo, playOut, rabbit, topUp } from "@/lib/exit";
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
  currentLabel,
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
  | "newSolo"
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
export { BettingControls } from "./BetPanel";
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
  const inviteCode = hydrated
    ? (new URLSearchParams(location.search).get("room") ?? "")
    : "";
  const code = /^[a-z0-9]{6}$/i.test(inviteCode)
    ? normalizeRoomCode(inviteCode)
    : "";
  const { p, update } = usePrefs();
  const [checkpoint, offer] = useState(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = sessionStorage.getItem(practiceKey);
      if (raw) return unpackPractice(raw);
    } catch {
      return "invalid" as const;
    }
  });
  const [restoredClock, restoreClock] = useState<SavedClock>();
  const clearSolo = () => {
    try {
      sessionStorage.removeItem(practiceKey);
    } catch {}
    offer(undefined);
    restoreClock(undefined);
  };
  const [solo, rawSolo] = useState<GameState | null>(null);
  const [chosenPanel, setPanel] = useState<Panel | null>();
  const [editedCode, setDraft] = useState<string>();
  const draft = editedCode ?? code;
  const [fixedStud, fixed] = useState(false),
    [fastFold, fast] = useState(false),
    [surrender, allowSurrender] = useState(false);
  const [selectedGame, selectGame] = useState<Mode>("holdem");
  const [rules, setRules] = useState(roomDefaults);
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
  const startSolo = (v: Mode, replace = false) => {
    if (checkpoint && checkpoint !== "invalid" && !replace) {
      selectGame(v);
      setPanel("newSolo");
      return;
    }
    clearSolo();
    if (!background) room.leave();
    setChat([]);
    const fresh = createTable(v, false, mix, undefined, undefined, p.solo);
    fresh.dealSeconds = p.delay;
    if (v === "stud") fresh.fixedStud = fixedStud;
    if (fresh.casino?.kind === "blackjack") fresh.casino.surrender = surrender;
    if (fresh.solo) fresh.fastFold = fastFold;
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
    .filter(([, stamp]) => now - stamp > (game?.rules?.disconnect ?? 25) * 1000)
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
  const deal = useDealPresentation(game, seat, session ? room.offset : 0);
  const cue = !deal.ready
    ? undefined
    : game?.casino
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
  const [actionTurn, setActionTurn] = useState("");
  const obsolete =
    (chosenPanel === "raise" || chosenPanel === "confirmBet") &&
    (!game || actionTurn !== turnId(game));
  const panel =
    obsolete || (row?.left && chosenPanel !== "results")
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
  const bettingPanel = panel === "raise" || panel === "confirmBet";
  const freeze = !!panel && !bettingPanel;
  const sharedTime = useCountdown(
    game?.rules?.turn && game.toAct === seat ? game.deadline : undefined,
    session ? room.offset : 0,
  );
  const localTimer = useSoloClock(
    solo,
    rawSolo,
    speed,
    freeze || !deal.ready,
    restoredClock,
  );
  const timer = {
    ...localTimer,
    turn:
      session && game?.rules?.turn && game.toAct === seat
        ? sharedTime
        : localTimer.turn,
  };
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
    if (await room.enter(code, selectedGame, mix, rules)) {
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
      !deal.accepts() ||
      busy ||
      suspended ||
      session?.pending ||
      (error && error !== "conflict") ||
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
    else {
      const next = soloStep(game, applyAction(game, seat, a));
      const result =
        game.fastFold && a.type === "fold" ? playOut(next, Date.now()) : next;
      rawSolo((prev) => (prev === game ? result : prev));
    }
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
      setDraft("");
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
    if (!game || !me || busy || !deal.accepts()) return;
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
      clearSolo();
      rawSolo(null);
      setPanel(null);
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
        deal.ready &&
        game &&
        !game.casino &&
        game.toAct === seat &&
        !row?.left ? (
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
                ? game.rules?.turn
                  ? sharedTime + w.seconds
                  : t(w, "Unlimited", "不限時")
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
              <b>
                {gameName(w, game.casino?.kind ?? game.variant)}
                {game.fixedStud ? t(w, " · Fixed", " · 限注") : ""}
              </b>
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
                disabled={!row || !deal.ready}
                onClick={() => setPanel("results")}
              >
                <Icon name="sort" size={16} />
                {resultTitle}
                {deal.ready && row && <span>{signed(w, net(row))}</span>}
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
            join={() => {
              setDraft("");
              setPanel("join");
            }}
            resume={resume}
            rejoin={() => (background ? showLobby(false) : void enter(resume))}
            open={setPanel}
            change={() => change(lang === "zh" ? "en" : "zh")}
          >
            {checkpoint &&
              (checkpoint === "invalid" ? (
                <button className="room-progress" onClick={clearSolo}>
                  {t(
                    w,
                    "This save cannot resume. History keeps recorded results. Unsettled chips remain pending. Dismiss",
                    "無法恢復此存檔。紀錄保留已結算結果，未結算籌碼仍待處理。關閉",
                  )}
                </button>
              ) : (
                <>
                  <button
                    className="room-progress"
                    onClick={() => {
                      const { game: g, clock } = checkpoint;
                      restoreClock(clock);
                      rawSolo(
                        g.casino && clock
                          ? { ...g, deadline: Date.now() + clock.left }
                          : g,
                      );
                      offer(undefined);
                      setPanel(null);
                    }}
                  >
                    {w.resume} · {gameName(w, checkpoint.game.ledger!.mode)} #
                    {checkpoint.game.handNo}
                  </button>
                  <button
                    className="room-progress"
                    onClick={() => {
                      selectGame(checkpoint.game.ledger!.mode);
                      setPanel("newSolo");
                    }}
                  >
                    {t(w, "New session", "新牌局")}
                  </button>
                </>
              ))}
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
            ready={deal.ready}
            interactive={!panel}
            lost={lost}
            showWinner={
              session &&
              game.rules &&
              game.winners.includes(seat) &&
              game.players.filter((p) => p.hole.length && !p.folded).length ===
                1 &&
              game.shownSeat === undefined
                ? () =>
                    void room.submit({ kind: "show", seat, turn: turnId(game) })
                : undefined
            }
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
              if (!deal.accepts()) return;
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
        {panel === "newSolo" && (
          <SettingsModal
            title={t(w, "New session?", "開始新牌局？")}
            close={close}
            w={w}
          >
            <p>
              {t(
                w,
                "Replace the unfinished practice game? History keeps settled results. Pending bets will remain unresolved.",
                "取代未完成的練習？紀錄會保留已結算結果，未完成的下注不會結算。",
              )}
            </p>
            <button
              className="primary"
              onClick={() => startSolo(selectedGame, true)}
            >
              {t(w, "New session", "新牌局")}
            </button>
            <button onClick={close}>{w.back}</button>
          </SettingsModal>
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
            {solo && (
              <a
                href={location.pathname}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t(
                  w,
                  "Open another practice table in a new tab",
                  "在新分頁開啟另一練習桌",
                )}
              </a>
            )}
            {solo?.solo &&
              solo.street === "showdown" &&
              hero &&
              hero.stack > 0 &&
              hero.stack < solo.solo.buyIn * BB && (
                <button
                  onClick={() => {
                    setSolo(topUp(solo));
                    close();
                  }}
                >
                  {t(w, "Top up practice chips", "補充練習籌碼")} +
                  {chips(solo.solo.buyIn * BB - hero.stack)}
                </button>
              )}
            {game?.rules && (
              <RoomRules
                value={game.rules}
                w={w}
                stud={game.variant === "stud"}
              />
            )}
            {game?.rules &&
              seat === 0 &&
              game.street === "showdown" &&
              book?.people
                .filter((r) => r.seat !== 0 && !r.left)
                .map((r) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      void room.hostCommand({ remove: r.id });
                      close();
                    }}
                  >
                    {t(w, "Return chips & remove", "退回籌碼並移除")} · {r.name}
                  </button>
                ))}
            <small>
              {t(
                w,
                "Keyboard shortcuts · X check, C call, F fold, R size. Tap a pre-action again to cancel. Call up to includes all-in.",
                "快捷鍵 · X 過牌、C 跟注、F 棄牌、R 調整注碼。再按預選動作可取消。跟注上限包括全押。",
              )}
            </small>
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
        {deal.ready && game && panel === "zoom" && (
          <CardZoom g={game} id={zoomSeat} seat={seat} w={w} close={close} />
        )}
        {deal.ready && game && me && panel === "log" && (
          <SettingsModal
            title={t(w, "Action log", "行動紀錄")}
            w={w}
            close={close}
          >
            <ActionLog g={game} w={w} me={me} />
            <button onClick={() => setPanel("results")}>{resultTitle}</button>
          </SettingsModal>
        )}
        {deal.ready &&
          game &&
          snapshot &&
          (panel === "results" || row?.left) && (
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
                    solo && !row?.left
                      ? { ...snapshot, paused: true }
                      : snapshot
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
                    {w.buy} · {chips(game.rules?.stack ?? 5000)}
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
            {selectedGame === "stud" && (
              <label>
                <input
                  type="checkbox"
                  checked={fixedStud}
                  onChange={(e) => fixed(e.target.checked)}
                />
                {t(
                  w,
                  "Solo fixed limit · 50 bring-in, 100 on third and fourth, 200 from fifth, four bets per street",
                  "單人固定限注 · 50 強制注，第三及第四街 100，第五街起 200，每街最多四注",
                )}
              </label>
            )}
            {selectedGame === "blackjack" && (
              <label>
                <input
                  type="checkbox"
                  checked={surrender}
                  onChange={(e) => allowSurrender(e.target.checked)}
                />
                {t(
                  w,
                  "Solo late surrender · After the dealer checks, give up half the original bet on your first decision.",
                  "單人延遲投降 · 莊家檢查後首次行動可棄牌並退回原注一半。",
                )}
              </label>
            )}
            {!["blackjack", "baccarat"].includes(selectedGame) && (
              <label>
                <input
                  type="checkbox"
                  checked={fastFold}
                  onChange={(e) => fast(e.target.checked)}
                />
                {t(
                  w,
                  "Solo fast fold · Finish bot actions immediately after you fold",
                  "單人快速棄牌 · 棄牌後即時完成電腦行動",
                )}
              </label>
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
            {selectedGame !== "blackjack" && selectedGame !== "baccarat" && (
              <RoomRules
                value={rules}
                change={setRules}
                w={w}
                stud={selectedGame === "stud"}
              />
            )}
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
                setDraft("");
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
                  maxLength={8}
                  placeholder="ABC123"
                  autoComplete="off"
                  onChange={(e) =>
                    setDraft(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                    )
                  }
                />
              </label>
              {draft.length > 6 && (
                <small role="alert">
                  {t(
                    w,
                    "Enter a six-character practice code. Eight-character IDs belong in Wallet.",
                    "練習房間編號為六位。八位編號請到錢包輸入。",
                  )}
                </small>
              )}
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
                disabled={
                  !deal.ready ||
                  busy ||
                  !!session?.pending ||
                  !row ||
                  !!row.autoLeave
                }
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
        {deal.ready &&
          panel === "confirmBet" &&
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
        {deal.ready &&
          panel === "raise" &&
          game &&
          turnId(game) === actionTurn &&
          hero &&
          game.toAct === seat && (
            <BetPanel
              game={game}
              seat={seat}
              place={act}
              w={w}
              close={close}
              clock={
                timer.turn !== undefined ? (
                  <b className={timer.turn <= 5 ? "warning" : ""}>
                    {timer.turn}
                    {w.seconds} ·{" "}
                    {automaticAction(game).type === "fold" ? w.fold : w.check}
                  </b>
                ) : null
              }
            />
          )}
      </main>
    </TurnAlert.Provider>
  );
}

function subscribeToClock(refresh: () => void) {
  const timer = window.setInterval(refresh, 200);
  return () => window.clearInterval(timer);
}
function stoppedClock() {
  return 0;
}
export function useCountdown(deadline: number | undefined, offset: number) {
  return useSyncExternalStore(
    deadline ? subscribeToClock : subscribe,
    () =>
      deadline
        ? Math.max(0, Math.ceil((deadline - Date.now() - offset) / 1000))
        : 0,
    stoppedClock,
  );
}
type TableProps = {
  showWinner?: () => void;
  ready?: boolean;
  interactive?: boolean;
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
  ready = true,
  interactive = true,
  showWinner,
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
  const [explore, runOut] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const hero = g.players[seat],
    turn = ready && g.toAct === seat,
    draw = g.street === "draw",
    done = g.street === "showdown",
    waiting = done && !g.winners.length;
  const live = g.players.filter((p) => !p.sittingOut && p.stack > 0).length;
  const reveal =
    done &&
    (g.shownSeat !== undefined ||
      g.players.filter((p) => !p.folded && p.hole.length).length > 1) &&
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
    (ready ? g.winners : []).flatMap((id) => {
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
  const info = ready && !done && !draw ? tableInfo(g, seat) : undefined;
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
  const dealing = t(w, "Dealing…", "發牌中…");
  const status = !ready
    ? dealing
    : blocked ||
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
  const queueKey = [
    g.ledger?.id ?? g.startedAt,
    g.handNo,
    g.street,
    seat,
    hero.stack,
  ].join("/");
  const [selection, select] = useState<{ key: string; choice: PreAction }>();
  const queued = selection?.key === queueKey ? selection.choice : undefined;
  useEffect(() => {
    if (!queued) return;
    const invalid =
      blocked ||
      !interactive ||
      paused ||
      hero.folded ||
      hero.allIn ||
      (queued === "check" && call);
    if (!invalid && !turn) return;
    const id = setTimeout(() => {
      select(undefined);
      if (invalid || !turn || document.hidden) return;
      const move = preAction(g, seat, queued, hero.stack);
      if (move) act(move);
    }, 0);
    return () => clearTimeout(id);
  }, [queued, blocked, interactive, paused, hero, call, turn, g, seat, act]);
  useEffect(() => {
    const clear = () => {
      if (document.hidden) select(undefined);
    };
    document.addEventListener("visibilitychange", clear);
    return () => document.removeEventListener("visibilitychange", clear);
  }, []);
  useEffect(() => {
    if (!turn || draw || paused || blocked || !interactive || queued) return;
    function shortcut(e: KeyboardEvent) {
      if (
        e.repeat ||
        e.defaultPrevented ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.shiftKey ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof Element &&
          e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      switch (e.key.toLowerCase()) {
        case "f":
          if (call) act({ type: "fold" });
          break;
        case "x":
          if (!call) act({ type: "check" });
          break;
        case "c":
          if (call) act({ type: "call" });
          break;
        case "r":
          if (canRaise(g, seat)) raise();
          break;
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [
    turn,
    draw,
    paused,
    blocked,
    interactive,
    queued,
    call,
    act,
    g,
    seat,
    raise,
  ]);
  function controls() {
    if (blocked || !ready || !interactive) return null;
    if (paused)
      return (
        <button className="primary" onClick={() => next(false)}>
          {w.resume}
        </button>
      );
    if (done) {
      if (boundary) return boundary;
      if (!hero.stack && g.rules?.rebuy === false) return null;
      if (!hero.stack)
        return (
          <button className="primary" onClick={() => next(true)}>
            {w.buy} ·{" "}
            {chips(
              g.solo ? BB * g.solo.buyIn : (g.rules?.stack ?? STARTING_STACK),
            )}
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
    if (!turn) {
      if (draw || hero.folded || hero.allIn || !hero.hole.length || !hero.stack)
        return null;
      const options: PreAction[] = call
        ? ["checkFold", "call"]
        : ["checkFold", "check", "call"];
      return options.map((choice) => (
        <button
          className="preselect"
          key={choice}
          aria-pressed={queued === choice}
          onClick={() =>
            select(queued === choice ? undefined : { key: queueKey, choice })
          }
        >
          {queued === choice ? "✓ " : ""}
          {choice === "checkFold"
            ? w.check + "/" + w.fold
            : choice === "check"
              ? t(w, "Auto-check", "自動過牌")
              : t(w, "Call up to ", "跟注上限 ") + chips(hero.stack)}
        </button>
      ));
    }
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
        {!!call && (
          <button className="fold" onClick={() => act({ type: "fold" })}>
            {w.fold}
          </button>
        )}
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
        aria-busy={!ready}
        aria-hidden={!ready}
        inert={!ready}
        className={"board " + g.variant + (online ? " online" : " practice")}
      >
        <div className="felt" />
        <div
          className={"pot" + (done ? " paid" : "")}
          aria-live={ready ? "polite" : "off"}
        >
          <div className="stamp">
            <Brand />
          </div>
          {waiting ? (
            <>
              <strong>
                {g.players.filter((p) => !p.sittingOut).length} /{" "}
                {g.rules?.seats ?? 6}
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
              {g.variant === "stud" && !!g.board.length && (
                <div className="community">
                  <PlayingCard card={g.board[0]} />
                </div>
              )}
              <div className="phase">
                {!ready
                  ? dealing
                  : done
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
          .filter(
            (p) =>
              p.id !== seat &&
              (online ? p.id < (g.rules?.seats ?? 6) : !p.sittingOut),
          )
          .map((p) => (
            <PlayerSeat
              key={p.id}
              id={p.id}
              {...{ g, w, seat, reveal, online, wins, ready }}
              zoom={() => ready && zoom?.(p.id)}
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
            (ready && g.winners.includes(seat) ? " winner" : "")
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
                    disabled={!canPick}
                    selected={canPick && picked.includes(index)}
                    onClick={
                      g.variant === "draw"
                        ? () =>
                            canPick &&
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
          {ready &&
            done &&
            g.awards?.map((a) => {
              const entry = g.ledger?.people.findLast((e) => e.seat === a.seat);
              const delta =
                g.ledger?.recent
                  .find((h) => h.hand === g.handNo)
                  ?.rows.find((r) => r.id === entry?.id)?.delta ??
                a.amount - g.players[a.seat].committed;
              return (
                <span className="award" key={a.seat}>
                  {name(a.seat)} {w.net}{" "}
                  {delta < 0 ? "−" : delta > 0 ? "+" : ""}
                  {chips(Math.abs(delta))} ·{" "}
                </span>
              );
            })}
          {ready && done && countdown > 0 && (
            <CountdownTimer seconds={countdown} total={g.dealSeconds ?? 5} />
          )}
          {status}{" "}
          {turn && !paused && (
            <span className={warning ? "turn-time warning" : "turn-time"}>
              {" "}
              · {timing}
            </span>
          )}
          {info && turn && !paused && (
            <small className="odds">
              {position(g, seat)}{" "}
              {info.price > 0
                ? t(w, "Pot odds ", "底池賠率 ") +
                  info.price.toFixed(1) +
                  "% · "
                : ""}
              SPR {info.spr?.toFixed(1) ?? "—"} · {t(w, "Eff.", "有效")}{" "}
              {chips(info.effective)}
            </small>
          )}
          {ready && !done && (
            <small>
              {hero.folded
                ? w.folded
                : hero.allIn
                  ? w.all
                  : currentLabel(g, seat, lang === "zh")}
            </small>
          )}
        </div>
        <div className="actions">
          {controls()}
          {done && ready && interactive && !blocked && showWinner && (
            <button onClick={showWinner}>
              {t(w, "Show · Muck by default", "亮牌 · 預設蓋牌")}
            </button>
          )}
          {done && ready && interactive && !!rabbit(g).length && (
            <button onClick={() => runOut(!explore)}>
              {explore ? (
                <span className="rabbit">
                  {rabbit(g).map((c) => (
                    <PlayingCard key={cardId(c)} card={c} />
                  ))}
                </span>
              ) : (
                t(w, "Rabbit hunt", "查看後續牌")
              )}
            </button>
          )}
        </div>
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
    (g.shownSeat !== undefined ||
      g.players.filter((x) => !x.folded && x.hole.length).length > 1);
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
  ready,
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
  ready: boolean;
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
    : entry && !p.stack && (done || !p.hole.length)
      ? t(w, "Out", "出局")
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
  const winner = ready && g.winners.includes(id) && !!p.hole.length;
  return (
    <div
      className={[
        "seat",
        "pos" +
          (online && g.rules
            ? [[], [3], [2, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 4, 5]][
                g.rules.seats - 1
              ][((id - seat + g.rules.seats) % g.rules.seats) - 1]
            : online || !g.solo
              ? (id - seat + 6) % 6
              : [[], [3], [2, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 4, 5]][
                  g.solo.opponents
                ][id - 1]),
        ready && g.toAct === id ? "active" : "",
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
            <span title={name}>
              {name} {position(g, id)}
            </span>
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
  const [choice, show] = useState<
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
  const panel =
    (choice === "risk" || choice === "raise") &&
    (!table || turnId(table.game) !== panelTurn)
      ? undefined
      : choice;
  const close = () => show(undefined);
  const deal = useDealPresentation(table?.game, table?.seat, c.offset);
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
    if (!deal.accepts() || status || g.toAct !== seat) return;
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
        deal.ready &&
        g.toAct === seat &&
        panel !== "raise" &&
        panel !== "risk" ? (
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
          ready={deal.ready}
          interactive={!panel}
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
            if (!deal.accepts()) return;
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
        {deal.ready &&
          panel === "raise" &&
          g.toAct === seat &&
          panelTurn === turnId(g) && (
            <BetPanel
              game={g}
              seat={seat}
              place={act}
              w={w}
              close={close}
              clock={null}
            />
          )}
        {deal.ready &&
          panel === "risk" &&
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
        {deal.ready && panel === "zoom" && (
          <CardZoom g={g} id={zoomSeat} seat={seat} w={w} close={close} />
        )}
        {deal.ready && panel === "log" && (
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
        {deal.ready && panel === "results" && (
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
                disabled={!deal.ready || !!status || !!row.autoLeave}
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
