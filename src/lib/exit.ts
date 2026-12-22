import { type GameState, applyAction } from "./game";
import { chooseBotAction } from "./bots";
import { requestExit, soloStep } from "./ledger";
import { leavingAction } from "./turn";

// An explicit immediate solo exit runs only the unfinished hand. Every move
// still goes through the normal actor, payout and receipt checks.
export function exitSolo(g: GameState, now: number, rng = Math.random) {
  if (g.casino || !g.solo || g.ledger?.ended) return g;
  let result = structuredClone(g);
  requestExit(result, 0, true, now);
  while (result.toAct !== null) {
    const seat = result.toAct;
    const next = applyAction(
      result,
      seat,
      seat === 0 ? leavingAction(result) : chooseBotAction(result, seat, rng),
      rng,
      seat ? "bot" : "leave",
    );
    if (next === result) throw Error("Illegal exit action");
    result = soloStep(result, next, now);
  }
  return result;
}
