import { useLayoutEffect, useRef, useState } from "react";
import { type Card, rankLabel, suitSymbol } from "@/lib/cards";
import type { HandEvent } from "@/lib/events";
import { formatChips as chips, type GameState } from "@/lib/game";
import { ownHand } from "@/lib/history";
import { gameName, type Words } from "@/lib/i18n";
import type { Settlement } from "@/lib/ledger";
import { t } from "./ThemeProvider";

function faces(cards: Card[]) {
  return cards.map((c) => rankLabel(c.rank) + suitSymbol(c.suit)).join(" ");
}
function action(e: HandEvent, w: Words) {
  const n = chips(Math.abs(e.added)),
    total = chips(e.total ?? 0);
  const move = {
    sb: w.sb + " " + n,
    bb: w.bb + " " + n,
    ante: w.ante + " " + n,
    bring: w.bring + " " + n,
    fold: w.fold,
    call: w.call + " " + n,
    check: w.check,
    bet: w.bet + " " + n,
    raise: t(w, "Raise to ", "加注至 ") + total + " (+" + n + ")",
    draw: w.drawn + " " + e.count,
    standpat: w.patDone,
    board: "",
    expose: w.up,
    street: "",
    return: t(w, "Uncalled returned ", "退回未跟注籌碼 ") + n,
    award:
      (e.pool
        ? t(w, "Side pot ", "邊池 ") + e.pool
        : t(w, "Main pot", "主池")) +
      (e.split ? t(w, " · Split", " · 平分") : "") +
      " +" +
      n,
  }[e.type];
  const reason =
    e.source === "timeout"
      ? t(w, "Time expired", "時間已到")
      : e.source === "disconnect"
        ? t(w, "Disconnected", "已斷線")
        : e.source === "leave"
          ? t(w, "Leaving", "離桌中")
          : "";
  return [reason, move, e.allIn ? w.all : "", e.cards ? faces(e.cards) : ""]
    .filter(Boolean)
    .join(" · ");
}
function Events({ events, w }: { events?: HandEvent[]; w: Words }) {
  if (!events?.length)
    return (
      <p>
        {t(
          w,
          "Detailed actions unavailable for this hand.",
          "本局沒有詳細行動紀錄。",
        )}
      </p>
    );
  return (
    <div className="events">
      {events.map((e, i) => (
        <div key={e.id}>
          {events[i - 1]?.street !== e.street && (
            <h4>
              {w[e.street]} {e.type === "board" && e.cards && faces(e.cards)}
              <small>
                {t(w, "Pot", "底池")}{" "}
                {chips(e.pot - e.added * (e.type === "award" ? -1 : 1))}
              </small>
            </h4>
          )}
          {e.type !== "board" && e.type !== "street" && (
            <div className="event">
              <span>
                <b>{e.name}</b> {action(e, w)}
              </span>
              <small>{chips(e.pot)}</small>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
export function HandDetails({
  row,
  me,
  w,
}: {
  row: Settlement;
  me: string;
  w: Words;
}) {
  const own = ownHand(me, row.hand);
  const [step, seek] = useState(row.events?.length ?? 0);
  const drew = row.events?.some(
    (e) => e.participant === me && (e.type === "draw" || e.type === "standpat"),
  );
  return (
    <div className="hand-detail">
      {own && step === row.events?.length && (
        <>
          {own.before && drew && (
            <p>
              {w.predraw} · {faces(own.before)}
            </p>
          )}
          <p>
            {own.before && drew ? w.postdraw : w.you} · {faces(own.cards)}
          </p>
          {own.shown?.map((p) => (
            <p key={p.name}>
              {p.name} · {faces(p.cards)}
            </p>
          ))}
        </>
      )}
      {!!row.events?.length && (
        <label>
          {t(w, "Replay", "重播")} · {step}/{row.events.length}
          <input
            type="range"
            min={1}
            max={row.events.length}
            value={step}
            onChange={(e) => seek(+e.target.value)}
          />
        </label>
      )}
      <Events events={row.events?.slice(0, step)} w={w} />
    </div>
  );
}
function Feed({ events, w }: { events?: HandEvent[]; w: Words }) {
  const ref = useRef<HTMLDivElement>(null),
    pinned = useRef(true);
  const [jump, setJump] = useState(false);
  function latest() {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }
  useLayoutEffect(() => {
    if (pinned.current) latest();
  }, [events?.length]);
  return (
    <>
      <div
        className="log-scroll"
        ref={ref}
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 16;
          setJump(!pinned.current);
        }}
      >
        <Events events={events} w={w} />
      </div>
      {jump && (
        <button onClick={latest}>
          {t(w, "Jump to latest", "跳至最新行動")} ↓
        </button>
      )}
    </>
  );
}

export function ActionLog({
  g,
  w,
  me,
}: {
  g: GameState;
  w: Words;
  me: string;
}) {
  const [previous, switchTo] = useState(false);
  const last = g.ledger?.recent.findLast((h) => h.hand < g.handNo);
  const row = previous
    ? last
    : g.ledger?.recent.find((h) => h.hand === g.handNo);
  const events = previous ? last?.events : (g.events ?? row?.events);
  const hand = row?.hand ?? g.handNo;
  return (
    <>
      <div className="log-nav">
        <button aria-pressed={!previous} onClick={() => switchTo(false)}>
          {t(w, "Current hand", "本局")}
        </button>
        <button
          aria-pressed={previous}
          disabled={!last}
          onClick={() => switchTo(true)}
        >
          {t(w, "Previous hand", "上一局")}
        </button>
      </div>
      <b>
        {w.hand} {hand} · {gameName(w, row?.game ?? g.variant)}
      </b>
      <small className="log-legend">
        {t(w, "Actions in chips", "行動（籌碼）")}
        <span>{t(w, "Pot after action", "行動後底池")}</span>
      </small>
      <Feed key={hand} events={events} w={w} />
      {row && (
        <details className="log-net">
          <summary>
            {w.paid} {chips(row.rows.reduce((n, r) => n + r.payout, 0))} ·{" "}
            {t(w, "Your net", "你的盈虧")}{" "}
            {chips(row.rows.find((r) => r.id === me)?.delta ?? 0)}
          </summary>
          {row.rows.map((r) => (
            <p key={r.id}>
              {g.ledger?.people.find((p) => p.id === r.id)?.name} · {w.net}{" "}
              {r.delta > 0 ? "+" : ""}
              {chips(r.delta)}
            </p>
          ))}
        </details>
      )}
    </>
  );
}
