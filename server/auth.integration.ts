// Runs only against localhost with the disposable demo-pk-crystal project.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { defaultMix } from "../src/lib/mixed";

const auth = "http://127.0.0.1:9099";
const api = "http://127.0.0.1:8787";
const origin = "http://localhost:3100";
async function request(
  token: string,
  endpoint: string,
  body: object = {},
  from = origin,
) {
  const response = await fetch(api + "/" + endpoint, {
    method: "POST",
    headers: {
      Origin: from,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
async function verified() {
  const email = randomUUID() + "@example.test",
    password = randomUUID();
  const send = async (op: string, options: object) => {
    const res = await fetch(
      auth +
        "/identitytoolkit.googleapis.com/v1/accounts:" +
        op +
        "?key=demo-key",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(options),
      },
    );
    const data = await res.json();
    assert.ok(!data.error, data.error?.message);
    return data;
  };
  const user = await send("signUp", {
    email,
    password,
    returnSecureToken: true,
  });
  assert.equal(
    (await request(user.idToken, "open", { name: "Alex", avatar: 1 })).status,
    401,
  );
  await send("sendOobCode", {
    idToken: user.idToken,
    requestType: "VERIFY_EMAIL",
  });
  const { oobCodes } = await (
    await fetch(auth + "/emulator/v1/projects/demo-pk-crystal/oobCodes")
  ).json();
  const code = oobCodes.find((c: { email: string }) => c.email === email);
  assert.ok(code);
  await send("update", { oobCode: code.oobCode });
  return (
    await send("signInWithPassword", {
      email,
      password,
      returnSecureToken: true,
    })
  ).idToken;
}
test("Verified identities, same nicknames, isolated access, simultaneous tabs and offline receipts", async () => {
  const a = await verified(),
    b = await verified();
  const open = async (token: string) => {
    const response = await request(token, "open", { name: "Alex", avatar: 2 });
    assert.equal(response.status, 200);
    return response.data;
  };
  const user = await open(a),
    peer = await open(b);
  assert.notEqual(user.id, peer.id);
  assert.equal((await request("no-token", "wallet")).status, 401);
  assert.equal(
    (await request(a, "wallet", {}, "https://example.test")).status,
    403,
  );
  assert.equal(
    (await request(a, "accounts", { id: peer.id, available: 10000 })).status,
    403,
  );
  assert.equal((await request(a, "wallet", { uid: peer.id })).data.id, user.id);
  const id = randomUUID(),
    gift = {
      id,
      command: {
        kind: "send",
        recipient: peer.id,
        amount: 1500,
        revision: user.revision,
      },
    };
  const [one, two] = await Promise.all([
    request(a, "command", gift),
    request(a, "command", gift),
  ]);
  assert.equal(one.status, 200);
  assert.deepEqual(one, two);
  assert.equal((await request(b, "receipt", { id })).data, null);
  assert.equal((await request(a, "receipt", { id })).data.ref, one.data.ref);
  assert.equal(
    (await request(b, "history", { owner: user.id })).data[0].kind,
    "received",
  );
  assert.equal((await open(b)).available, 11500);
  const revision = (await open(a)).revision;
  const batch = await Promise.all([
    request(a, "command", {
      id: randomUUID(),
      command: { kind: "create", mode: "stud", mix: defaultMix, revision },
    }),
    request(a, "command", {
      id: randomUUID(),
      command: { ...gift.command, amount: 7000, revision },
    }),
  ]);
  assert.equal(batch.filter((v) => v.status === 200).length, 1);
  const state = await open(a);
  assert.ok(state.available >= 0);
  assert.equal(
    (
      await request(a, "command", {
        id: randomUUID(),
        command: { kind: "return", amount: 500000, stack: 500000 },
      })
    ).status,
    400,
  );
  if (state.table) {
    const end = await request(a, "command", {
      id: randomUUID(),
      command: {
        kind: "end",
        session: state.table.game.ledger.id,
        version: state.table.version,
      },
    });
    assert.equal(end.status, 200);
  }
  assert.equal((await open(a)).available + (await open(b)).available, 20000);
});

test("competing sends, duplicate manual claims, both histories and notification privacy", async () => {
  const a = await verified(),
    b = await verified();
  const open = async (token: string, name: string) =>
    (await request(token, "open", { name, avatar: 2 })).data;
  const alex = await open(a, "Alex"),
    sam = await open(b, "Sam");
  const command = {
    kind: "send",
    amount: 7500,
    recipient: sam.id,
    revision: alex.revision,
  };
  const sends = await Promise.all(
    [1, 2].map(() => request(a, "command", { id: randomUUID(), command })),
  );
  assert.deepEqual(sends.map((s) => s.status).sort(), [200, 400]);
  assert.equal(sends.find((s) => s.status === 400)?.data.error, "stale");
  const ref = sends.find((s) => s.status === 200)?.data.ref;
  for (const token of [a, b]) {
    const rows = (await request(token, "history")).data;
    assert.equal(rows.filter((r: { ref: string }) => r.ref === ref).length, 1);
  }
  const seq = (await open(b, "Sam")).unreadGift;
  assert.equal((await request(a, "notice", { seq })).data, null);
  const notices = await Promise.all(
    [1, 2].map(() => request(b, "notice", { seq })),
  );
  assert.equal(notices.filter((r) => r.data?.ref === ref).length, 1);
  const claims = await Promise.all(
    [1, 2].map(() =>
      request(b, "command", { id: randomUUID(), command: { kind: "refill" } }),
    ),
  );
  assert.deepEqual(claims.map((s) => s.status).sort(), [200, 400]);
  assert.equal((await open(b, "Sam")).available, 22500);
  assert.equal((await open(a, "Alex")).available, 2500);
});
