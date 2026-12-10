import assert from "node:assert/strict";
import test from "node:test";
import { makeRoomCode, normalizeRoomCode, roomConnection, roomLink } from "./room";

test("room codes are 6 unambiguous characters", () => {
  const code = makeRoomCode(() => 0);
  assert.equal(code.length, 6);
  assert.match(code, /^[A-Z0-9]+$/);
});

test("normalize keeps a short uppercase code", () => {
  assert.equal(normalizeRoomCode("ab-12xyZZ"), "AB12XY");
});

test("room sync stays not connected while database rules deny access", () => {
  assert.equal(roomConnection(), "not-connected");
});

test("room link carries the code", () => {
  assert.equal(roomLink("AB12XY", "https://example.com", "/poker-app"), "https://example.com/poker-app/?room=AB12XY");
});
