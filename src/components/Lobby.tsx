import { useState, type ReactNode } from "react";
import type { Mode } from "@/lib/mixed";
import { gameName, type Words } from "@/lib/i18n";
import { variants } from "@/lib/variants";
import { base, Brand, Icon, Portrait } from "./Artwork";
import { usePrefs, t } from "./ThemeProvider";
import "./lobby.css";
export const modes: Mode[] = [...variants, "mixed", "blackjack", "baccarat"];
export function GameCard({
  w,
  v,
  choose,
}: {
  w: Words;
  v: Mode;
  choose: () => void;
}) {
  const index = modes.indexOf(v);
  return (
    <button className="game-card" onClick={choose}>
      <span
        className="illustration"
        style={{ backgroundImage: "url(" + base + "/art/" + index + ".svg)" }}
      >
        <small aria-label={w.seats}>
          <Icon name="group" size={14} />6
        </small>
      </span>
      <span className="tile-copy">
        <b>
          {v === "mixed" ? w.mixed : gameName(w, v)}
          <Icon name="next" size={15} />
        </b>
        <small>
          {t(
            w,
            [
              "No-limit · 2 hole cards",
              "Pot-limit · 4 hole cards",
              "Antes · 7 cards",
              "Lowball · One draw",
              "Custom rotation",
              "Beat the dealer",
              "Player, Banker or Tie",
            ][index],
            [
              "無限注 · 兩張底牌",
              "底池限注 · 四張底牌",
              "前注 · 七張牌",
              "低牌勝 · 一次換牌",
              "自訂輪替",
              "挑戰莊家",
              "閒家、莊家或和局",
            ][index],
          )}
        </small>
      </span>
    </button>
  );
}
type Props = {
  w: Words;
  children: ReactNode;
  roomAction?: ReactNode;
  solo: (v: Mode) => void;
  create: (v: Mode) => void;
  choose: (v: Mode) => void;
  join: () => void;
  resume?: string;
  rejoin: () => void;
  open: (panel: "history" | "appearance" | "settings" | "rules") => void;
  change: () => void;
};
export function Lobby({
  w,
  children,
  roomAction,
  solo,
  create,
  choose,
  join,
  resume,
  rejoin,
  open,
  change,
}: Props) {
  const [category, set] = useState(0);
  const { p } = usePrefs();
  const history = t(w, "History", "紀錄");
  const rules = () => open("rules");
  const home = () => {
    set(0);
    window.scrollTo(0, 0);
  };
  return (
    <>
      <header>
        <div className="wrap">
          <button className="brand" onClick={home}>
            <Brand />
          </button>
          <div className="wide-links">
            <button onClick={home}>{w.home}</button>
            <button onClick={() => open("history")}>{history}</button>
            <button onClick={rules}>{w.rules}</button>
          </div>
          <nav>
            <button onClick={change} aria-label={w.language}>
              <Icon name="globe" size={18} />
              {w.change}
            </button>
            <button
              onClick={() => open("appearance")}
              aria-label={t(w, "Appearance", "外觀")}
            >
              <Icon name="theme" />
            </button>
            <button onClick={() => open("settings")} aria-label={w.settings}>
              <Icon name="settings" />
            </button>
            <button className="profile" onClick={() => open("settings")}>
              <Portrait seat={p.avatar} />
              <span>{p.nickname}</span>
            </button>
          </nav>
        </div>
      </header>
      <section className="wrap">
        <div className="heading">
          <h1>{t(w, "Game lobby", "遊戲大廳")}</h1>
          <button className="mobile-rules" onClick={rules}>
            <Icon name="info" size={17} />
            {w.rules}
          </button>
          <div className="room-actions">
            <button onClick={home}>
              <Icon name="grid" />
              {w.home}
            </button>
            <button onClick={() => create("holdem")}>
              <Icon name="plus" />
              {w.create}
            </button>
            <button onClick={join}>
              <Icon name="join" />
              {w.join}
            </button>
            {roomAction}
            {resume && (
              <button onClick={rejoin}>
                <Icon name="play" />
                {w.resume}
                <span> · {resume}</span>
              </button>
            )}
            <button onClick={() => open("history")}>
              <Icon name="clock" />
              {history}
            </button>
          </div>
        </div>
        {children}
        {category === 0 && (
          <section className="feature">
            <div
              className="orbit-art"
              style={{ backgroundImage: "url(" + base + "/art/feature.svg)" }}
            />
            <div
              className="compact-art"
              style={{ backgroundImage: "url(" + base + "/art/compact.svg)" }}
            />
            <strong>
              <Icon name="bolt" size={15} />
              {t(w, "Featured", "精選遊戲")}
            </strong>
            <button className="feature-title" onClick={() => choose("holdem")}>
              {w.holdemTitle}
            </button>
            <p>
              {p.solo.opponents + 1} {t(w, "players", "人")} · {p.solo.buyIn} BB
              ·{" "}
              {p.solo.difficulty === "normal"
                ? t(w, "Normal", "普通")
                : p.solo.difficulty === "hard"
                  ? t(w, "Hard", "困難")
                  : t(w, "Easy", "簡單")}{" "}
              · {p.solo.turnSeconds ? p.solo.turnSeconds + w.seconds : "∞"}
              <button className="edit-solo" onClick={() => choose("holdem")}>
                {t(w, "Edit setup", "編輯設定")}
              </button>
            </p>
            <div className="feature-buttons">
              <button className="primary" onClick={() => solo("holdem")}>
                <Icon name="play" size={15} />
                {t(w, "Quick play", "快速開始")}
              </button>
              <button onClick={() => create("holdem")}>
                <Icon name="group" size={17} />
                {t(w, "With friends", "與朋友玩")}
              </button>
            </div>
          </section>
        )}
        <div className="filters" role="group" aria-label={w.categories}>
          {[
            t(w, "All games", "全部遊戲"),
            w.poker,
            t(w, "Mixed", "混合"),
            t(w, "Casino", "娛樂場"),
          ].map((name, i) => (
            <button
              key={i}
              aria-pressed={category === i}
              onClick={() => set(i)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="tiles">
          {[
            modes.slice(1),
            modes.slice(0, 4),
            ["mixed" as const],
            modes.slice(5),
          ][category].map((v) => (
            <GameCard key={v} w={w} v={v} choose={() => choose(v)} />
          ))}
        </div>
        <p className="hint">{w.play}</p>
      </section>
    </>
  );
}
