import { useEffect, useState } from "react";
import { units } from "@/lib/information";
import { usePrefs, t } from "./ThemeProvider";
import { type GameState } from "@/lib/game";
import { gameName, type Lang, type Words } from "@/lib/i18n";
import { variants, studAnte, studBringIn } from "@/lib/variants";

export function Guide({ w, v }: { w: Words; v: import("@/lib/mixed").Mode }) {
  if (v === "blackjack" || v === "baccarat")
    return (
      <>
        <h3>{gameName(w, v)}</h3>
        <p>{w[`${v}Guide`]}</p>
      </>
    );
  if (v === "mixed")
    return (
      <>
        <h3>{w.custom}</h3>
        <p>{w.mixGuide}</p>
      </>
    );
  return (
    <>
      <h3>
        {gameName(w, v)} · {v === "draw" ? w.low : w.high}
      </h3>
      <p>
        {v === "draw"
          ? w.guide
          : v === "stud"
            ? w.studGuide
            : v === "omaha"
              ? w.omahaGuide
              : w.holdemGuide}
      </p>
      {v === "draw" && <p>{w.score}</p>}
    </>
  );
}
export function Settings({
  game: g,
  w,
  lang,
  change,
}: {
  game: GameState;
  w: Words;
  lang: Lang;
  change: (l: Lang) => void;
}) {
  const { p, update } = usePrefs();
  const amount = units(g, p.units);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.floor((now - g.startedAt) / 1000));
  const clock = [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  const stacks = g.players.filter((p) => !p.sittingOut).map((p) => p.stack);
  if (!stacks.length) stacks.push(0);
  const stud = g.variant === "stud";
  return (
    <div className="settings">
      <div className="presets" role="group" aria-label={w.languageTitle}>
        {(["en", "zh"] as const).map((l) => (
          <button key={l} onClick={() => change(l)} aria-pressed={lang === l}>
            {l === "en" ? "EN" : "繁中"}
          </button>
        ))}
      </div>
      {g.casino ? (
        <Guide w={w} v={g.casino.kind} />
      ) : (
        <>
          <label>
            {t(w, "Display amounts", "籌碼顯示")}
            <select
              value={p.units}
              onChange={(e) => update({ units: e.target.value })}
            >
              <option value="chips">{w.chips}</option>
              <option value="bb">BB</option>
            </select>
          </label>
          {stud && (
            <small>
              {t(
                w,
                "Stud uses chips, ante and bring-in.",
                "梭哈以籌碼、前注和帶入注顯示。",
              )}
            </small>
          )}
          <dl>
            <dt>{w.game}</dt>
            <dd>{gameName(w, g.variant)}</dd>
            <dt>{stud ? w.bring : w.blinds}</dt>
            <dd>{stud ? studBringIn : "50 / 100"}</dd>
            <dt>{w.ante}</dt>
            <dd>{stud ? studAnte : 0}</dd>
            <dt>{w.level}</dt>
            <dd>{g.startedAt ? clock : "—"}</dd>
          </dl>
        </>
      )}
      <h3>{w.stats}</h3>
      <dl>
        <dt>{w.minStack}</dt>
        <dd>{amount(Math.min(...stacks))}</dd>
        <dt>{w.avgStack}</dt>
        <dd>{amount(stacks.reduce((a, b) => a + b, 0) / stacks.length)}</dd>
        <dt>{w.maxStack}</dt>
        <dd>{amount(Math.max(...stacks))}</dd>
      </dl>
      {!g.casino && (
        <>
          <Guide w={w} v={g.variant} />
          <p>{w.scale}</p>
        </>
      )}
    </div>
  );
}

export function MixEditor({
  mix,
  update,
  w,
}: {
  mix: import("@/lib/mixed").Mix;
  update: (m: import("@/lib/mixed").Mix) => void;
  w: Words;
}) {
  const { order } = mix;
  return (
    <div className="mix-editor">
      <p>{w.mixGuide}</p>
      {[...order, ...variants.filter((v) => !order.includes(v))].map((v, i) => {
        const on = order.includes(v);
        return (
          <div className="presets" key={v}>
            <button
              aria-pressed={on}
              onClick={() =>
                update({
                  ...mix,
                  order: on ? order.filter((x) => x !== v) : [...order, v],
                })
              }
            >
              {on ? i + 1 + " · " : "+ "}
              {gameName(w, v)}
            </button>
            <button
              aria-label={w.move + " " + gameName(w, v)}
              disabled={!on || !i}
              onClick={() => {
                const copy = [...order];
                copy.splice(i, 1);
                copy.splice(i - 1, 0, v);
                update({ ...mix, order: copy });
              }}
            >
              ↑
            </button>
          </div>
        );
      })}
      <p>{w.rotation}</p>
      <div className="presets">
        {([1, 3, 6, "orbit"] as const).map((length) => (
          <button
            key={length}
            aria-pressed={mix.length === length}
            onClick={() => update({ ...mix, length })}
          >
            {length === "orbit" ? w.orbit : length}
          </button>
        ))}
      </div>
      <div className="presets">
        {[false, true].map((random) => (
          <button
            key={String(random)}
            aria-pressed={mix.random === random}
            onClick={() => update({ ...mix, random })}
          >
            {random ? w.random : w.sequence}
          </button>
        ))}
      </div>
    </div>
  );
}
