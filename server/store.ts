// All mutations, including dealing, billing a seat and settling a hand, share
// the same SQLite transaction. No browser supplies a stack, payout or deck.
import { DatabaseSync } from "node:sqlite";
import { randomInt, randomUUID } from "node:crypto";
import {
  applyAction,
  potTotal,
  STARTING_STACK,
  startHand,
  toCallAmount,
  type GameState,
  type HeroAction,
} from "../src/lib/game";
import { advancePoker, createTable } from "../src/lib/rounds";
import { packRoom, viewFromRoom } from "../src/lib/firebaseRoom";
import { variants } from "../src/lib/variants";
import { rotation } from "../src/lib/mixed";
import {
  current,
  enroll,
  rebuy,
  record,
  requestExit,
  started,
} from "../src/lib/ledger";
import type {
  Account,
  Activity,
  Command,
  Confirmation,
  Funded,
  Identity,
} from "../src/lib/crystal";

const DAY = 86400000,
  MAX = 1_000_000_000;
const rng = () => randomInt(2 ** 32) / 2 ** 32;
const code = () =>
  Array.from(
    { length: 8 },
    () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[randomInt(32)],
  ).join("");
export class Refused extends Error {}
function requireThat(test: unknown, message = "invalid"): asserts test {
  if (!test) throw new Refused(message);
}
type User = Identity & {
  available: number;
  revision: number;
  nextRefill: number;
  room: string | null;
  receipt: string | null;
};
type Member = { person: Identity; entry: string; seat: number; seen: number };
type Table = {
  code: string;
  host: string;
  version: number;
  game: GameState;
  members: Member[];
  turnSince: number;
  locked: number;
};
const identity = ({ id, name, avatar }: Identity): Identity => ({
  id,
  name,
  avatar,
});
import { automaticAction, leavingAction } from "../src/lib/turn";
function checkMove(
  s: GameState,
  seat: number,
  a: HeroAction,
  source: "player" | "disconnect" | "leave" = "player",
) {
  requireThat(s.toAct === seat && a && typeof a === "object", "stale");
  requireThat(
    ["fold", "call", "check", "raise", "bet", "draw"].includes(a.type),
  );
  if (a.type === "draw") {
    requireThat(
      s.street === "draw" &&
        Array.isArray(a.discard) &&
        a.discard.length <= 5 &&
        new Set(a.discard).size === a.discard.length &&
        a.discard.every((i) => Number.isInteger(i) && i >= 0 && i < 5),
    );
  } else {
    requireThat(s.street !== "draw");
    if (a.type === "call" || a.type === "check")
      requireThat((a.type === "call") === toCallAmount(s, seat) > 0);
    if (a.type === "bet" || a.type === "raise")
      requireThat(
        (a.type === "bet") === (s.currentBet === 0) &&
          Number.isSafeInteger(a.amount) &&
          a.amount > 0 &&
          a.amount <= MAX,
      );
  }
  const next = applyAction(s, seat, a, rng, source);
  requireThat(next !== s && JSON.stringify(next) !== JSON.stringify(s));
  return next;
}

