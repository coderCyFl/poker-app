import assert from "node:assert/strict";
import test from "node:test";
import { createInitialState } from "./game";
import { toPublicState } from "./firebaseRoom";

test("public room state does not include hole cards or the deck", () => {
  const state = createInitialState();
  const pub = toPublicState(state);
  const json = JSON.stringify(pub);
  assert.equal("deck" in pub, false);
  assert.equal(json.includes('"hole"'), false);
  assert.ok(state.players.some((p) => p.hole.length > 0));
  assert.ok(pub.players.every((p) => typeof p.holeCount === "number"));
});
