import {
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { GameState } from "@/lib/game";
import { soloStep } from "@/lib/ledger";
import { practiceKey, packPractice, type SavedClock } from "@/lib/practiceSave";
import { turnId, soloTask, SoloClock, resolveSolo } from "@/lib/turn";

export function useSoloClock(
  g: GameState | null,
  set: Dispatch<SetStateAction<GameState | null>>,
  speed: string,
  blocked: boolean,
  restored?: SavedClock,
) {
  const clock = useRef(new SoloClock());
  const [display, sample] = useState({ key: "", seconds: 0 });
  const task = soloTask(g, speed);
  const key = task?.key,
    ms = task?.ms;
  useLayoutEffect(() => {
    if (!g || !g.practice) return;
    const watch = clock.current;
    if (key && ms)
      watch.sync(
        key,
        restored?.key === key ? Math.min(ms, restored.left) : ms,
        true,
        Date.now(),
      );
    function save() {
      if (!g) return;
      try {
        const time = g.casino
          ? { key: turnId(g), left: Math.max(0, g.deadline! - Date.now()) }
          : key
            ? { key, left: watch.left(Date.now()) }
            : undefined;
        const data = packPractice(g, time);
        if (data) sessionStorage.setItem(practiceKey, data);
        else if (g.ledger?.ended) sessionStorage.removeItem(practiceKey);
      } catch {
        window.dispatchEvent(new Event("pk.storage-full"));
      }
    }
    save();
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, [g, key, ms, restored]);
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
    task?.key === display.key
      ? display.seconds
      : Math.ceil(
          (restored && restored.key === key ? restored.left : (ms ?? 0)) / 1000,
        );
  return {
    deal: task?.kind === "deal" ? seconds : undefined,
    turn: task?.kind === "turn" ? seconds : undefined,
    expired: () => !!key && clock.current.expired(key, Date.now()),
  };
}