export class Store {
  private db: DatabaseSync;
  constructor(
    file: string,
    private clock = Date.now,
    private dealRandom = rng,
  ) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
   PRAGMA busy_timeout=5000;
   PRAGMA journal_mode=WAL;
   PRAGMA synchronous=FULL;
   CREATE TABLE IF NOT EXISTS accounts(uid TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL,name TEXT NOT NULL,avatar INTEGER NOT NULL,available INTEGER NOT NULL DEFAULT 0 CHECK(available BETWEEN 0 AND 1000000000),revision INTEGER NOT NULL DEFAULT 0,nextRefill INTEGER NOT NULL DEFAULT 0,room TEXT,receipt TEXT) STRICT;
   CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY,owner TEXT NOT NULL,ref TEXT NOT NULL,at INTEGER NOT NULL,kind TEXT NOT NULL,amount INTEGER NOT NULL,balance INTEGER NOT NULL,peer TEXT,session TEXT, UNIQUE(owner,ref,kind)) STRICT;
   CREATE INDEX IF NOT EXISTS owner_seq ON journal(owner,seq);
   CREATE TRIGGER IF NOT EXISTS fixed BEFORE UPDATE ON journal BEGIN SELECT RAISE(ABORT,'immutable'); END;
   CREATE TRIGGER IF NOT EXISTS permanent BEFORE DELETE ON journal BEGIN SELECT RAISE(ABORT,'immutable'); END;
   CREATE TABLE IF NOT EXISTS requests(owner TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(owner,id)) STRICT;
   CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY,state TEXT NOT NULL) STRICT;
   CREATE TABLE IF NOT EXISTS gift_seen(owner TEXT PRIMARY KEY,seq INTEGER NOT NULL) STRICT;
   CREATE INDEX IF NOT EXISTS owner_kind_seq ON journal(owner,kind,seq);
   CREATE INDEX IF NOT EXISTS owner_session_seq ON journal(owner,session,seq);
   CREATE TABLE IF NOT EXISTS limits(owner TEXT,scope TEXT,minute INTEGER,n INTEGER,PRIMARY KEY(owner,scope)) STRICT;
  `);
    this.audit();
  }
  close() {
    this.db.close();
  }
  private atomic<T>(fn: () => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  private run(sql: string, ...args: (number | string | null)[]) {
    return this.db.prepare(sql).run(...args);
  }
  private user(uid: string) {
    const user = this.db
      .prepare("SELECT * FROM accounts WHERE uid=?")
      .get(uid) as User | undefined;
    requireThat(user, "auth");
    return user;
  }
  private byId(id: string) {
    const user = this.db
      .prepare("SELECT * FROM accounts WHERE id=?")
      .get(id) as User | undefined;
    requireThat(user, "unknown");
    return user;
  }
  private unique() {
    let id = code();
    while (
      this.db
        .prepare(
          "SELECT 1 FROM rooms WHERE code=? UNION ALL SELECT 1 FROM accounts WHERE id=?",
        )
        .get(id, id)
    )
      id = code();
    return id;
  }
  private post(
    owner: string,
    kind: Activity["kind"],
    amount: number,
    ref: string,
    at: number,
    session?: string,
    peer?: Identity,
  ) {
    const person = this.byId(owner);
    const balance = person.available + amount;
    requireThat(balance >= 0, "insufficient");
    requireThat(Number.isSafeInteger(balance) && balance <= MAX, "limit");
    this.run(
      "UPDATE accounts SET available=?,revision=revision+1 WHERE id=?",
      balance,
      owner,
    );
    this.run(
      "INSERT INTO journal(owner,ref,at,kind,amount,balance,peer,session) VALUES(?,?,?,?,?,?,?,?)",
      owner,
      ref,
      at,
      kind,
      amount,
      balance,
      peer ? JSON.stringify(identity(peer)) : null,
      session ?? null,
    );
  }
  // UID must come exclusively from a verified server-side Firebase token.
  open(uid: string, name: string, avatar: number) {
    return this.atomic(() => {
      const welcomed = !this.db
        .prepare("SELECT 1 FROM accounts WHERE uid=?")
        .get(uid);
      if (welcomed) {
        requireThat(
          typeof name === "string" &&
            name.trim().length > 0 &&
            name.trim().length <= 14 &&
            !/[\p{Cc}\p{Cf}]/u.test(name) &&
            Number.isInteger(avatar) &&
            avatar >= 0 &&
            avatar < 6,
        );
        const id = this.unique();
        this.run(
          "INSERT INTO accounts(uid,id,name,avatar) VALUES(?,?,?,?)",
          uid,
          id,
          name.trim(),
          avatar,
        );
        this.post(id, "welcome", 10000, randomUUID(), this.clock());
      }
      return { ...this.snapshot(uid), welcomed };
    });
  }
  limit(uid: string, scope: string, max: number) {
    const min = Math.floor(this.clock() / 60000);
    const v = this.db
      .prepare(
        "INSERT INTO limits VALUES(?,?,?,1) ON CONFLICT(owner,scope) DO UPDATE SET n=CASE WHEN minute=excluded.minute THEN n+1 ELSE 1 END,minute=excluded.minute RETURNING n",
      )
      .get(uid, scope, min);
    requireThat(v && Number(v.n) <= max, "rate");
  }
  lookup(uid: string, id: string) {
    this.user(uid);
    this.limit(uid, "lookup", 20);
    requireThat(typeof id === "string" && /^[A-Z2-9]{8}$/.test(id), "unknown");
    return identity(this.byId(id));
  }
  preview(uid: string, code: string) {
    this.user(uid);
    this.limit(uid, "lookup", 20);
    const t = this.load(code);
    requireThat(!t.game.ledger?.ending, "room");
    return {
      session: t.game.ledger!.id,
      mode: t.game.mix ? "mixed" : t.game.variant,
    };
  }
  private nextGift(owner: string) {
    return this.db
      .prepare(
        `
      SELECT seq,ref,kind,at,amount,balance,peer FROM journal
      WHERE owner=? AND kind='received' AND seq>COALESCE((SELECT seq FROM gift_seen WHERE owner=?),0)
      ORDER BY seq LIMIT 1`,
      )
      .get(owner, owner);
  }
  notice(uid: string, seq: number) {
    // Only one connected device can take a notification. History is immutable.
    return this.atomic(() => {
      const owner = this.user(uid).id;
      const gift = this.nextGift(owner);
      if (!gift || gift.seq !== seq) return null;
      this.run(
        "INSERT INTO gift_seen VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET seq=excluded.seq",
        owner,
        seq,
      );
      return { ...gift, peer: JSON.parse(String(gift.peer)) } as Activity;
    });
  }
  history(uid: string, before = Number.MAX_SAFE_INTEGER): Activity[] {
    requireThat(Number.isSafeInteger(before) && before > 0);
    // Bound each return by its own reservation, even when rejoining the same room.
    return this.db
      .prepare(
        `
      SELECT seq,ref,at,kind,amount,balance,peer,session,
        CASE WHEN kind='return' THEN (
          SELECT SUM(m.amount) FROM journal m WHERE m.owner=j.owner AND m.session=j.session
          AND m.seq BETWEEN (SELECT MAX(r.seq) FROM journal r WHERE r.owner=j.owner
            AND r.session=j.session AND r.kind='reserve' AND r.seq<j.seq) AND j.seq
        ) END AS pokerNet
      FROM journal j WHERE owner=? AND seq<? ORDER BY seq DESC LIMIT 30
    `,
      )
      .all(this.user(uid).id, before)
      .map(
        (row) =>
          ({
            ...row,
            pokerNet: row.pokerNet ?? undefined,
            peer: row.peer ? JSON.parse(String(row.peer)) : undefined,
          }) as Activity,
      );
  }
  private load(id: string) {
    requireThat(typeof id === "string" && /^[A-Z2-9]{8}$/.test(id), "room");
    const t = this.db.prepare("SELECT state FROM rooms WHERE code=?").get(id);
    requireThat(t, "room");
    return JSON.parse(String(t.state)) as Table;
  }
  private check(t: Table) {
    const s = t.game;
    const stacks = s.players.reduce((n, p) => n + p.stack, 0);
    const balances = t.members.reduce(
      (n, m) => n + current(s.ledger, m.seat)!.stack,
      0,
    );
    requireThat(
      stacks + potTotal(s) === t.locked &&
        balances === t.locked &&
        s.players.every(
          (p) => Number.isSafeInteger(p.stack) && p.stack >= 0 && p.bet >= 0,
        ),
      "inconsistent",
    );
  }
  private save(t: Table) {
    this.check(t);
    if (t.members.length === 0)
      this.run("DELETE FROM rooms WHERE code=?", t.code);
    else
      this.run(
        "INSERT INTO rooms VALUES(?,?) ON CONFLICT(code) DO UPDATE SET state=excluded.state",
        t.code,
        JSON.stringify(t),
      );
  }
  private member(t: Table, u: User) {
    const m = t.members.find((x) => x.person.id === u.id);
    requireThat(m, "room");
    return m;
  }
  private view(t: Table, m: Member, now: number): Funded {
    const s = t.game,
      playing = s.players.filter((p) => !p.folded && p.hole.length);
    const reveal =
      s.street === "showdown" &&
      playing.length > 1 &&
      s.players[m.seat].hole.length;
    const hands = reveal
      ? Object.fromEntries(playing.map((p) => [p.id, p.hole]))
      : {};
    const game = viewFromRoom(
      packRoom(s, {}, t.version),
      m.seat,
      s.players[m.seat].hole,
      hands,
    );
    game.ledger = structuredClone({
      ...s.ledger!,
      recent: s.ledger!.recent.slice(-24),
    });
    game.events = structuredClone(s.events);
    return {
      code: t.code,
      version: t.version,
      seat: m.seat,
      me: m.entry,
      host: t.host === m.person.id,
      peers: t.members.filter((x) => x !== m).map((x) => identity(x.person)),
      game,
      time: now,
    };
  }
  private snapshot(uid: string, present = false): Account {
    const u = this.user(uid),
      now = this.clock();
    let table: Funded | undefined,
      atTable = 0,
      pending = 0;
    if (u.room) {
      const t = this.load(u.room),
        m = this.member(t, u);
      const entry = current(t.game.ledger, m.seat)!;
      if (entry.leaving || t.game.ledger?.ending) pending = entry.stack;
      else atTable = entry.stack;
      if (present && now - m.seen > 8000) {
        m.seen = now;
        this.save(t);
      }
      table = this.view(t, m, now);
    }
    return {
      ...identity(u),
      available: u.available,
      serverNow: now,
      revision: u.revision,
      nextRefill: u.nextRefill,
      atTable,
      pending,
      table,
      recent: this.history(uid),
      unreadGift: this.nextGift(u.id)?.seq as number | undefined,
      recipients: this.db
        .prepare(
          "SELECT peer FROM journal WHERE owner=? AND kind='sent' GROUP BY peer ORDER BY MAX(seq) DESC LIMIT 5",
        )
        .all(u.id)
        .map((row) => JSON.parse(String(row.peer)) as Identity),
      lastReceipt: u.receipt ? JSON.parse(u.receipt) : undefined,
    };
  }
  read(uid: string, present = false) {
    return this.atomic(() => this.snapshot(uid, present));
  }
  private settle(t: Table, now: number) {
    const s = t.game,
      book = s.ledger!;
    record(s, now);
    book.recent = book.recent.slice(-24);
    for (const m of [...t.members]) {
      const r = book.people.find((p) => p.id === m.entry)!;
      if (!r.left) continue;
      this.post(m.person.id, "return", r.out, m.entry, now, book.id);
      t.locked -= r.out;
      this.run(
        "UPDATE accounts SET room=NULL,receipt=? WHERE id=?",
        JSON.stringify({ ledger: book, me: m.entry }),
        m.person.id,
      );
      t.members = t.members.filter((x) => x !== m);
    }
    if (t.members.length && !t.members.some((m) => m.person.id === t.host)) {
      t.host = t.members[0].person.id;
      s.paused = false;
    }
  }
  private progress(t: Table, now: number) {
    const s = t.game;
    if (started(s)) {
      const actor = s.toAct,
        m = t.members.find((x) => x.seat === actor);
      if (actor !== null && current(s.ledger, actor)?.autoLeave) {
        t.game = checkMove(s, actor, leavingAction(s), "leave");
        t.turnSince = now;
        t.version++;
      } else if (
        actor !== null &&
        m &&
        now - t.turnSince > 45000 &&
        now - m.seen > 45000
      ) {
        t.game = checkMove(s, actor, automaticAction(s), "disconnect");
        t.turnSince = now;
        t.version++;
      }
    }
    this.settle(t, now);
    if (!t.members.length || started(t.game)) return;
    const ready = t.game;
    if (
      ready.paused &&
      !t.members.some((m) => m.person.id === t.host && now - m.seen <= 45000)
    )
      ready.paused = false;
    for (const p of ready.players) {
      const member = t.members.find((x) => x.seat === p.id);
      p.sittingOut =
        !member || now - member.seen > 45000 || !!ready.away?.includes(p.id);
    }
    const count = ready.players.filter(
      (p) => !p.sittingOut && p.stack > 0,
    ).length;
    if (!ready.handNo && count >= 2 && !ready.paused) {
      if (ready.mix) ready.mix = rotation(ready.mix, ready.variant, count, rng);
      t.game = startHand(ready, this.dealRandom);
    } else t.game = advancePoker(ready, now, false, this.dealRandom);
    if (t.game.handNo !== ready.handNo) {
      t.turnSince = now;
      t.version++;
      this.settle(t, now);
    }
  }
  tick() {
    for (const { code } of this.db.prepare("SELECT code FROM rooms").all()) {
      this.atomic(() => {
        const t = this.load(String(code)),
          now = this.clock(),
          before = JSON.stringify(t);
        for (const m of t.members) {
          if (now - m.seen >= DAY)
            current(t.game.ledger, m.seat)!.leaving = true;
        }
        if (now - Math.max(...t.members.map((m) => m.seen)) >= DAY) {
          t.game.ledger!.ending = true;
          for (let n = 0; started(t.game) && n < 128; n++) {
            const g = t.game;
            t.game = checkMove(g, g.toAct!, automaticAction(g), "disconnect");
          }
        }
        this.progress(t, now);
        if (before !== JSON.stringify(t)) this.save(t);
      });
    }
  }
  private seat(
    u: User,
    cmd: Extract<Command, { kind: "join" | "create" }>,
    ref: string,
    now: number,
  ) {
    let t: Table;
    if (u.room) {
      requireThat(cmd.kind === "join" && cmd.code === u.room, "seated");
      return u.room;
    }
    requireThat(cmd.revision === u.revision, "stale");
    if (cmd.kind === "create") {
      const { mode, mix } = cmd;
      requireThat(mode === "mixed" || variants.includes(mode));
      if (mode === "mixed")
        requireThat(
          mix &&
            Array.isArray(mix.order) &&
            mix.order.length >= 2 &&
            mix.order.length <= 4 &&
            mix.order.every((v) => variants.includes(v)) &&
            new Set(mix.order).size === mix.order.length &&
            [1, 3, 6, "orbit"].includes(mix.length) &&
            typeof mix.random === "boolean",
        );
      const game = createTable(
        mode,
        true,
        mode === "mixed"
          ? { order: mix.order, length: mix.length, random: mix.random }
          : undefined,
        now,
        rng,
      );
      for (const p of game.players) {
        p.stack = 0;
        p.sittingOut = true;
      }
      t = {
        code: this.unique(),
        host: u.id,
        members: [],
        version: 0,
        turnSince: now,
        locked: 0,
        game,
      };
    } else {
      t = this.load(cmd.code);
      if (cmd.session !== undefined)
        requireThat(cmd.session === t.game.ledger?.id, "stale");
    }
    const g = t.game;
    requireThat(!g.ledger?.ending, "room");
    const seat = g.players.findIndex(
      (p) => !t.members.some((m) => m.seat === p.id),
    );
    requireThat(seat !== -1, "full");
    const player = g.players[seat];
    player.stack = STARTING_STACK;
    player.sittingOut = true;
    enroll(g, now, {
      [seat]: { nickname: u.name, avatar: u.avatar, clientId: u.id },
    });
    const entry = current(g.ledger, seat)!;
    this.post(u.id, "reserve", -STARTING_STACK, ref, now, g.ledger!.id);
    t.members.push({ person: identity(u), seat, entry: entry.id, seen: now });
    t.locked += STARTING_STACK;
    t.version++;
    this.run(
      "UPDATE accounts SET room=?,receipt=NULL WHERE id=?",
      t.code,
      u.id,
    );
    this.post(u.id, "buy", 0, ref, now, g.ledger!.id);
    this.progress(t, now);
    this.save(t);
    return t.code;
  }
  receipt(uid: string, id: string): Confirmation | null {
    requireThat(typeof id === "string" && /^[0-9a-f-]{36}$/.test(id));
    const row = this.db
      .prepare("SELECT result FROM requests WHERE owner=? AND id=?")
      .get(this.user(uid).id, id);
    return row ? JSON.parse(String(row.result)) : null;
  }
  execute(uid: string, id: string, cmd: Command): Confirmation {
    requireThat(
      typeof id === "string" &&
        /^[0-9a-f-]{36}$/.test(id) &&
        cmd &&
        typeof cmd === "object",
    );
    const payload = JSON.stringify(cmd);
    requireThat(payload.length <= 2048);
    this.limit(
      uid,
      cmd.kind === "send" ? "send" : "command",
      cmd.kind === "send" ? 12 : 90,
    );
    return this.atomic(() => {
      const u = this.user(uid),
        now = this.clock(),
        ref = randomUUID();
      const previous = this.db
        .prepare("SELECT payload,result FROM requests WHERE owner=? AND id=?")
        .get(u.id, id);
      if (previous) {
        requireThat(payload === previous.payload, "conflict");
        return JSON.parse(String(previous.result)) as Confirmation;
      }
      let room = u.room;
      if (cmd.kind === "refill") {
        requireThat(now >= u.nextRefill, "daily");
        this.post(u.id, "refill", 5000, ref, now);
        this.run(
          "UPDATE accounts SET nextRefill=? WHERE id=?",
          (Math.floor(now / DAY) + 1) * DAY,
          u.id,
        );
      } else if (cmd.kind === "send") {
        requireThat(cmd.revision === u.revision, "stale");
        requireThat(
          Number.isSafeInteger(cmd.amount) &&
            cmd.amount > 0 &&
            cmd.amount <= MAX &&
            typeof cmd.recipient === "string",
        );
        requireThat(cmd.recipient !== u.id, "self");
        const other = this.byId(cmd.recipient);
        this.post(u.id, "sent", -cmd.amount, ref, now, undefined, other);
        this.post(other.id, "received", cmd.amount, ref, now, undefined, u);
      } else if (cmd.kind === "join" || cmd.kind === "create") {
        room = this.seat(u, cmd, ref, now);
      } else {
        requireThat(room, "room");
        const t = this.load(room),
          m = this.member(t, u),
          s = t.game;
        requireThat(s.ledger!.id === cmd.session, "stale");
        if (cmd.kind === "rebuy") {
          requireThat(u.revision === cmd.revision, "stale");
          requireThat(
            !started(s) && !s.players[m.seat].stack && !s.ledger!.ending,
            "boundary",
          );
          this.post(u.id, "rebuy", -STARTING_STACK, ref, now, cmd.session);
          s.players[m.seat].stack = STARTING_STACK;
          s.players[m.seat].allIn = false;
          s.away = s.away?.filter((i) => i !== m.seat);
          rebuy(s, m.seat, 0, now);
          t.locked += STARTING_STACK;
        } else {
          requireThat(t.version === cmd.version, "stale");
          if (cmd.kind === "move") {
            t.game = checkMove(s, m.seat, cmd.action);
            t.turnSince = now;
          } else if (cmd.kind === "exit" || cmd.kind === "leaveNow") {
            if (cmd.kind === "leaveNow")
              current(s.ledger, m.seat)!.autoLeave = true;
            requestExit(s, m.seat, false, now);
          } else if (cmd.kind === "end") {
            requireThat(t.host === u.id, "forbidden");
            s.ledger!.ending = true;
          } else if (cmd.kind === "pause") {
            requireThat(t.host === u.id, "forbidden");
            s.paused = !s.paused;
            delete s.deadline;
          } else if (cmd.kind === "away") {
            requireThat(!started(s), "boundary");
            s.away = s.away?.includes(m.seat)
              ? s.away.filter((x) => x !== m.seat)
              : [...(s.away ?? []), m.seat];
          } else throw new Refused("invalid");
        }
        m.seen = now;
        t.version++;
        this.progress(t, now);
        this.save(t);
      }
      const result = {
        ref,
        at: now,
        kind: cmd.kind,
        balance: this.user(uid).available,
        ...(room ? { code: room } : {}),
        ...(cmd.kind === "send"
          ? {
              recipient: identity(this.byId(cmd.recipient)),
              amount: cmd.amount,
            }
          : {}),
      };
      this.run(
        "INSERT INTO requests VALUES(?,?,?,?)",
        u.id,
        id,
        payload,
        JSON.stringify(result),
      );
      return result;
    });
  }
  audit() {
    return this.atomic(() => {
      const mismatches = this.db
        .prepare(
          "SELECT id FROM accounts WHERE available != (SELECT COALESCE(SUM(amount),0) FROM journal WHERE owner=accounts.id)",
        )
        .all();
      requireThat(mismatches.length === 0, "inconsistent");
      let locked = 0;
      const seats = new Map<string, string>();
      for (const row of this.db.prepare("SELECT state FROM rooms").all()) {
        const table: Table = JSON.parse(String(row.state));
        this.check(table);
        locked += table.locked;
        for (const m of table.members) {
          requireThat(!seats.has(m.person.id), "inconsistent");
          seats.set(m.person.id, table.code);
        }
      }
      let available = 0;
      for (const u of this.db
        .prepare("SELECT id,room,available FROM accounts")
        .all()) {
        requireThat(
          (seats.get(String(u.id)) ?? null) === u.room,
          "inconsistent",
        );
        available += Number(u.available);
      }
      const issued = Number(
        this.db
          .prepare(
            "SELECT COALESCE(SUM(amount),0) AS total FROM journal WHERE kind IN ('welcome','refill')",
          )
          .get()!.total,
      );
      requireThat(issued === locked + available, "inconsistent");
      return { issued, locked, available };
    });
  }
}
