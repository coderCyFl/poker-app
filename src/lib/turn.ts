import {
  applyAction,
  toCallAmount,
  type GameState,
  type HeroAction,
} from "./game";
import { chooseBotAction } from "./bots";
import { advancePoker } from "./rounds";

export function turnId(g: GameState) {
  return [
    g.ledger?.id ?? g.startedAt,
    g.handNo,
    g.street,
    g.toAct,
    g.serial ?? 0,
  ].join("/");
}
export function automaticAction(g: GameState): HeroAction {
  return g.street === "draw"
    ? { type: "draw", discard: [] }
    : { type: toCallAmount(g, g.toAct!) ? "fold" : "check" };
}
export function soloTask(g: GameState | null, speed: string) {
  if (!g || g.casino || g.ledger?.ended) return;
  const key = turnId(g);
  if (g.street === "showdown") {
    if (
      !g.winners.length ||
      !g.players[0].stack ||
      g.players.filter((p) => !p.sittingOut && p.stack).length < 2
    )
      return;
    return { key, ms: (g.dealSeconds ?? 5) * 1000, kind: "deal" as const };
  }
  if (g.toAct === null) return;
  if (g.toAct)
    return {
      key,
      ms: speed === "fast" ? 350 : speed === "slow" ? 1200 : 770,
      kind: "bot" as const,
    };
  if (g.solo?.turnSeconds)
    return { key, ms: g.solo.turnSeconds * 1000, kind: "turn" as const };
}

// Elapsed time counts only while the table is foregrounded and unblocked.
export class SoloClock {
  private key = "";
  private remaining = 0;
  private since?: number;
  sync(key: string, duration: number, blocked: boolean, now: number) {
    if (key !== this.key) {
      this.key = key;
      this.remaining = duration;
    } else this.remaining = this.left(now);
    this.since = blocked ? undefined : now;
    return this.remaining;
  }
  left(now: number) {
    return Math.max(
      0,
      this.remaining -
        (this.since === undefined ? 0 : Math.max(0, now - this.since)),
    );
  }
  expired(key: string, now: number) {
    return this.key === key && this.since !== undefined && !this.left(now);
  }
}

export function resolveSolo(g: GameState, key: string, now: number) {
  if (g.paused || g.ledger?.ended || key !== turnId(g) || g.casino) return g;
  if (g.street === "showdown")
    return advancePoker({ ...g, deadline: now }, now, true);
  if (g.toAct === null) return g;
  if (g.toAct !== 0)
    return applyAction(
      g,
      g.toAct,
      chooseBotAction(g, g.toAct),
      Math.random,
      "bot",
    );
  return g.solo?.turnSeconds
    ? applyAction(g, 0, automaticAction(g), Math.random, "timeout")
    : g;
}

export function canFoldNow(g: GameState, seat: number) {
  return (
    g.toAct === seat &&
    !g.casino &&
    g.street !== "draw" &&
    g.street !== "showdown" &&
    !g.players[seat].allIn
  );
}
export function leavingAction(g: GameState): HeroAction {
  return g.toAct !== null && canFoldNow(g, g.toAct)
    ? { type: "fold" }
    : automaticAction(g);
}
