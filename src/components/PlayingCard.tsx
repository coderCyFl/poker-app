import { type Card, rankLabel, suitSymbol } from "@/lib/cards";
import type { CSSProperties } from "react";
const paths = {
  s: "M12 1C10 5 1 10 1 15C1 21 8 22 11 17L8 23H16L13 17C16 22 23 21 23 15C23 10 14 5 12 1Z",
  h: "M12 22C10 19 1 13 1 7C1 1 9 0 12 6C15 0 23 1 23 7C23 13 14 19 12 22Z",
  d: "M12 0L22 12L12 24L2 12Z",
  c: "M9 10A5.4 5.4 0 1 1 15 10A5.4 5.4 0 1 1 13 16L16 23H8L11 16A5.4 5.4 0 1 1 9 10Z",
};
export function PlayingCard({
  card,
  selected,
  disabled,
  winning,
  onClick,
  order = 0,
}: {
  card: Card;
  selected?: boolean;
  disabled?: boolean;
  winning?: boolean;
  onClick?: () => void;
  order?: number;
}) {
  const rank = rankLabel(card.rank),
    suit = suitSymbol(card.suit);
  const body = (
    <>
      <span className="rank" aria-hidden>
        {rank}
      </span>
      <svg aria-hidden viewBox="0 0 24 24" fill="currentColor">
        <path d={paths[card.suit]} />
      </svg>
    </>
  );
  const props = {
    className: "card " + card.suit + (winning ? " winning" : ""),
    style: { "--i": order } as CSSProperties,
    "aria-label": rank + suit,
  };
  return onClick ? (
    <button
      disabled={disabled}
      {...props}
      aria-pressed={selected}
      onClick={onClick}
    >
      {body}
    </button>
  ) : (
    <span role="img" {...props}>
      {body}
    </span>
  );
}
