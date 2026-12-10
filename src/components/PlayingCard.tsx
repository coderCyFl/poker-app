import { Card, rankLabel, suitSymbol } from "@/lib/cards";

export function PlayingCard({
  card,
  faceDown = false,
  selected = false,
  dimmed = false,
  size = "md",
  onClick,
}: {
  card?: Card;
  faceDown?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  size?: "xs" | "sm" | "md" | "lg";
  onClick?: () => void;
}) {
  const suit = card?.suit ?? "s";
  return (
    <button
      type="button"
      className={`pcard pcard-${size} suit-${suit} ${faceDown ? "is-back" : ""} ${selected ? "is-selected" : ""} ${dimmed ? "is-dim" : ""}`}
      onClick={onClick}
      disabled={!onClick}
      aria-label={faceDown || !card ? "card back" : `${rankLabel(card.rank)}${suitSymbol(card.suit)}`}
    >
      {faceDown || !card ? (
        <span className="pcard-back-mark" />
      ) : (
        <>
          <span className="pcard-rank">{rankLabel(card.rank)}</span>
          <span className="pcard-suit">{suitSymbol(card.suit)}</span>
        </>
      )}
    </button>
  );
}
