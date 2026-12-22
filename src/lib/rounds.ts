import { setupCasino } from "./casino";
import { rotation, rotate, type Mode, type Mix, defaultMix } from "./mixed";
import {
  createInitialState,
  STARTING_STACK,
  startHand,
  type GameState,
  type SoloOptions,
} from "./game";

export function advancePoker(
  state: GameState,
  now: number,
  solo: boolean,
  rng = Math.random,
): GameState {
  if (state.street !== "showdown" || !state.winners.length) return state;
  const eligible = state.players.filter((p) => !p.sittingOut && p.stack > 0);
  if (
    state.paused ||
    eligible.length < 2 ||
    (solo && !state.players[0].stack)
  ) {
    return state.deadline ? { ...state, deadline: undefined } : state;
  }
  if (!state.deadline)
    return { ...state, deadline: now + (state.dealSeconds ?? 5) * 1000 };
  if (now < state.deadline) return state;
  const m = state.mix;
  const variant = m && m.hand === m.limit ? m.next : state.variant;
  const history = [
    ...(state.history ?? []),
    { variant: state.variant, hand: state.handNo, awards: state.awards ?? [] },
  ].slice(-100);
  const next = startHand(
    { ...state, history, variant, mix: m && rotate(m, eligible.length, rng) },
    rng,
  );
  if (next.street === "showdown")
    next.deadline = now + (state.dealSeconds ?? 5) * 1000;
  return next;
}

export function createTable(
  mode: Mode,
  online = false,
  mix: Mix = defaultMix,
  now = Date.now(),
  rng = Math.random,
  options?: Partial<SoloOptions>,
) {
  const variant =
    mode === "mixed"
      ? mix.order[0]
      : mode === "blackjack" || mode === "baccarat"
        ? "holdem"
        : mode;
  const state = createInitialState(variant, false, options);
  if (online || mode === "blackjack" || mode === "baccarat") delete state.solo;
  state.startedAt = now;
  // Only a locally generated practice deal can be resumed in this tab.
  if (!online && rng === Math.random) state.practice = { seed: 0, draws: [] };
  if (online) {
    for (const p of state.players) {
      p.stack = STARTING_STACK;
      p.nameEn = "Player " + (p.id + 1);
      p.nameZh = "玩家 " + (p.id + 1);
      p.sittingOut = p.id !== 0;
    }
  }
  if (mode === "blackjack" || mode === "baccarat") {
    for (const p of state.players) {
      p.stack = STARTING_STACK;
      p.sittingOut = p.id !== 0;
    }
    return setupCasino(state, mode, now, rng);
  }
  if (mode === "mixed")
    state.mix = rotation(
      mix,
      variant,
      online ? 1 : state.solo!.opponents + 1,
      rng,
    );
  return startHand(state, rng);
}
