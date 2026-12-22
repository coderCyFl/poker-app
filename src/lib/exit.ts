import { type GameState, applyAction } from "./game";
import { chooseBotAction } from "./bots";
import { requestExit, soloStep } from "./ledger";
import { leavingAction } from "./turn";

// An explicit immediate solo exit runs only the unfinished hand. Every move
// still goes through the normal actor, payout and receipt checks.
export function exitSolo(g: GameState, now: number, rng = Math.random) {
  if (g.casino || !g.solo || g.ledger?.ended) return g;
  const result = structuredClone(g);
  requestExit(result, 0, true, now);
  return playOut(result, now, rng);
}

export function playOut(g: GameState, now: number, rng = Math.random) {
  if (
    !g.solo ||
    g.casino ||
    g.ledger?.online ||
    (!g.players[0].folded && !g.ledger?.ending)
  )
    return g;
  let result = g;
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

// Optional solo study only. Copy the stub and burn in normal street order.
// Never expose a live or shared table, and never append these to the board.
export function rabbit(g: GameState) {
  if (
    !g.solo ||
    !g.practice ||
    g.ledger?.online ||
    g.street !== "showdown" ||
    !g.winners.length ||
    !["holdem", "omaha"].includes(g.variant) ||
    g.board.length === 5 ||
    g.players.filter((p) => p.hole.length && !p.folded).length !== 1
  )
    return [];
  const stub = g.deck.slice(),
    runout = g.board.slice();
  while (runout.length < 5) {
    stub.pop();
    for (let n = runout.length ? 1 : 3; n > 0; n--) runout.push(stub.pop()!);
  }
  return runout.slice(g.board.length);
}
export function topUp(g: GameState) {
  if (
    !g.solo ||
    g.ledger?.online ||
    g.street !== "showdown" ||
    g.casino ||
    g.ledger?.ended ||
    g.ledger?.ending
  )
    return g;
  const amount = g.solo.buyIn * 100;
  if (g.players[0].stack >= amount) return g;
  const next = structuredClone(g);
  next.players[0].stack = amount;
  return next;
}
