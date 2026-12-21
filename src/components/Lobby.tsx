import type { Mode } from "@/lib/mixed";
import { PlayingCard } from "./PlayingCard";
import { useState } from "react";
import { gameName } from "@/lib/i18n";
import { variants } from "@/lib/variants";
import styles from "@/app/page.module.css";
import type { ReactNode } from "react";
import type { Words } from "@/lib/i18n";
import "./lobby.css";

export function AceOfSpades() {
  return (
    <svg className="ace" viewBox="0 0 72 100" aria-hidden="true">
      <rect x="1" y="1" width="70" height="98" rx="6" fill="#f3ecda" />
      <rect
        x="4"
        y="4"
        width="64"
        height="92"
        rx="3"
        fill="none"
        stroke="#b29865"
        strokeWidth=".8"
      />
      <g fill="#132923">
        <g id="ace-corner">
          <text
            x="12"
            y="18"
            textAnchor="middle"
            fontFamily="Georgia,serif"
            fontSize="13"
          >
            A
          </text>
          <path d="M12 20c-1 2-4 3-4 5s2 3 3.5 1L10 29h4l-1.5-3c1.5 2 3.5 1 3.5-1s-3-3-4-5Z" />
        </g>
        <use href="#ace-corner" transform="rotate(180 36 50)" />
        <path d="M36 23C30 34 14 39 14 52c0 12 15 15 20 5-1 7-4 11-9 15h22c-5-4-8-8-9-15 5 10 20 7 20-5 0-13-16-18-22-29Z" />
      </g>
      <path
        d="M36 30C30 38 18 42 18 52c0 7 8 10 13 4M36 30C42 38 54 42 54 52c0 7-8 10-13 4M30 69h12"
        fill="none"
        stroke="#c2a46c"
        strokeWidth="1"
      />
      <path
        fill="#dcc189"
        d="m36 37 2.3 9.7L46 49l-7.7 2.3L36 61l-2.3-9.7L26 49l7.7-2.3Z"
      />
    </svg>
  );
}

const groups = {
  poker: variants,
  mixed: ["mixed"],
  casino: ["blackjack", "baccarat"],
} as const;
const art: Record<Mode, number[]> = {
  holdem: [14, 14],
  omaha: [10, 11, 12, 13],
  stud: [7, 7, 7],
  draw: [7, 5, 2],
  mixed: [14, 7, 2, 13],
  blackjack: [14, 13],
  baccarat: [5, 4],
};
type Props = {
  w: Words;
  busy: boolean;
  solo: (v: Mode) => void;
  create: (v: Mode) => void;
  rules: (v: Mode) => void;
  join: () => void;
  children: ReactNode;
};
export function Lobby({ w, busy, solo, create, join, rules, children }: Props) {
  const [filter, setFilter] = useState<keyof typeof groups | "all">("all");
  return (
    <section className={styles.home}>
      <div className={styles.heading}>
        <div>
          <h1>{w.modes}</h1>
          <span>{w.play}</span>
        </div>
        <button disabled={busy} onClick={join}>
          {w.join} ↗
        </button>
      </div>
      <div role="group" aria-label={w.categories} className={styles.tabs}>
        {(["all", "poker", "mixed", "casino"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            aria-pressed={filter === k}
          >
            {k === "all" ? w.allGames : w[k]}
          </button>
        ))}
      </div>
      {(["poker", "mixed", "casino"] as const).map((group, i) =>
        filter === "all" || filter === group ? (
          <section className={styles.group} key={group}>
            <h2>
              {"♠♣♦"[i]} {w[group]}
            </h2>
            <div className={styles.list}>
              {groups[group].map((v) => (
                <article key={v}>
                  <div className={styles.art} aria-hidden>
                    {art[v].map((rank, index) => (
                      <PlayingCard
                        key={index}
                        card={{
                          rank,
                          suit: (["s", "h", "c", "d"] as const)[index],
                        }}
                      />
                    ))}
                  </div>
                  <h3>{gameName(w, v)}</h3>
                  <p>{w[`${v}Short`]}</p>
                  <button className={styles.help} onClick={() => rules(v)}>
                    {w.rules} ↗
                  </button>
                  <div className={styles.controls}>
                    <button disabled={busy} onClick={() => solo(v)}>
                      {w.single}
                    </button>
                    <button disabled={busy} onClick={() => create(v)}>
                      {w.choose}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null,
      )}
      {children}
    </section>
  );
}
