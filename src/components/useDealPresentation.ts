import { useLayoutEffect, useRef, useState } from "react";
import { cardId } from "@/lib/cards";
import type { GameState } from "@/lib/game";
import { turnId } from "@/lib/turn";
import { upcards } from "@/lib/variants";

// A turn can arrive before its last face has painted. Bind readiness to the
// exact decision, never to an animation event from a previous render.
export function useDealPresentation(
  g?: GameState | null,
  seat = 0,
  offset = 0,
) {
  const [shown, setShown] = useState("");
  const active = useRef("");
  const key =
    !g || g.casino
      ? ""
      : [
          turnId(g),
          seat,
          g.variant,
          g.shownSeat,
          ...g.board.map(cardId),
          ...g.players[seat].hole.map(cardId),
          ...(g.variant === "stud"
            ? g.players.flatMap((p) => upcards(p.hole).map(cardId))
            : []),
        ].join(":");
  const deadline =
    g?.toAct === seat && g?.ledger?.online ? g.deadline : undefined;
  useLayoutEffect(() => {
    let alive = true;
    active.current = "";
    const board = document.querySelector<HTMLElement>("main.playing .board");
    const animations = (board?.getAnimations?.({ subtree: true }) ?? []).filter(
      (a) =>
        "animationName" in a &&
        ["deal", "flip", "arrive"].includes(String(a.animationName)),
    );
    const finish = () => {
      for (const a of animations) {
        try {
          a.finish();
        } catch {
          a.cancel();
        }
      }
    };
    const duration = Math.max(
      0,
      ...animations.map(
        (a) => Number(a.effect?.getComputedTiming().endTime) || 0,
      ),
    );
    // Hidden tabs may stop ticking the animation timeline. Never extend an
    // authoritative deadline for presentation, including on reconnect.
    if (
      document.hidden ||
      (deadline && deadline - Date.now() - offset <= duration + 2000)
    )
      finish();
    const watchdog = animations.length
      ? window.setTimeout(finish, duration + 300)
      : undefined;
    const visibility = () => {
      if (document.hidden) finish();
    };
    document.addEventListener("visibilitychange", visibility);
    void Promise.allSettled(animations.map((a) => a.finished)).then(() => {
      if (!alive) return;
      active.current = key;
      setShown(key);
    });
    return () => {
      alive = false;
      active.current = "";
      clearTimeout(watchdog);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [key, deadline, offset]);
  return {
    ready: !key || shown === key,
    accepts: () =>
      !!key &&
      key === active.current &&
      shown === key &&
      !document.hidden &&
      (!deadline || deadline > Date.now() + offset),
  };
}
