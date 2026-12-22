import { strict as assert } from "node:assert";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { Store } from "./store";
import type { Command } from "../src/lib/crystal";
import { defaultMix } from "../src/lib/mixed";
import { mulberry32 } from "../src/lib/cards";
import { net } from "../src/lib/ledger";
const file = () =>
  join(mkdtempSync(join(tmpdir(), "crystal-")), "wallet.sqlite");
const day = 86400000;
function fixture(path = ":memory:") {
  let now = Date.UTC(2026, 1, 1, 23, 59, 59);
  const db = new Store(path, () => now, mulberry32(10));
  const a = db.open("a", "Alex", 1),
    b = db.open("b", "Alex", 2);
  const read = (uid = "a") => db.read(uid);
  const run = (uid: string, cmd: Command, key: string = randomUUID()) =>
    db.execute(uid, key, cmd);
  const create = (
    mode: "holdem" | "mixed" | "stud" | "draw" | "omaha" = "holdem",
  ) =>
    run("a", {
      kind: "create",
      mode,
      revision: read().revision,
      mix: { ...defaultMix, order: ["stud", "draw"], length: 1 },
    }).code!;
  const seat = (code: string, uid = "b") =>
    run(uid, { kind: "join", code, revision: read(uid).revision });
  const move = (
    uid: string,
    action: Extract<Command, { kind: "move" }>["action"],
  ) => {
    const t = read(uid).table!;
    return run(uid, {
      kind: "move",
      action,
      version: t.version,
      session: t.game.ledger!.id,
    });
  };
  const leave = (uid = "a", end = false) => {
    const t = read(uid).table!;
    return run(uid, {
      kind: end ? "end" : "exit",
      session: t.game.ledger!.id,
      version: t.version,
    });
  };
  return {
    db,
    read,
    a,
    b,
    create,
    seat,
    run,
    move,
    leave,
    tick: (ms: number) => {
      now += ms;
      db.tick();
    },
  };
}
test("welcome once, daily UTC, exact identity, invalid requests and idempotency", () => {
  const { a, b, db, run, tick, read } = fixture();
  assert.equal(db.open("a", "Someone", 0).id, a.id);
  assert.equal(read().available, 10000);
  assert.notEqual(a.id, b.id);
  assert.deepEqual(db.lookup("a", b.id), {
    name: b.name,
    id: b.id,
    avatar: b.avatar,
  });
  assert.throws(() => db.lookup("a", "Alex"), /unknown/);
  assert.throws(() => db.read("stranger"), /auth/);
  const key = randomUUID();
  const send = {
    kind: "send" as const,
    revision: a.revision,
    amount: 1500,
    recipient: b.id,
  };
  for (const n of [0, -1, 0.5, 1e15, 10001])
    assert.throws(() => run("a", { ...send, amount: n }));
  assert.throws(() => run("a", { ...send, recipient: a.id }), /self/);
  const first = run("a", send, key);
  assert.deepEqual(first, run("a", send, key));
  assert.deepEqual(db.receipt("a", key), first);
  assert.equal(db.receipt("b", key), null);
  assert.throws(() => run("a", { ...send, amount: 20 }, key), /conflict/);
  assert.throws(() => run("a", send), /stale/);
  assert.equal(read("b").recent[0].ref, first.ref);
  run("b", { kind: "refill" });
  assert.throws(() => run("b", { kind: "refill" }), /daily/);
  tick(1001);
  run("b", { kind: "refill" });
  assert.equal(db.audit().issued, 30000);
  db.close();
});
test("10,000 − 5,000 − 1,500 + 7,400 = 10,900 and gifts never change poker results", () => {
  const { db, run, create, seat, move, read, leave, b } = fixture();
  const code = create();
  seat(code);
  const initial = read().table!;
  run("a", {
    kind: "send",
    revision: read().revision,
    recipient: b.id,
    amount: 1500,
  });
  assert.equal(read().available, 3500);
  assert.deepEqual(read().table, initial);
  assert.equal(net(read("b").table!.game.ledger!.people[1]), 0);
  move("a", { type: "raise", amount: 2400 });
  move("b", { type: "call" });
  move("b", { type: "check" });
  move("a", { type: "bet", amount: 100 });
  move("b", { type: "fold" });
  const g = read().table!.game;
  assert.equal(g.players[0].stack, 7400);
  assert.equal(net(g.ledger!.people[0]), 2400);
  assert.equal(read("b").available, 6500);
  assert.equal(read("b").recent[0].amount, 1500);
  leave("a", true);
  assert.equal(read().available, 10900);
  assert.equal(read().available - 10000, 900);
  assert.equal(read().recent[1].amount, -1500);
  assert.equal(read("b").available, 9100);
  assert.equal(net(read().lastReceipt!.ledger.people[0]), 2400);
  assert.deepEqual(db.audit(), { available: 20000, issued: 20000, locked: 0 });
  db.close();
});
test("Independent connections, concurrent funding vs transfer, offline recipient, restart and retry", () => {
  const path = file(),
    { a, b, read, db, create } = fixture(path);
  const second = new Store(path);
  const code = create();
  const send = {
    kind: "send" as const,
    amount: 5000,
    recipient: b.id,
    revision: a.revision,
  };
  assert.throws(() => second.execute("a", randomUUID(), send), /stale/);
  const key = randomUUID(),
    request = { ...send, revision: read().revision };
  const receipt = second.execute("a", key, request);
  assert.throws(() => db.execute("a", randomUUID(), request), /stale/);
  second.close();
  db.close();
  const resume = new Store(path);
  assert.equal(resume.read("b").available, 15000);
  assert.deepEqual(resume.execute("a", key, request), receipt);
  resume.execute("a", randomUUID(), { kind: "join", code, revision: 0 });
  assert.equal(resume.read("a").available, 0);
  assert.equal(resume.read("a").atTable, 5000);
  resume.audit();
  resume.close();
});
test("Failed seat, failed journal write and repeated exit are atomic", () => {
  const path = file(),
    { db, read, seat, create, run } = fixture(path);
  assert.throws(() => seat("MISSING2"), /room/);
  const conn = new DatabaseSync(path);
  const code = create();
  conn.exec(
    "CREATE TRIGGER fail_buy BEFORE INSERT ON journal WHEN NEW.kind='buy' BEGIN SELECT RAISE(ABORT,'seat failed'); END",
  );
  assert.throws(() => seat(code), /seat failed/);
  assert.equal(read("b").available, 10000);
  assert.equal(read("b").recent.length, 1);
  assert.equal(read().table!.peers.length, 0);
  conn.exec("DROP TRIGGER fail_buy");
  const t = read().table!,
    key = randomUUID();
  const exit = {
    kind: "exit" as const,
    version: t.version,
    session: t.game.ledger!.id,
  };
  const res = run("a", exit, key);
  assert.deepEqual(run("a", exit, key), res);
  assert.throws(() => run("a", exit), /room/);
  assert.equal(read().recent.filter((x) => x.kind === "return").length, 1);
  assert.throws(() => conn.exec("DELETE FROM journal"), /immutable/);
  db.audit();
  conn.exec("UPDATE accounts SET available=10001 WHERE uid='a'");
  assert.throws(() => db.audit(), /inconsistent/);
  conn.close();
  db.close();
});
test("All Stud streets protect concealed hands, Mixed rotates, leave waits and host loss is recoverable", () => {
  const { read, create, seat, move, leave, db, tick } = fixture();
  seat(create("mixed"));
  for (let n = 3; n <= 7; n++) {
    const t = read().table!,
      p = read("b").table!;
    assert.equal(t.game.players[0].hole.length, n);
    assert.deepEqual(p.game.deck, []);
    assert.deepEqual(p.game.previousHero, []);
    assert.deepEqual(
      p.game.players[0].hole.slice(2, 6),
      t.game.players[0].hole.slice(2, 6),
    );
    assert.deepEqual(p.game.players[0].hole.slice(0, 2), [
      { rank: 2, suit: "s" },
      { rank: 2, suit: "s" },
    ]);
    if (n === 7)
      assert.deepEqual(p.game.players[0].hole[6], p.game.players[0].hole[0]);
    for (let i = 0; i < 2; i++)
      move(read().table!.game.toAct ? "b" : "a", {
        type: n === 3 && !i ? "call" : "check",
      });
  }
  assert.equal(read().table!.game.street, "showdown");
  tick(5100);
  assert.equal(read().table!.game.variant, "draw");
  leave();
  assert.equal(read().atTable, 0);
  assert.ok(read().pending > 0);
  tick(day + 1);
  assert.ok(!read().table && !read("b").table);
  assert.equal(db.audit().locked, 0);
  db.close();
});
test("Busted seat requires explicit rebuy at boundary, gifts and claims remain off ledger", () => {
  const { create, seat, db, read, run, move } = fixture();
  seat(create());
  const rebuy = (uid: string) =>
    run(uid, {
      kind: "rebuy",
      session: read().table!.game.ledger!.id,
      revision: read(uid).revision,
    });
  assert.throws(() => rebuy("a"), /boundary/);
  move("a", { type: "raise", amount: 5000 });
  move("b", { type: "call" });
  const loser = read().table!.game.players[0].stack === 0 ? "a" : "b";
  assert.equal(read(loser).atTable, 0);
  const before = read(loser).table!.game.ledger!;
  run(loser, { kind: "refill" });
  assert.deepEqual(read(loser).table!.game.ledger, before);
  rebuy(loser);
  assert.equal(read(loser).atTable, 5000);
  assert.equal(read(loser).available, 5000);
  assert.equal(
    net(read(loser).table!.game.ledger!.people[loser === "a" ? 0 : 1]),
    -5000,
  );
  assert.throws(() => rebuy(loser), /boundary/);
  db.audit();
  db.close();
});

