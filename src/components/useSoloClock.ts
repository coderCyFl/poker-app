import {
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { GameState } from "@/lib/game";
import { soloStep } from "@/lib/ledger";
import { soloTask, SoloClock, resolveSolo } from "@/lib/turn";

export function useSoloClock(
  g: GameState | null,
  set: Dispatch<SetStateAction<GameState | null>>,
  speed: string,
  blocked: boolean,
) {
  const clock = useRef(new SoloClock());
  const [display, sample] = useState({ key: "", seconds: 0 });
  const task = soloTask(g, speed);
  const key = task?.key,
    ms = task?.ms;
  useLayoutEffect(() => {
    if (!g || !key || !ms) return;
    const watch = clock.current;
    let timer = 0,
      suspended = false;
    function tick() {
      if (!g || !key || !ms) return;
      clearTimeout(timer);
      const inactive = blocked || g.paused || suspended || document.hidden;
      const left = watch.sync(key, ms, !!inactive, Date.now());
      const seconds = Math.ceil(left / 1000);
      sample((old) =>
        old.key === key && old.seconds === seconds ? old : { key, seconds },
      );
      if (inactive) return;
      if (left) {
        timer = window.setTimeout(tick, left % 1000 || 1000);
      } else {
        const now = Date.now();
        const next = resolveSolo(g, key, now);
        set((old) => (old === g ? soloStep(g, next, now) : old));
      }
    }
    function hide() {
      suspended = true;
      tick();
    }
    function show() {
      suspended = false;
      tick();
    }
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    timer = window.setTimeout(tick, 0);
    return () => {
      clearTimeout(timer);
      watch.sync(key, ms, true, Date.now());
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [g, key, ms, blocked, set]);
  const seconds =
    task?.key === display.key ? display.seconds : Math.ceil((ms ?? 0) / 1000);
  return {
    deal: task?.kind === "deal" ? seconds : undefined,
    turn: task?.kind === "turn" ? seconds : undefined,
    expired: () => !!key && clock.current.expired(key, Date.now()),
  };
}
