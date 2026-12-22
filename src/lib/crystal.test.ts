import test from "node:test";
import assert from "node:assert/strict";
import { crystalLink, readCrystalLink, playerInput } from "./crystal";
test("personal links preserve the Pages path, reject mixed or untyped QR data and never select a room", () => {
  const origin = "https://codercyfl.github.io",
    base = "/poker-app",
    id = "2ABCDEF3";
  const link = crystalLink({ kind: "player", id }, origin, base);
  assert.equal(link, origin + base + "/?player=" + id);
  assert.equal(playerInput("  #2abcdef3\n", origin, base), id);
  assert.equal(playerInput(link, origin, base), id);
  for (const input of [
    link + "&send=100",
    link + "#x",
    link.replace(origin, "https://example.com"),
    link.replace(base, ""),
    link.replace("player", "crystalRoom"),
    link.replace("player", "room"),
    "ABC123",
    "not valid",
    "javascript:alert(1)",
  ])
    assert.equal(playerInput(input, origin, base), undefined);
  assert.equal(readCrystalLink(id, origin, base), undefined);
});