test("a queued immediate exit waits for the right actor and returns once", () => {
  const { db, create, seat, read, run, move, tick } = fixture();
  seat(create());
  const t = read("b").table!;
  const cmd = {
    kind: "leaveNow" as const,
    session: t.game.ledger!.id,
    version: t.version,
  };
  const ref = randomUUID();
  run("b", cmd, ref);
  run("b", cmd, ref);
  assert.equal(read("b").available, 5000);
  assert.equal(read("b").pending, 5000);
  assert.equal(read("a").table!.game.toAct, 0);
  move("a", { type: "call" });
  tick(2500);
  assert.equal(read("b").recent.filter((r) => r.kind === "return").length, 1);
  assert.ok(!read("b").table);
  assert.equal(
    read("b").available + read("a").atTable + read("a").available,
    20000,
  );
  db.audit();
  db.close();
});
test("wallet reads do not keep an abandoned seat alive", () => {
  const { db, create, seat, read, tick } = fixture();
  seat(create());
  tick(24000);
  db.read("b", true);
  read("a");
  tick(24000);
  assert.equal(read("b").table!.game.notice?.source, "disconnect");
  assert.equal(read("b").table!.game.ledger!.last, 1);
  db.audit();
  db.close();
});

test("six seat limit, unauthorized host commands and no failed seventh debit", () => {
  const { db, create, seat, read, leave } = fixture();
  const room = create();
  seat(room);
  for (const uid of ["c", "d", "e", "f", "g"]) db.open(uid, uid, 0);
  for (const uid of ["c", "d", "e", "f"]) seat(room, uid);
  assert.equal(read().table!.game.ledger!.people.length, 6);
  assert.throws(() => seat(room, "g"), /full/);
  assert.equal(read("g").available, 10000);
  assert.throws(() => leave("b", true), /forbidden/);
  db.audit();
  db.close();
});

