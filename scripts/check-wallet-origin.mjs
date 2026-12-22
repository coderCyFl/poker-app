// No tokens or account writes. Fail before publishing if the actual Pages origin is blocked.
import assert from "node:assert/strict";
const origin = "https://codercyfl.github.io";
const url = process.env.NEXT_PUBLIC_CRYSTAL_API + "/wallet";
const options = { redirect: "error", signal: AbortSignal.timeout(12000) };
const preflight = await fetch(url, {
  ...options,
  method: "OPTIONS",
  headers: {
    Origin: origin,
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization,content-type",
  },
});
assert.equal(preflight.status, 204);
assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
assert.match(
  preflight.headers.get("access-control-allow-methods") || "",
  /POST/,
);
for (const header of ["authorization", "content-type"]) {
  assert.ok(
    preflight.headers
      .get("access-control-allow-headers")
      ?.toLowerCase()
      .split(/,\s*/)
      .includes(header),
  );
}
const denied = await fetch(url, {
  ...options,
  method: "POST",
  headers: { Origin: origin, "Content-Type": "application/json" },
  body: "{}",
});
assert.equal(denied.status, 401);
assert.equal(denied.headers.get("access-control-allow-origin"), origin);
assert.equal((await denied.json()).error, "auth");
