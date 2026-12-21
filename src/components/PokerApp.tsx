"use client";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { casinoAction, casinoTick } from "@/lib/casino";
import { CasinoTable } from "./CasinoTable";
import { defaultMix, type Mode } from "@/lib/mixed";
import { advancePoker, createTable } from "@/lib/rounds";
import { chooseBotAction } from "@/lib/bots";
import {
  applyAction,
  buyBack,
  canRaise,
  displayHand,
  formatBB,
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
import { cardId } from "@/lib/cards";
import { PlayingCard, Crest, Portrait } from "./PlayingCard";
import { RoomChat } from "./RoomChat";
import { variants, upcards } from "@/lib/variants";
import { Settings, Guide, MixEditor } from "./Settings";
import type { ChatMessage } from "@/lib/roomChat";
import { Lobby, AceOfSpades } from "./Lobby";
import { useRoom } from "./useRoom";

type Panel =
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
function Modal({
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
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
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
        <h2 id="dialog-title">
          {title}
          <button aria-label={w.close} disabled={pending} onClick={close}>
            ×
          </button>
        </h2>
        {children}
      </div>
    </dialog>
  );
}
function Bet({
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
        {w.amount} · {w.chips}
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
              ...new Set([min, 2 * min, 3 * min, max].filter((n) => n <= max)),
            ].map((n) => (
              <button
                type="button"
                key={n}
                onClick={() => setAmount(String(n))}
              >
                {n === min ? w.min : n === max ? maxName : chips(n)}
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
function Invite({ code, w }: { code: string; w: Words }) {
  const link = roomLink(code, location.origin, location.pathname);
  const [state, setState] = useState<"copy" | "copied" | "copyError">("copy");
  return (
    <>
      <p>{w.code}</p>
      <strong className="code">{code}</strong>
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
  const code = hydrated
    ? normalizeRoomCode(new URLSearchParams(location.search).get("room") || "")
    : "";
  const [solo, setSolo] = useState<GameState | null>(null);
  const [chosenPanel, setPanel] = useState<Panel | null>();
  const [editedCode, setDraft] = useState<string>();
  const draft = editedCode ?? code;
  const [selectedGame, selectGame] = useState<Mode>("holdem");
  const [mix, updateMix] = useState(defaultMix);
  const [localChat, setChat] = useState<ChatMessage[]>([]);
  const room = useRoom(),
    { session, busy, error } = room;
  const w = strings[lang],
    game = session?.game ?? solo,
    seat = session?.seat ?? 0;
  const mode = game?.casino?.kind ?? (game?.mix ? "mixed" : game?.variant);
  const startSolo = (v: Mode) => {
    room.leave();
    setChat([]);
    setSolo(createTable(v, false, mix));
    setPanel(null);
  };
  const casinoSeconds = useCountdown(
    game?.casino ? game.deadline : undefined,
    session ? room.offset : 0,
  );
  const [speed, setSpeed] = useState<"fast" | "normal" | "slow">("normal");
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);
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
    chosenPanel === undefined ? (!game && code ? "join" : null) : chosenPanel;
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-Hant" : "en";
    document.title = game ? w.app + " · " + gameName(w, mode!) : w.app;
  }, [lang, w, game, mode]);
  useEffect(() => {
    if (!solo || solo.casino || solo.toAct === null || solo.toAct === 0) return;
    const actor = solo.toAct;
    const timer = setTimeout(
      () =>
        setSolo((prev) =>
          prev === solo
            ? applyAction(solo, actor, chooseBotAction(solo, actor))
            : prev,
        ),
      speed === "normal" ? 770 : speed === "fast" ? 350 : 1200,
    );
    return () => clearTimeout(timer);
  }, [solo, speed]);
  useEffect(() => {
    if (solo?.casino) {
      const timer = setTimeout(
        () => {
          const next = casinoTick(solo, Math.max(solo.deadline!, Date.now()));
          setSolo((prev) => (prev === solo ? next : prev));
        },
        Math.max(0, solo.deadline! - Date.now()),
      );
      return () => clearTimeout(timer);
    }
    if (!solo || solo.street !== "showdown") return;
    const timer = setTimeout(
      () => {
        const next = advancePoker(
          solo,
          Math.max(solo.deadline ?? 0, Date.now()),
          true,
        );
        setSolo((prev) => (prev === solo ? next : prev));
      },
      Math.max(0, (solo.deadline ?? 0) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [solo]);
  const close = () => {
    if (busy) return;
    if (!session) room.clearError();
    setPanel(null);
  };
  const enter = async (code?: string) => {
    if (await room.enter(code, selectedGame, mix)) {
      setSolo(null);
      setPanel(code ? null : "invite");
    }
  };
  const hero = game?.players[seat];
  const act = (a: HeroAction) => {
    close();
    if (session) void room.submit({ kind: "action", action: a, seat });
    else setSolo((prev) => prev && applyAction(prev, seat, a));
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
  const err = error ? (
    <div className="error" role="alert">
      {w[error]}
    </div>
  ) : null;
  return (
    <main
      data-speed={speed}
      className={game ? (game.mix ? "playing mixed" : "playing") : "lobby"}
    >
      <header>
        {game ? (
          <button
            className="quiet"
            aria-label={w.home}
            onClick={() => setPanel("exit")}
          >
            <span aria-hidden>←</span>{" "}
            <span className="back-label">{w.home}</span>
          </button>
        ) : (
          <div className="brand">
            <AceOfSpades />
            {w.app}
          </div>
        )}
        {game && (
          <div className="title">
            {gameName(w, game.casino?.kind ?? game.variant)}
            {game.mix && (
              <span className="mix-status">
                {w.mixed} · {game.mix.hand} / {game.mix.limit} · {w.upNext} →{" "}
                {gameName(w, game.mix.next)}
              </span>
            )}
            <small>
              {session
                ? (error && error !== "conflict" ? w.lost : w.connected) +
                  " · " +
                  session.code
                : w.solo}
            </small>
          </div>
        )}
        <nav>
          {game ? (
            <>
              <button
                className="room-entry"
                onClick={() => {
                  selectGame(mode!);
                  if (game.mix) updateMix(game.mix);
                  setPanel(session ? "invite" : "room");
                }}
              >
                {w.roomTitle}
              </button>
              <button
                className="chat-button"
                aria-label={w.chat}
                onClick={() => setPanel("chat")}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="23"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden
                >
                  <path d="M3 5Q3 3 6 3H18Q21 3 21 6V14Q21 17 18 17H10L4 21V17Q2 16 2 14Z" />
                  <path d="M6 10H8M11 10H13M16 10H18" />
                </svg>
              </button>
              <button
                aria-label={w.settings}
                onClick={() => setPanel("settings")}
              >
                ⋯
              </button>
            </>
          ) : (
            <button
              className="help"
              aria-label={w.rules}
              onClick={() => setPanel("rules")}
            >
              <svg
                viewBox="0 0 24 24"
                width="21"
                aria-hidden
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <circle cx="12" cy="12" r="9.5" />
                <path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14M12 16v1.7" />
              </svg>
              <span>{w.rules}</span>
            </button>
          )}
          {!game && (
            <button
              onClick={() => change(lang === "zh" ? "en" : "zh")}
              aria-label={w.language}
            >
              {w.change}
            </button>
          )}
        </nav>
      </header>
      {!game ? (
        <Lobby
          w={w}
          busy={busy}
          solo={(v) => {
            selectGame(v);
            if (v === "mixed") setPanel("mix");
            else startSolo(v);
          }}
          rules={(v) => {
            selectGame(v);
            setPanel("guide");
          }}
          create={(v) => {
            selectGame(v);
            setPanel("room");
          }}
          join={() => setPanel("join")}
        >
          {!panel && err}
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
        <Table
          key={(session?.code ?? "solo") + game.handNo}
          {...{ game, seat, w, lang, act, next }}
          offset={session ? room.offset : 0}
          online={!!session}
          blocked={
            busy
              ? w.sending
              : error && error !== "conflict"
                ? w[error]
                : session?.pending
                  ? w.pending
                  : ""
          }
          raise={() => setPanel("raise")}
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
        <Modal title={w.chat} w={w} close={close}>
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
        </Modal>
      )}
      {panel === "settings" && game && (
        <Modal title={w.settings} w={w} close={close}>
          <div className="preferences">
            <button
              aria-pressed={sound}
              onClick={() => {
                if (!sound) {
                  audio.current ??= new AudioContext();
                  void audio.current.resume();
                }
                setSound(!sound);
              }}
            >
              {sound ? "♫ " + w.sound : w.sound + " · " + w.mute}
            </button>
            <p>{w.speed}</p>
            <div className="presets">
              {(["slow", "normal", "fast"] as const).map((s) => (
                <button
                  key={s}
                  aria-pressed={speed === s}
                  onClick={() => setSpeed(s)}
                >
                  {w[s]}
                </button>
              ))}
            </div>
          </div>
          {!game.casino && (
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
          <Settings game={game} w={w} lang={lang} change={change} />
        </Modal>
      )}
      {panel === "mix" && (
        <Modal title={w.custom} close={close} w={w}>
          <MixEditor w={w} mix={mix} update={updateMix} />
          <button
            className="primary"
            disabled={mix.order.length < 2}
            onClick={() => startSolo("mixed")}
          >
            {w.playNow}
          </button>
        </Modal>
      )}
      {panel === "guide" && (
        <Modal title={w.rules} close={close} w={w}>
          <Guide v={selectedGame} w={w} />
        </Modal>
      )}
      {panel === "rules" && (
        <Modal title={w.rules} w={w} close={close}>
          {([...variants, "mixed", "blackjack", "baccarat"] as const).map(
            (v) => (
              <Guide key={v} v={v} w={w} />
            ),
          )}
          <p>{w.scale}</p>
        </Modal>
      )}
      {panel === "room" && !session && (
        <Modal pending={busy} title={w.roomTitle} w={w} close={close}>
          <p>{error ? w.roomOffline : w.local}</p>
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
        </Modal>
      )}
      {panel === "join" && !session && (
        <Modal pending={busy} title={w.join} w={w} close={close}>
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
        </Modal>
      )}
      {panel === "invite" && session && (
        <Modal title={w.invite} w={w} close={close}>
          <p>{error ? w.roomOffline : w.roomConnected}</p>
          <Invite w={w} code={session.code} />
        </Modal>
      )}
      {panel === "exit" && (
        <Modal title={w.leave} w={w} close={close}>
          <p>{session ? w.exit : w.soloExit}</p>
          {session && (
            <p>
              {w.code} · {session.code}
            </p>
          )}
          <button
            disabled={busy}
            className="primary"
            onClick={() => {
              if (session) setDraft(session.code);
              room.leave();
              setSolo(null);
              close();
            }}
          >
            {w.home}
          </button>
          <button onClick={close}>{w.back}</button>
        </Modal>
      )}
      {panel === "raise" && game && hero && game.toAct === seat && (
        <Modal title={game.currentBet ? w.raise : w.bet} w={w} close={close}>
          <Bet game={game} seat={seat} w={w} place={act} />
        </Modal>
      )}
    </main>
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
function Table({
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
  const countdown = useCountdown(g.deadline, offset);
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
      : online
        ? w.player + " " + (id + 1)
        : lang === "zh"
          ? ["你", "洛德", "阿飛", "希爾", "韋斯", "阿健"][id]
          : g.players[id].nameEn;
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
        <i />
        {chips(g.players[id].bet)}
      </span>
    ) : null;
  const call = Math.min(hero.stack, toCallAmount(g, seat));
  const canPick = draw && turn && !blocked;
  const away = g.away?.includes(seat);
  const status =
    blocked ||
    (done && g.paused
      ? w.paused
      : done && g.deadline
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
    if (done) {
      if (!hero.stack)
        return (
          <button className="primary" onClick={() => next(true)}>
            {w.buy} · 50 BB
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
      <div className={"board " + g.variant}>
        <div className="felt">
          <div className="stamp">
            <Crest />
          </div>
        </div>
        <div className="info">
          {g.variant === "stud" ? w.ante + " 10" : w.blinds + " 50 / 100"}
        </div>
        <div className="number">
          {w.hand} #{g.handNo}
        </div>
        <div className="pot" aria-live="polite">
          {g.board.length > 0 && (
            <div className="community">
              {g.board.map((card, i) => (
                <PlayingCard card={card} order={i} key={cardId(card)} />
              ))}
            </div>
          )}
          <div className="pot-details">
            {waiting ? (
              <>
                <strong>
                  {g.players.filter((p) => !p.sittingOut).length} / 6
                </strong>
                <small>{w.joined}</small>
              </>
            ) : (
              <>
                <div className="phase">
                  {done
                    ? g.winners.map(name).join(" + ") + " · " + w.winner
                    : w[g.street]}
                </div>
                {g.variant === "draw" && !done && (
                  <small>{g.drawsLeft ? w.drawOne : w.drawZero}</small>
                )}
                <strong>
                  <i />
                  {chips(
                    done
                      ? g.players.reduce((s, p) => s + p.committed, 0)
                      : potTotal(g),
                  )}
                </strong>
                <small>
                  {done ? w.paid : w.pot} · {w.chips}
                </small>
                {done && (
                  <b>{lang === "zh" ? g.winnerTextZh : g.winnerTextEn}</b>
                )}
              </>
            )}
          </div>
        </div>
        {g.players
          .filter((p) => p.id !== seat)
          .map((p) => {
            const id = p.id,
              empty = p.sittingOut,
              active = g.toAct === id;
            const state = p.folded
              ? w.folded
              : done && !p.stack
                ? w.out
                : p.allIn && !done
                  ? w.all
                  : p.drew != null && !done
                    ? p.drew
                      ? w.drawn + " " + p.drew
                      : w.patDone
                    : "";
            return (
              <div
                className={
                  "seat pos" +
                  ((id - seat + 6) % 6) +
                  (active ? " active" : "") +
                  (g.winners.includes(id) ? " winner" : "") +
                  (empty ? " vacant" : "")
                }
                key={id}
              >
                {empty ? (
                  <span>{online ? w.empty : w.sit}</span>
                ) : (
                  <>
                    {(reveal || g.variant === "stud") &&
                    !p.folded &&
                    p.hole.length ? (
                      <div className="shown">
                        {(reveal ? p.hole : upcards(p.hole)).map((c) => (
                          <PlayingCard key={cardId(c)} card={c} />
                        ))}
                      </div>
                    ) : (
                      <div className="face">
                        <Portrait seat={id} />
                        {!!p.hole.length && !p.folded && !done && (
                          <div className="backs">
                            {p.hole.map((_, i) => (
                              <i key={i} />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="plate">
                      {marker(id)}
                      <span>{name(id)}</span>
                      <b>{formatBB(p.stack)}</b>
                    </div>
                    {bet(id) || (state && <small>{state}</small>)}
                  </>
                )}
              </div>
            );
          })}
        <div
          className={
            "hero" +
            (turn ? " active" : "") +
            (g.winners.includes(seat) ? " winner" : "")
          }
        >
          {bet(seat)}
          <div className="hand">
            {displayHand(hero.hole).map(({ card, index }, order) => (
              <div className="slot" key={cardId(card)}>
                {g.variant === "stud" && (
                  <small>{index >= 2 && index < 6 ? w.up : w.down}</small>
                )}
                <PlayingCard
                  card={card}
                  order={order}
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
          <div className="identity">
            <Portrait seat={0} />
            {marker(seat)}
            {w.you}
            <b>{formatBB(hero.stack)}</b>
            {(hero.folded || currentLabel(g, seat, lang === "zh")) && (
              <small>
                {hero.folded ? w.folded : currentLabel(g, seat, lang === "zh")}
              </small>
            )}
          </div>
        </div>
      </div>
      <footer>
        <div role="status">
          {done &&
            g.awards?.map((a) => (
              <span className="award" key={a.seat}>
                {name(a.seat)} +{chips(a.amount)} ·{" "}
              </span>
            ))}
          {status}
        </div>
        {done && g.mix && g.mix.hand === g.mix.limit && (
          <div className="mix-status">
            {w.upNext} → {gameName(w, g.mix.next)} · {w[`${g.mix.next}Short`]}
          </div>
        )}
        <div className="actions">{controls()}</div>
      </footer>
    </>
  );
}
