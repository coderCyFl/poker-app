import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  formatChips as chips,
  type GameState,
  type HeroAction,
} from "@/lib/game";
import { sizing, validBet } from "@/lib/betting";
import { units } from "@/lib/information";
import type { Words } from "@/lib/i18n";
import { t, usePrefs } from "./ThemeProvider";

export function BetPanel({
  game,
  seat,
  w,
  place,
  close,
  clock,
}: {
  game: GameState;
  seat: number;
  w: Words;
  place: (a: HeroAction) => void;
  close: () => void;
  clock: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const main = panel.current!.closest("main")!;
    const view = window.visualViewport;
    const resize = () => {
      main.style.setProperty("--view", (view?.height ?? innerHeight) + "px");
    };
    resize();
    view?.addEventListener("resize", resize);
    function dismiss(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("keydown", dismiss);
    return () => {
      main.style.removeProperty("--view");
      view?.removeEventListener("resize", resize);
      document.removeEventListener("keydown", dismiss);
    };
  }, [close]);
  return (
    <section ref={panel} className="sizing" aria-label={w.amount}>
      <div className="size-head">
        <b>{game.currentBet ? t(w, "Raise to", "加注至") : w.bet}</b>
        {clock}
        <button aria-label={w.close} onClick={close}>
          ×
        </button>
      </div>
      <BettingControls game={game} seat={seat} w={w} place={place} />
    </section>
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
  const format = units(game, usePrefs().p.units);
  const { min, max, targets } = sizing(game, seat);
  const [amount, setAmount] = useState(String(min));
  const value = Number(amount),
    ok = validBet(amount, min, max);
  const label = (s: string) =>
    (
      ({
        min: w.min,
        pot: t(w, "Pot", "底池"),
        all: w.all,
        max: w.potMax,
      }) as Record<string, string>
    )[s] ?? s;
  const action = game.currentBet ? "raise" : "bet";
  const price = Math.max(0, game.currentBet - game.players[seat].bet);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) place({ type: action, amount: value });
      }}
    >
      <div className="size-presets">
        {Array.from(targets, ([n, labels]) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => setAmount(String(n))}
          >
            {labels.map(label).join(" / ")}
          </button>
        ))}
      </div>
      <div className="size-entry">
        <input
          aria-label={w.amount}
          aria-describedby="size-hint"
          aria-invalid={!ok}
          inputMode="numeric"
          type="text"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        {min < max && (
          <input
            type="range"
            aria-label={w.chips}
            min={min}
            max={max}
            value={ok ? value : min}
            onChange={(e) => setAmount(e.target.value)}
          />
        )}
        <button className="primary" disabled={!ok}>
          {ok &&
          value === max &&
          max === game.players[seat].stack + game.players[seat].bet
            ? w.all
            : w[action]}{" "}
          {ok && format(value)}
        </button>
      </div>
      <small id="size-hint" role="status">
        {ok ? (
          <>
            {w.call} {chips(price)} · {t(w, "Add", "加")}{" "}
            {chips(value - game.players[seat].bet)} ·{" "}
            {t(w, "Legal sizes", "合法範圍")}
          </>
        ) : (
          t(w, "Enter whole chips without commas", "請輸入整數，不加逗號")
        )}{" "}
        {chips(min)}–{chips(max)}
      </small>
    </form>
  );
}
