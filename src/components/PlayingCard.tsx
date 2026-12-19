import { type Card, rankLabel, suitSymbol } from "@/lib/cards";
import type { CSSProperties } from "react";
const paths = {
 s:"M12 1C10 5 1 10 1 15C1 21 8 22 11 17L8 23H16L13 17C16 22 23 21 23 15C23 10 14 5 12 1Z",
 h:"M12 22C10 19 1 13 1 7C1 1 9 0 12 6C15 0 23 1 23 7C23 13 14 19 12 22Z",
 d:"M12 0L22 12L12 24L2 12Z",
 c:"M9 10A5.4 5.4 0 1 1 15 10A5.4 5.4 0 1 1 13 16L16 23H8L11 16A5.4 5.4 0 1 1 9 10Z"
};
export function PlayingCard({
  card,
  selected,
  onClick,
  order = 0,
}: {
  card: Card;
  selected?: boolean;
  onClick?: () => void;
  order?: number;
}) {
  const rank = rankLabel(card.rank),
    suit = suitSymbol(card.suit);
  const body = (
    <>
      <span className="rank" aria-hidden>{rank}</span>
      <svg aria-hidden viewBox="0 0 24 24" fill="currentColor"><path d={paths[card.suit]}/></svg>
    </>
  );
  const props = {
    className: "card " + card.suit,
    style: { "--i": order } as CSSProperties,
    "aria-label": rank + suit,
  };
  return onClick ? (
    <button {...props} aria-pressed={selected} onClick={onClick}>
      {body}
    </button>
  ) : (
    <span role="img" {...props}>{body}</span>
  );
}

export function Crest() {
  return (
    <svg viewBox="0 0 42 44" width="36" fill="currentColor" aria-hidden>
      <path d="M21 1C16 9 2 15 2 26Q2 29 3 31Q12 24 22 27Q28 30 40 23C38 15 26 9 21 1M5 34Q11 29 20 31T40 27Q38 39 25 35L30 42H12L17 35Q11 39 5 34" />
    </svg>
  );
}

export function Portrait({ seat }: { seat: number }) {
  const colors = [
    "#e8b961",
    "#ed9064",
    "#9fded4",
    "#80bfea",
    "#d79db4",
    "#b2acfe",
  ];
  return (
    <svg
      className="portrait"
      viewBox="0 0 60 60"
      fill={colors[seat]}
      aria-hidden
    >
      <circle cx="30" cy="30" r="30" fill="#102234" />
      {seat === 0 ? (
        <path
          d="M11 20L22 27L30 14L38 27L49 20L43 39H17ZM18 42H42V45H18ZM30 24L26 31L30 36L34 31Z"
          fillRule="evenodd"
        />
      ) : seat % 2 ? (
        <>
          <path d="M8 10L24 19H36L52 10L47 29L52 36L30 53L8 36L13 29Z" />
          <path
            fill="#fff2d6"
            d="M8 36L15 32L24 36L30 46L36 36L45 32L52 36L30 53Z"
          />
          <path
            fill="#182333"
            d="M14 18L21 21L16 25ZM46 18L39 21L44 25ZM17 28L26 31L25 35L20 33ZM43 28L34 31L35 35L40 33ZM25 42H35L30 47Z"
          />
        </>
      ) : (
        <>
          <path d="M10 12L30 20L50 12L47 38L30 51L13 38Z" />
          <path d="M13 20L30 27L47 20L44 36L30 43L16 36Z" fill="#fef5df" />
          <path
            d="M16 24L28 29L23 35L18 32ZM44 24L32 29L37 35L42 32ZM26 36L30 32L34 36L30 41Z"
            fill="#122538"
          />
        </>
      )}
    </svg>
  );
}
