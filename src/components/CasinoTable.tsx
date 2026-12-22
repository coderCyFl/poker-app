import { t } from "./ThemeProvider";
import { Brand, CountdownTimer, Portrait } from "./Artwork";
import { current } from "@/lib/ledger";
import { useEffect, useRef, useState } from "react";
import { PlayingCard } from "./PlayingCard";
import { choices, natural, total } from "@/lib/blackjack";
import { bigRoad, points, type Side } from "@/lib/baccarat";
import { betUnit, type Move } from "@/lib/casino";
import type { GameState } from "@/lib/game";
import type { Words } from "@/lib/i18n";
import type { Card } from "@/lib/cards";
import "./casino.css";

const sideName = (w: Words, side: Side) =>
  side === "player" ? w.punto : w[side];
function Cards({ cards, hidden = false }: { cards: Card[]; hidden?: boolean }) {
  return (
    <div className="spread">
      {cards.map((card, i) => (
        <PlayingCard key={i} card={card} order={i} />
      ))}
      {(hidden || !cards.length) && <i />}
    </div>
  );
}
function Roads({ road, w }: { road: Side[]; w: Words }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const el of ref.current!.querySelectorAll(".road-grid"))
      el.scrollLeft = el.scrollWidth;
  }, [road.length]);
  return (
    <div className="roads" ref={ref}>
      {[false, true].map((big) => (
        <div key={String(big)}>
          {big ? w.road : w.beads}
          <div className={"road-grid " + (big ? "big" : "")} tabIndex={0}>
            {(big
              ? bigRoad(road)
              : road.map((side, i) => ({
                  side,
                  x: Math.floor(i / 6),
                  y: i % 6,
                  ties: 0,
                }))
            ).map(({ side, x, y, ties }, i) => (
              <b
                key={i}
                title={sideName(w, side)}
                className={side}
                style={{ gridColumn: x + 1, gridRow: y + 1 }}
              >
                {big ? ties || "" : sideName(w, side)[0]}
              </b>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
export function CasinoTable({
  g,
  w,
  seat,
  seconds,
  blocked,
  play,
}: {
  g: GameState;
  w: Words;
  seat: number;
  seconds: number;
  blocked: string;
  play: (move: Move) => void;
}) {
  const c = g.casino!,
    bj = c.kind === "blackjack",
    settled = c.phase === "settled";
  const mine = c.bets.find((t) => t.seat === seat),
    stack = g.players[seat].stack;
  const [side, select] = useState<Side>("player");
  const [amount, setAmount] = useState(0);
  const late =
    !!g.ledger?.online && c.phase === "betting" && !mine && seconds <= 3;
  const betting =
    !late &&
    c.phase === "betting" &&
    !mine &&
    !g.ledger?.ending &&
    !current(g.ledger, seat)?.leaving;
  const unit = betUnit(c);
  const name = (id: number) =>
    id === seat
      ? w.you
      : (current(g.ledger, id)?.name ?? w.player + " " + (id + 1));
  const winner = c.road.at(-1);
  const turn = g.toAct === seat;
  const result = mine ? mine.returned - mine.spent : 0;
  return (
    <>
      <section className={"casino-board " + c.kind}>
        <div className="round-info">
          <span>
            {w.round} #{g.handNo}
          </span>
          <strong>
            <CountdownTimer
              seconds={seconds}
              total={
                settled ? (g.dealSeconds ?? 5) : c.phase === "playing" ? 30 : 15
              }
            />
            {settled ? w.newRound : w[c.phase]} · {seconds}
            {w.seconds}
          </strong>
        </div>
        <div className="casino-felt">
          <div className="round-logo">
            <Brand />
          </div>
          {bj ? (
            <>
              <div className="dealer-zone">
                <h3>
                  {w.dealer} · {c.dealer.length ? total(c.dealer) : "—"}{" "}
                  {c.dealer.length === 2 && total(c.dealer) === 21
                    ? w.blackjack
                    : ""}
                </h3>
                <Cards cards={c.dealer} hidden={c.dealer.length === 1} />
              </div>
              {c.phase === "betting" && (
                <div className="table-print">
                  {w.blackjack} · 3:2
                  <br />
                  {w.insurance} · 2:1
                </div>
              )}
            </>
          ) : (
            <div className="punto">
              {[c.player, c.dealer].map((cards, i) => (
                <div
                  key={i}
                  className={
                    settled && winner === (i ? "banker" : "player")
                      ? "gold"
                      : ""
                  }
                >
                  <h3>
                    {i ? w.banker : w.punto} ·{" "}
                    {cards.length ? points(cards) : "—"}
                  </h3>
                  <Cards cards={cards} />
                </div>
              ))}
            </div>
          )}
          {!bj && winner && (
            <strong className="gold">
              {c.natural && settled ? w.natural + " · " : ""}
              {w.history} · {sideName(w, winner)}
            </strong>
          )}
          <div className="tickets">
            {[...c.bets]
              .sort((a, b) => Number(b.seat === seat) - Number(a.seat === seat))
              .map((t) => (
                <div
                  key={t.seat}
                  className={
                    g.toAct === t.seat
                      ? "acting"
                      : settled && t.returned > t.spent
                        ? "gold"
                        : ""
                  }
                >
                  <b className="ticket-amount" key={t.spent}>
                    <Portrait
                      seat={current(g.ledger, t.seat)?.avatar ?? t.seat}
                    />{" "}
                    {name(t.seat)} · {!bj && sideName(w, t.side)} {t.spent}{" "}
                    {t.insured ? " · " + w.insurance + " " + t.insured : ""}{" "}
                    {settled && <span className="award"> → {t.returned}</span>}
                  </b>
                  {t.hands.map((h, i) => (
                    <div
                      key={i}
                      className={
                        g.toAct === t.seat && t.hands.find((x) => !x.done) === h
                          ? "current-hand"
                          : ""
                      }
                    >
                      <Cards cards={h.cards} />
                      <span>
                        {total(h.cards)} · {h.bet}{" "}
                        {h.result
                          ? h.result === "natural"
                            ? w.blackjack
                            : w[h.result]
                          : natural(h)
                            ? w.blackjack
                            : total(h.cards) > 21
                              ? w.bust
                              : ""}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
          </div>
        </div>
        {!bj && <Roads road={c.road} w={w} />}
        {!bj && c.records?.length ? (
          <details className="records">
            <summary>
              {w.history} · {c.records.length}
            </summary>
            {c.records
              .slice()
              .reverse()
              .map((r) => (
                <p key={r.round}>
                  #{r.round} · {w.punto} {r.player} / {w.banker} {r.banker} ·{" "}
                  <b>{sideName(w, r.side)}</b>
                </p>
              ))}
          </details>
        ) : null}
      </section>
      <footer className="casino-footer">
        <div role="status">
          {w.balance} <b>{stack}</b> ·{" "}
          {blocked ||
            (late ? (
              t(w, "Next betting window soon", "請等待下一局下注")
            ) : settled ? (
              <span className="award">
                {w.net} {result > 0 ? "+" : ""}
                {result}
              </span>
            ) : betting ? (
              w.betting
            ) : turn ? (
              w.yourTurn
            ) : g.toAct !== null ? (
              w.wait + " " + name(g.toAct)
            ) : (
              w.locked
            ))}
        </div>
        {betting && stack >= unit && (
          <>
            {!bj && (
              <div className="markets">
                {(["player", "banker", "tie"] as const).map((v, i) => (
                  <button
                    key={v}
                    aria-pressed={v === side}
                    onClick={() => select(v)}
                  >
                    {sideName(w, v)} {["1:1", "0.95:1", "8:1"][i]}
                  </button>
                ))}
              </div>
            )}
            <div className="chips">
              {[unit, 100, 500, 1000].map((n) => (
                <button
                  key={n}
                  disabled={amount + n > stack}
                  onClick={() => setAmount(amount + n)}
                >
                  {n}
                </button>
              ))}
              <button onClick={() => setAmount(0)}>{w.clear}</button>
            </div>
            <button
              className="primary"
              disabled={!amount || !!blocked || !seconds}
              onClick={() => play({ type: "bet", side, amount })}
            >
              {w.bet} · {amount}
            </button>
          </>
        )}
        {betting && stack < unit && (
          <button
            className="primary"
            disabled={!!blocked}
            onClick={() => play({ type: "refill" })}
          >
            {w.buy} · 5,000
          </button>
        )}
        {turn && mine && (
          <div className="markets">
            {choices(c, mine, stack).map((type) => (
              <button
                key={type}
                disabled={!!blocked || !seconds}
                onClick={() => play({ type })}
              >
                {w[type]}
                {type === "insurance" ? " " + mine.stake / 2 : ""}
              </button>
            ))}
          </div>
        )}
      </footer>
    </>
  );
}
