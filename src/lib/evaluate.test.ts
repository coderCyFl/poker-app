import assert from "node:assert/strict";
import test from "node:test";
import { Card, Suit } from "./cards";
import { compare27, evaluate27 } from "./evaluate";

const c = (rank: number, suit: Suit): Card => ({ rank, suit });

test("7-5-4-3-2 rainbow is the nuts and beats 8-low", () => {
  const nuts = [c(7, "s"), c(5, "h"), c(4, "d"), c(3, "c"), c(2, "s")];
  const eight = [c(8, "s"), c(6, "h"), c(4, "d"), c(3, "c"), c(2, "d")];
  assert.equal(evaluate27(nuts).category, "low");
  assert.ok(compare27(nuts, eight) < 0);
});

test("a pair is worse than an ace-high unpaired low", () => {
  const aceLow = [c(14, "s"), c(8, "h"), c(6, "d"), c(4, "c"), c(2, "s")];
  const pair = [c(2, "s"), c(2, "h"), c(7, "d"), c(5, "c"), c(4, "s")];
  assert.equal(evaluate27(pair).category, "pair");
  assert.ok(compare27(aceLow, pair) < 0);
});

test("ace is high, so A-2-3-4-5 is not a straight", () => {
  const wheel = [c(14, "s"), c(5, "h"), c(4, "d"), c(3, "c"), c(2, "s")];
  const straight = [c(6, "s"), c(5, "h"), c(4, "d"), c(3, "c"), c(2, "d")];
  assert.equal(evaluate27(wheel).category, "low");
  assert.equal(evaluate27(straight).category, "straight");
  assert.ok(compare27(wheel, straight) < 0);
});

test("straights are worse than trips, flushes are worse than straights", () => {
  const trips = [c(4, "s"), c(4, "h"), c(4, "d"), c(9, "c"), c(2, "s")];
  const straight = [c(7, "s"), c(6, "h"), c(5, "d"), c(4, "c"), c(3, "s")];
  const flush = [c(9, "h"), c(7, "h"), c(5, "h"), c(4, "h"), c(2, "h")];
  assert.ok(compare27(trips, straight) < 0);
  assert.ok(compare27(straight, flush) < 0);
});