test("Alex and Sam • welcome, offline gift, 2,500 poker result, restart and one daily claim", () => {
  const path = file();
  const db = new Store(path, Date.now, mulberry32(10));
  const a = db.open("alex", "Alex", 0),
    b = db.open("sam", "Sam", 1);
  assert.equal(a.welcomed, true);
  assert.equal(db.open("alex", "Alex", 0).welcomed, false);
  const check = (alex: number, sam: number, locked = 0, issued = 20000) => {
    assert.equal(db.read("alex").available, alex);
    assert.equal(db.read("sam").available, sam);
    assert.deepEqual(db.audit(), { issued, available: alex + sam, locked });
  };
  check(10000, 10000);
  const id = randomUUID(),
    gift = {
      kind: "send",
      revision: a.revision,
      recipient: b.id,
      amount: 2000,
    } as const;
  const receipt = db.execute("alex", id, gift);
  assert.deepEqual(db.execute("alex", id, gift), receipt);
  for (const uid of ["alex", "sam"])
    assert.equal(
      db.history(uid).filter((r) => r.ref === receipt.ref).length,
      1,
    );
  check(8000, 12000);
  const code = db.execute("alex", randomUUID(), {
    kind: "create",
    mode: "holdem",
    mix: defaultMix,
    revision: db.read("alex").revision,
  }).code!;
  const { session, mode } = db.preview("sam", code);
  assert.equal(mode, "holdem");
  const join = {
    kind: "join",
    code,
    session,
    revision: db.read("sam").revision,
  } as const;
  assert.throws(
    () => db.execute("sam", randomUUID(), { ...join, session: "expired" }),
    /stale/,
  );
  assert.equal(db.read("sam").available, 12000);
  db.execute("sam", randomUUID(), join);
  check(3000, 7000, 10000);
  const move = (
    uid: string,
    action: Extract<Command, { kind: "move" }>["action"],
  ) =>
    db.execute(uid, randomUUID(), {
      kind: "move",
      session,
      version: db.read(uid).table!.version,
      action,
    });
  move("alex", { type: "raise", amount: 2500 });
  move("sam", { type: "call" });
  move("sam", { type: "check" });
  move("alex", { type: "bet", amount: 100 });
  move("sam", { type: "fold" });
  db.execute("alex", randomUUID(), {
    kind: "end",
    session,
    version: db.read("alex").table!.version,
  });
  check(10500, 9500);
  assert.deepEqual(
    db.read("alex").lastReceipt!.ledger.people.map(net),
    [2500, -2500],
  );
  assert.deepEqual(
    ["alex", "sam"].map((uid) => db.history(uid)[0].pokerNet),
    [2500, -2500],
  );
  const claim = randomUUID();
  const claimed = db.execute("sam", claim, { kind: "refill" });
  check(10500, 14500, 0, 25000);
  db.close();
  const restored = new Store(path);
  assert.deepEqual(restored.execute("sam", claim, { kind: "refill" }), claimed);
  assert.throws(
    () => restored.execute("sam", randomUUID(), { kind: "refill" }),
    /daily/,
  );
  assert.equal(restored.read("sam").available, 14500);
  assert.equal(restored.read("alex").id, a.id);
  assert.deepEqual(
    restored.read("sam").lastReceipt!.ledger.people.map(net),
    [2500, -2500],
  );
  restored.close();
});

test("one gift notice across devices, persistent history and restored SQLite backup", async () => {
  const { backup } = await import("node:sqlite");
  const path = file(),
    copy = file();
  const { a, b, db, run, read } = fixture(path);
  run("a", {
    kind: "send",
    recipient: b.id,
    amount: 100,
    revision: a.revision,
  });
  const seq = read("b").unreadGift!;
  assert.ok(seq);
  const second = new Store(path);
  assert.equal(second.notice("a", seq), null);
  assert.equal(second.notice("b", seq)?.amount, 100);
  assert.equal(db.notice("b", seq), null);
  assert.equal(read("b").unreadGift, undefined);
  assert.equal(read("b").recent[0].seq, seq);
  const source = new DatabaseSync(path, { readOnly: true });
  await backup(source, copy);
  source.close();
  second.close();
  db.close();
  const restored = new Store(copy);
  assert.deepEqual(restored.audit(), {
    issued: 20000,
    available: 20000,
    locked: 0,
  });
  assert.equal(restored.read("b").available, 10100);
  assert.equal(restored.read("a").recipients[0].id, b.id);
  assert.equal(restored.read("b").unreadGift, undefined);
  assert.equal(restored.history("b")[0].ref, restored.history("a")[0].ref);
  restored.close();
});
