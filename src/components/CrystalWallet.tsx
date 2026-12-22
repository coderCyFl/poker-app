import { useState, useEffect, useRef } from "react";
import type { Words } from "@/lib/i18n";
import { gameName } from "@/lib/i18n";
import {
  type Activity,
  type Account,
  type CrystalLink,
  crystalCode,
  playerInput,
  type Identity,
  type Command,
  type Confirmation,
} from "@/lib/crystal";
import { formatChips as chips, STARTING_STACK } from "@/lib/game";
import { variants, type Variant } from "@/lib/variants";
import { defaultMix } from "@/lib/mixed";
import { base, Portrait } from "./Artwork";
import {
  CrystalActions,
  CrystalFace,
  PlayOnly,
  WalletUnavailable,
} from "./Crystal";
import { crystalConfigured, type WalletClient } from "./useCrystal";
import { t } from "./ThemeProvider";
import { MixEditor } from "./Settings";
import { CopyID, ShareCrystal, CrystalScanner } from "./CrystalLinks";
import { net, started } from "@/lib/ledger";

const errors: Record<string, [string, string]> = {
  verify: [
    "Still waiting for email verification. Open the latest email link, then refresh.",
    "電郵尚未驗證。請開啟最新的電郵連結，再重新整理。",
  ],
  exists: [
    "Account already exists. Sign in or reset your password.",
    "帳戶已存在，請登入或重設密碼。",
  ],
  weak: ["Choose a stronger password.", "請使用更安全的密碼。"],
  origin: [
    "This site is not allowed by the wallet service. Open the official P.K site.",
    "此網站未獲錢包服務授權。請開啟 P.K 官方網站。",
  ],
  auth: [
    "Sign in again with a verified account.",
    "請使用已驗證的帳戶重新登入。",
  ],
  signin: [
    "Check your email and password or reset your password.",
    "請檢查電郵地址及密碼，或重設密碼。",
  ],
  offline: [
    "Can’t reach the wallet. Check your connection or site address and retry. Practice is available.",
    "無法連接錢包，請檢查網絡或網址後再試。仍可進行練習遊戲。",
  ],
  insufficient: ["Not enough available Crystals.", "可用水晶不足。"],
  self: ["You can’t send Crystals to yourself.", "不能轉送水晶給自己。"],
  unknown: ["No verified player with that ID.", "找不到此編號的已驗證玩家。"],
  stale: [
    "Balance or table changed. Review the updated details.",
    "餘額或牌局已更新，請重新核對。",
  ],
  invalid: [
    "Check the amount or action and try again.",
    "請檢查數量或操作後再試。",
  ],
  full: ["This table is full.", "此桌已滿。"],
  room: [
    "Room unavailable. Check the Crystal code.",
    "找不到房間，請檢查水晶房間編號。",
  ],
  seated: [
    "Return your current stack before joining another table.",
    "請先將現有籌碼退回錢包。",
  ],
  boundary: ["Please wait for this hand to finish.", "請等待本局完結。"],
  daily: [
    "Today’s free coins have already been claimed.",
    "今天已領取免費遊戲幣。",
  ],
  rate: ["Please wait a minute and try again.", "請稍候一分鐘再試。"],
  pending: [
    "Confirmation pending. Check the original request.",
    "正在等待確認，請查詢原有交易。",
  ],
  limit: ["That amount exceeds the wallet limit.", "數量超出錢包上限。"],
};
export function walletError(w: Words, key: string) {
  return t(
    w,
    ...(errors[key] ??
      (["Request failed. Please try again.", "操作失敗，請再試。"] as [
        string,
        string,
      ])),
  );
}
const stamp = (w: Words, n: number) =>
  new Date(n).toLocaleString(t(w, "en-GB", "zh-HK"));
const types: Record<Activity["kind"], [string, string]> = {
  welcome: ["Welcome grant", "迎新獎賞"],
  refill: ["Daily claim", "每日領取"],
  sent: ["Sent", "轉出"],
  received: ["Received", "收到"],
  reserve: ["Table reservation", "預留入桌籌碼"],
  buy: ["Buy-in · reservation used", "買入 · 已使用預留籌碼"],
  rebuy: ["Rebuy", "重新買入"],
  return: ["Returned to wallet", "已退回錢包"],
};

function ActivityList({ rows, w }: { rows: Activity[]; w: Words }) {
  return (
    <div className="cr-activity">
      {rows.map((row) => (
        <details key={row.seq}>
          <summary>
            <span>
              {t(w, ...types[row.kind])}
              {row.peer && " · " + row.peer.name}
              <small>{stamp(w, row.at)}</small>
            </span>
            <b className={row.amount > 0 ? "positive" : ""}>
              {row.amount > 0 ? "+" : ""}
              {chips(row.amount)}
            </b>
          </summary>
          <small>
            {t(w, "Completed", "已完成")} · {w.balance} {chips(row.balance)}
          </small>
          {row.pokerNet !== undefined && (
            <small>
              {t(
                w,
                "Poker result included in return",
                "退回金額已包括牌局淨額",
              )}{" "}
              · {row.pokerNet > 0 ? "+" : ""}
              {chips(row.pokerNet)}
            </small>
          )}
          {row.peer && (
            <small>
              {row.peer.name} · #{row.peer.id}
            </small>
          )}
          <small>
            {t(w, "Reference", "交易編號")} · {row.ref}
          </small>
          {row.session && (
            <small>
              {t(w, "Session", "牌局")} · {row.session}
            </small>
          )}
        </details>
      ))}
    </div>
  );
}
function Person({ who }: { who: Identity }) {
  return (
    <span className="cr-person">
      <Portrait seat={who.avatar} />
      <b>{who.name}</b> #{who.id}
    </span>
  );
}

export function giftText(w: Words, row: Activity) {
  return t(
    w,
    `${row.peer?.name} sent you ${chips(row.amount)} Crystals`,
    `${row.peer?.name} 送了 ${chips(row.amount)} 水晶給你`,
  );
}

function Countdown({ a, w }: { a: Account; w: Words }) {
  const [elapsed, tick] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => tick(performance.now() - start), 500);
    return () => clearInterval(timer);
  }, []);
  const secs = Math.max(
    0,
    Math.ceil((a.nextRefill - a.serverNow - elapsed) / 1000),
  );
  return (
    <p>
      {t(w, "Claimed today", "今天已領取")} ·{" "}
      {[Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":")}
      <br />
      {t(w, "Next reset (local time)", "下次重設（本地時間）")} ·{" "}
      {stamp(w, a.nextRefill)}
    </p>
  );
}
type Props = {
  client: WalletClient;
  w: Words;
  close: () => void;
  canEnter: boolean;
  initial?: "main" | "rebuy";
  target?: CrystalLink;
};
function SignIn({ client: c, w, close, target }: Props) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const [sent, setSent] = useState(""),
    [attempt, setAttempt] = useState<"login" | "register" | "reset">("login");
  async function sign(type: typeof attempt) {
    setAttempt(type);
    setSent("");
    const result = await c.sign(type, email.trim(), password);
    if (result) {
      setPassword("");
      setSent(result);
    }
  }
  const retry = t(w, "Retry", "重試");
  return (
    <>
      <CrystalFace w={w} />
      <p>
        {t(
          w,
          "Free Crystals let friends join poker tables and send each other chips.",
          "免費水晶讓朋友一起加入撲克牌桌，互相轉送籌碼。",
        )}
      </p>
      {target && (
        <small>
          {target.kind === "player"
            ? t(w, "Sign in to review player", "登入後核對玩家") +
              " #" +
              target.id
            : t(w, "Crystal table · 5,000 buy-in", "水晶牌桌 · 買入 5,000") +
              " · " +
              target.id}
        </small>
      )}
      {c.opening ? (
        <>
          <p role="status">{t(w, "Connecting to wallet…", "正在連接錢包…")}</p>
          {c.error && (
            <button onClick={() => void c.retry()} disabled={c.busy}>
              {retry}
            </button>
          )}
          <button onClick={c.clear} disabled={c.busy}>
            {t(w, "Sign out", "登出")}
          </button>
        </>
      ) : c.verifying ? (
        <>
          <p role="status">
            {sent === "resent" && t(w, "Email resent. ", "已重新寄出。")}
            {t(
              w,
              "Open the verification link in your email, then refresh here.",
              "請開啟電郵內的驗證連結，再回來重新整理。",
            )}
          </p>
          <button
            className="primary"
            disabled={c.busy}
            onClick={() => void c.verify(false)}
          >
            {t(w, "Refresh verification", "重新檢查驗證狀態")}
          </button>
          <button
            disabled={c.busy}
            onClick={async () => {
              if (await c.verify(true)) setSent("resent");
            }}
          >
            {t(w, "Resend verification", "重寄驗證電郵")}
          </button>
          <button disabled={c.busy} onClick={c.clear}>
            {w.back}
          </button>
        </>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sign("login");
            }}
          >
            <label>
              {t(w, "Email", "電郵")}
              <input
                autoComplete="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              {t(w, "Password", "密碼")}
              <input
                required
                autoComplete="current-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <small>
              {t(
                w,
                "Enter your email to reset a password. New accounts need at least 8 characters.",
                "輸入電郵以重設密碼。新帳戶的密碼須至少有 8 個字元。",
              )}
            </small>
            <div className="presets">
              <button
                type="button"
                className="primary"
                disabled={c.busy || !email.trim() || password.length < 8}
                onClick={() => void sign("register")}
              >
                {t(w, "Create account", "建立帳戶")}
              </button>
              <button disabled={c.busy}>{t(w, "Sign in", "登入")}</button>
            </div>
            <button
              type="button"
              disabled={!email.trim() || c.busy}
              onClick={() => void sign("reset")}
            >
              {t(w, "Reset password", "重設密碼")}
            </button>
          </form>
          {sent === "reset" && (
            <p role="status">
              {t(
                w,
                "Check your email to reset your password.",
                "請查閱電郵以重設密碼。",
              )}
            </p>
          )}
          {c.error === "offline" && (
            <button disabled={c.busy} onClick={() => void sign(attempt)}>
              {retry}
            </button>
          )}
        </>
      )}
      {c.busy && <small role="status">{w.sending}</small>}
      {c.error && (
        <p role="alert" className="error">
          {walletError(w, c.error)}
        </p>
      )}
      <button onClick={close}>{t(w, "Play practice", "練習遊戲")}</button>
      <PlayOnly w={w} />
    </>
  );
}
export function CrystalWallet(props: Props) {
  const { client: c, w } = props;
  if (!crystalConfigured) return <WalletUnavailable w={w} />;
  if (!c.account) return <SignIn {...props} />;
  return <Balance key={c.account.id} {...props} a={c.account} />;
}
type View =
  | "main"
  | "send"
  | "confirm"
  | "history"
  | "receipt"
  | "tables"
  | "fund"
  | "rebuy"
  | "grant"
  | "receive"
  | "help";
function Balance({
  client: c,
  w,
  close,
  canEnter,
  initial = "main",
  target,
  a,
}: Props & { a: Account }) {
  const [view, setView] = useState<View>(
    target?.kind === "player"
      ? "send"
      : target?.kind === "crystalRoom"
        ? "tables"
        : initial,
  );
  const [id, setId] = useState(target?.kind === "player" ? target.id : "");
  const [recipient, select] = useState<Identity>();
  const [scanning, scan] = useState(false);
  const [amount, setAmount] = useState("");
  const [receipt, setReceipt] = useState<Confirmation>();
  const [older, setOlder] = useState<Activity[]>([]);
  const [end, setEnd] = useState(false);
  const [code, setCode] = useState(
    target?.kind === "crystalRoom" ? target.id : "",
  );
  const [mode, setMode] = useState<Variant | "mixed">("holdem");
  const [mix, updateMix] = useState(defaultMix);
  const [command, prepare] = useState<Command>();
  const [revision, setRevision] = useState(a.revision);
  const linked = useRef(false);
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    marker.current?.closest("dialog")?.scrollTo(0, 0);
  }, [view, c.welcome, c.error, c.pending]);
  useEffect(() => {
    if (
      target?.kind === "player" &&
      !linked.current &&
      !c.busy &&
      !c.welcome &&
      !c.pending &&
      view === "send"
    ) {
      linked.current = true;
      void c.lookup(target.id).then((found) => {
        if (found) select(found);
      });
    }
  }, [target, c, view]);
  const show = (v: View) => {
    if (c.error !== "offline") c.clearError();
    scan(false);
    setView(v);
  };
  const back = (
    <button onClick={() => show("main")}>
      {t(w, "Back to Wallet", "返回錢包")}
    </button>
  );
  const disabled = c.busy || !!c.pending || c.error === "offline";
  const choose = async (input: string) => {
    scan(false);
    setAmount("");
    select(undefined);
    setId(input);
    const found = await c.lookup(input);
    if (found) select(found);
  };
  const typed = playerInput(id, location.origin, base);
  const value = Number(amount);
  const valid =
    /^[1-9]\d*$/.test(amount) &&
    Number.isSafeInteger(value) &&
    value <= a.available &&
    recipient &&
    recipient.id !== a.id;
  const table = a.table,
    session = table?.game.ledger?.id;
  const rows = [
    ...a.recent,
    ...older.filter((row) => row.seq < (a.recent.at(-1)?.seq ?? 0)),
  ];
  const peers = new Map<string, Identity>();
  for (const p of table?.peers ?? []) peers.set(p.id, p);
  for (const peer of a.recipients ?? []) peers.set(peer.id, peer);
  const confirm = async (cmd: Command, retry = false) => {
    const result = await c.execute(cmd, retry, recipient);
    if (!result) return;
    if (["create", "join", "rebuy"].includes(result.kind)) {
      c.openTable();
      close();
      return;
    }
    if (result.kind === "send" || result.kind === "refill") {
      setReceipt(result);
      show("receipt");
    } else show("main");
  };
  const funding = async (join: boolean) => {
    if (join) {
      const preview = await c.preview(code);
      if (!preview) return;
      setMode(preview.mode);
      prepare({
        kind: "join",
        code,
        revision: a.revision,
        session: preview.session,
      });
    } else prepare({ kind: "create", mode, mix, revision: a.revision });
    setRevision(a.revision);
    show("fund");
  };
  const waiting = a.nextRefill > a.serverNow;
  const last = a.lastReceipt?.ledger.people.find(
    (p) => p.id === a.lastReceipt?.me,
  );
  const available = t(w, "Available", "可用") + " · " + chips(a.available);
  const resume = () => {
    c.openTable();
    close();
  };
  const rewards = t(w, "Get free coins", "領取遊戲幣");
  const receive = t(w, "Receive", "接收");
  const help = t(w, "How Crystals work", "水晶使用說明");
  const shortcuts = (
    <div className="presets">
      <button onClick={() => show("grant")}>{rewards}</button>
      <button onClick={() => show("receive")}>{receive}</button>
    </div>
  );
  if (c.welcome)
    return (
      <>
        <CrystalFace w={w} balance={a.available} />
        <h3>
          {t(w, "Welcome! 10,000 Crystals added", "歡迎！已加入 10,000 水晶")}
        </h3>
        <ActivityList rows={[c.welcome]} w={w} />
        <button className="primary" onClick={c.collect}>
          {t(w, "Collect welcome coins", "領取迎新水晶")}
        </button>
        <small>
          {t(
            w,
            "Already credited once. Your first daily claim is also ready.",
            "迎新水晶已入帳一次，今天還可領取每日獎賞。",
          )}
        </small>
        <PlayOnly w={w} />
      </>
    );
  return (
    <>
      <span hidden ref={marker} />
      {c.pending ? (
        <div className="cr-alert" role="alert">
          <p>{walletError(w, "pending")}</p>
          {c.pending.command.kind === "send" && (
            <small>
              {chips(c.pending.command.amount)} → #{c.pending.command.recipient}
            </small>
          )}
          <button
            disabled={c.busy}
            onClick={() => void confirm(c.pending!.command, true)}
          >
            {t(w, "Check and retry original request", "查詢並重試原有交易")}
          </button>
        </div>
      ) : c.error ? (
        <div className="cr-alert" role="alert">
          <p>{walletError(w, c.error)}</p>
          {c.error === "offline" && (
            <button disabled={c.busy} onClick={() => void c.retry()}>
              {t(w, "Retry", "重試")}
            </button>
          )}
        </div>
      ) : null}
      {c.busy && <small role="status">{w.sending}</small>}
      {view === "main" && (
        <>
          <CrystalFace w={w} balance={a.available} />
          <dl className="wallet-totals">
            <dt>{t(w, "At tables", "牌桌上")}</dt>
            <dd>{chips(a.atTable)}</dd>
            <dt>{t(w, "Pending return", "待退回")}</dt>
            <dd>{chips(a.pending)}</dd>
          </dl>
          {table && (
            <small>
              {t(
                w,
                "Table and pending chips are separate from available funds. Returns update after settlement.",
                "牌桌及待退回籌碼不計入可用餘額。結算後會更新退回金額。",
              )}
            </small>
          )}
          <div className="cr-links">
            <CopyID id={a.id} w={w} />
            <button className="cr-copy" onClick={() => show("help")}>
              {help}
            </button>
          </div>
          <CrystalActions
            w={w}
            refill={() => show("grant")}
            send={() => {
              select(undefined);
              setId("");
              setAmount("");
              show("send");
            }}
            receive={() => show("receive")}
          />
          {canEnter && (
            <button
              className="primary"
              disabled={!!table && disabled}
              onClick={() => (table ? resume() : show("tables"))}
            >
              {table
                ? t(w, "Resume table", "返回牌桌") + " · " + table.code
                : t(w, "Play with friends", "與朋友同玩")}
            </button>
          )}
          {last && (
            <small>
              {t(w, "Last poker result", "上次牌局淨額")} ·{" "}
              {net(last) > 0 ? "+" : ""}
              {chips(net(last))} · {t(w, "Returned", "已退回")}{" "}
              {chips(last.out)}
            </small>
          )}
          {c.notice && (!c.playing || table?.game.toAct !== table?.seat) && (
            <button onClick={c.dismiss}>{giftText(w, c.notice)} ×</button>
          )}
          <div className="cr-links">
            <h3>{t(w, "Recent activity", "最近紀錄")}</h3>
            <button className="cr-copy" onClick={() => show("history")}>
              {t(w, "View all", "查看全部")}
            </button>
          </div>
          <ActivityList w={w} rows={a.recent.slice(0, 3)} />
          {canEnter && (
            <button disabled={c.busy} onClick={c.clear}>
              {t(w, "Sign out", "登出")}
            </button>
          )}
        </>
      )}
      {view === "help" && (
        <>
          <h3>{help}</h3>
          <p>
            {t(
              w,
              "1 Crystal = 1 play chip. Verified players get 10,000 once. Claim 5,000 daily from 00:00 UTC, starting today.",
              "1 水晶 = 1 遊戲籌碼。驗證後獲 10,000 水晶一次。由今天起，每日 UTC 00:00 可領 5,000。",
            )}
          </p>
          <p>
            {t(
              w,
              "Ask a friend to open Receive and share their player ID or QR. Send whole Crystals from your available balance only. Check the ID before confirming.",
              "請朋友開啟「接收」分享玩家編號或二維碼。只可轉送可用餘額中的整數水晶。確認前請核對編號。",
            )}
          </p>
          <p>
            {t(
              w,
              "Play with friends uses a separate eight-character room code and 5,000 per seat or rebuy. Resume for free. Your final stack returns after the hand settles. Pending returns can still change.",
              "與朋友同玩使用獨立八位房間編號，每次入座或重新買入需 5,000 水晶。返回牌桌免費。待退回金額或有變動，結算後退回最終籌碼。",
            )}
          </p>
          <p>
            {t(
              w,
              "Six-character practice rooms, solo games and bots never use or earn Crystals.",
              "六位編號的練習房間、單人遊戲及電腦玩家不會使用或賺取水晶。",
            )}
          </p>
          {back}
        </>
      )}
      {view === "receive" && (
        <>
          <h3>{t(w, "Receive Crystals", "接收水晶")}</h3>
          <Person who={a} />
          <CopyID w={w} id={a.id} />
          <ShareCrystal w={w} target={{ kind: "player", id: a.id }} />
          <small>
            {t(
              w,
              "Share this player link with friends. It opens a review and never sends automatically.",
              "與朋友分享此玩家連結。只會開啟核對畫面，不會自動轉送。",
            )}
          </small>
          {back}
        </>
      )}
      {view === "grant" && (
        <>
          <CrystalFace w={w} balance={a.available} />
          <section className="cr-reward">
            <h3>{t(w, "Welcome · 10,000", "迎新 · 10,000")}</h3>
            <p>
              {t(
                w,
                "Added once per verified account",
                "每個已驗證帳戶獲發一次，已入帳",
              )}
            </p>
          </section>
          <section className="cr-reward">
            <h3>{t(w, "Daily claim · 5,000", "每日領取 · 5,000")}</h3>
            {waiting ? (
              <Countdown w={w} a={a} key={a.serverNow} />
            ) : (
              <p>
                {t(
                  w,
                  "Available now · Once per day at 00:00 UTC",
                  "現在可領取 · 每日 UTC 00:00 重設",
                )}
              </p>
            )}
          </section>
          {!waiting && (
            <button
              className="primary"
              disabled={disabled}
              onClick={() => void confirm({ kind: "refill" })}
            >
              {t(w, "Claim 5,000", "領取 5,000")}
            </button>
          )}
          {back}
        </>
      )}
      {view === "send" && (
        <>
          <h3>
            {t(w, "Send Crystals", "轉送水晶")} · {available}
          </h3>
          {!recipient && (
            <>
              {peers.size > 0 && (
                <small>
                  {t(
                    w,
                    "At your table and recently sent",
                    "同桌及最近轉送的玩家",
                  )}
                </small>
              )}
              {[...peers.values()].slice(0, 9).map((peer) => (
                <button
                  key={peer.id}
                  disabled={disabled}
                  onClick={() => void choose(peer.id)}
                >
                  <Person who={peer} />
                </button>
              ))}
              {scanning ? (
                <CrystalScanner
                  w={w}
                  done={(input) => {
                    scan(false);
                    if (input) void choose(input);
                  }}
                />
              ) : (
                <button disabled={disabled} onClick={() => scan(true)}>
                  {t(w, "Scan Receive QR", "掃描接收二維碼")}
                </button>
              )}
            </>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (typed && !disabled) void choose(typed);
            }}
          >
            <label>
              {t(
                w,
                "Exact player ID or Receive link",
                "完整玩家編號或接收連結",
              )}
              <input
                disabled={c.busy}
                autoComplete="off"
                placeholder={t(
                  w,
                  "8 characters or paste link",
                  "8 位編號或貼上連結",
                )}
                value={id}
                onChange={(e) => {
                  select(undefined);
                  setId(e.target.value);
                  setAmount("");
                }}
              />
            </label>
            {!typed && id && (
              <small role="alert">
                {t(
                  w,
                  "Use an eight-character player ID or personal P.K link.",
                  "請輸入八位玩家編號或 P.K 個人連結。",
                )}
              </small>
            )}
            {!recipient && (
              <button disabled={disabled || !typed}>
                {t(w, "Find player", "核對玩家")}
              </button>
            )}
          </form>
          {recipient && (
            <>
              <Person who={recipient} />
              {recipient.id === a.id ? (
                <p className="error">{walletError(w, "self")}</p>
              ) : (
                <>
                  <label>
                    {t(w, "Amount", "數量")}
                    <input
                      inputMode="numeric"
                      placeholder={t(w, "Whole Crystals", "整數水晶")}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </label>
                  <div className="presets">
                    {[100, 500, 1000, "max"].map((n) => (
                      <button
                        key={n}
                        onClick={() =>
                          setAmount(
                            String(typeof n === "number" ? n : a.available),
                          )
                        }
                      >
                        {typeof n === "number" ? chips(n) : t(w, "Max", "全部")}
                      </button>
                    ))}
                  </div>
                  <p>
                    {valid
                      ? t(w, "Remaining", "餘額") +
                        " · " +
                        chips(a.available - value)
                      : amount
                        ? walletError(
                            w,
                            value > 1e9
                              ? "limit"
                              : value > a.available
                                ? "insufficient"
                                : "invalid",
                          )
                        : t(
                            w,
                            "Enter a positive whole amount.",
                            "請輸入正整數。",
                          )}
                  </p>
                  <button
                    className="primary"
                    disabled={!valid || disabled}
                    onClick={() => {
                      setRevision(a.revision);
                      show("confirm");
                    }}
                  >
                    {t(w, "Review transfer", "核對轉送")}
                  </button>
                </>
              )}
            </>
          )}
          {back}
        </>
      )}
      {view === "confirm" && recipient && (
        <>
          <Person who={recipient} />
          <h3>
            {t(
              w,
              `Send ${chips(value)} Crystals to ${recipient.name} · #${recipient.id}?`,
              `轉送 ${chips(value)} 水晶給 ${recipient.name} · #${recipient.id}？`,
            )}
          </h3>
          <p>{available}</p>
          <p>
            {revision !== a.revision
              ? walletError(w, "stale")
              : t(
                  w,
                  `You’ll have ${chips(a.available - value)} left.`,
                  `轉送後餘額為 ${chips(a.available - value)}。`,
                )}
          </p>
          <p>{t(w, "Confirmed gifts are final.", "確認後無法取消。")}</p>
          <button
            disabled={disabled || !valid || revision !== a.revision}
            className="primary"
            onClick={() =>
              void confirm({
                kind: "send",
                amount: value,
                recipient: recipient.id,
                revision,
              })
            }
          >
            {t(w, "Confirm send", "確認轉送")}
          </button>
          <button disabled={c.busy} onClick={() => show("send")}>
            {t(w, "Cancel", "取消")}
          </button>
        </>
      )}
      {view === "receipt" && receipt && (
        <>
          <h3>
            {receipt.kind === "send"
              ? t(w, "Transfer complete", "已完成轉送")
              : t(w, "Free coins received", "已領取遊戲幣")}
          </h3>
          {receipt.recipient && <Person who={receipt.recipient} />}
          <section className="cr-reward">
            <h3>
              {receipt.kind === "send" ? "−" : "+"}
              {chips(
                receipt.amount ?? (receipt.kind === "send" ? value : 5000),
              )}{" "}
              {t(w, "Crystals", "水晶")}
            </h3>
            <p>
              {t(w, "Available after transaction", "交易後可用餘額")} ·{" "}
              {chips(receipt.balance)}
            </p>
          </section>
          <small>{stamp(w, receipt.at)}</small>
          <small>
            {t(w, "Reference", "交易編號")} · {receipt.ref}
          </small>
          {receipt.kind === "refill" && waiting && (
            <Countdown a={a} w={w} key={a.serverNow} />
          )}
          {back}
        </>
      )}
      {view === "history" && (
        <>
          <h3>{t(w, "Wallet history", "錢包紀錄")}</h3>
          <ActivityList w={w} rows={rows} />
          {!end && rows.length >= 30 && (
            <button
              disabled={c.busy}
              onClick={async () => {
                const more = await c.more(rows.at(-1)!.seq);
                if (more) {
                  setOlder([...older, ...more]);
                  setEnd(more.length < 30);
                }
              }}
            >
              {t(w, "Older activity", "較早紀錄")}
            </button>
          )}
          {back}
        </>
      )}
      {view === "tables" && (
        <>
          <h3>
            {t(w, "Crystal tables · 5,000 buy-in", "水晶牌桌 · 買入 5,000")}
          </h3>
          <p>
            {available} ·{" "}
            {t(w, "Practice chips stay separate.", "練習籌碼獨立計算。")}
          </p>
          {table ? (
            <>
              <p>{walletError(w, "seated")}</p>
              <button onClick={resume}>
                {t(w, "Resume table", "返回牌桌")} · {table.code}
              </button>
            </>
          ) : (
            <>
              <label>
                {t(
                  w,
                  "Crystal room code · 8 characters",
                  "水晶房間編號 · 8 位",
                )}
                <input
                  value={code}
                  disabled={c.busy}
                  onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
                />
              </label>
              {code && !crystalCode.test(code) && (
                <small>{walletError(w, "room")}</small>
              )}
              <button
                disabled={disabled || !crystalCode.test(code)}
                onClick={() => void funding(true)}
              >
                {t(w, "Join Crystal table", "加入水晶牌桌")}
              </button>
              <label>
                {w.game}
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as typeof mode)}
                >
                  {[...variants, "mixed" as const].map((v) => (
                    <option key={v} value={v}>
                      {v === "mixed" ? w.mixed : gameName(w, v)}
                    </option>
                  ))}
                </select>
              </label>
              {mode === "mixed" && (
                <MixEditor w={w} mix={mix} update={updateMix} />
              )}
              <button
                className="primary"
                disabled={
                  disabled || (mode === "mixed" && mix.order.length < 2)
                }
                onClick={() => void funding(false)}
              >
                {t(w, "Create Crystal table", "建立水晶牌桌")}
              </button>
            </>
          )}
          {back}
        </>
      )}
      {(view === "fund" || view === "rebuy") && (
        <>
          <h3>
            {t(w, "Crystal table", "水晶牌桌")} ·{" "}
            {view === "rebuy" && table
              ? table.game.mix
                ? w.mixed
                : gameName(w, table.game.variant)
              : mode === "mixed"
                ? w.mixed
                : gameName(w, mode)}
          </h3>
          <p>
            {command?.kind === "join"
              ? command.code
              : command?.kind === "create"
                ? t(
                    w,
                    "New room · Code assigned on seating",
                    "新房間 · 入座後獲發編號",
                  )
                : table?.code}
          </p>
          <p>{available}</p>
          <h3>
            {view === "rebuy"
              ? t(w, "Rebuy", "重新買入")
              : t(w, "Buy-in", "買入")}{" "}
            · {chips(STARTING_STACK)} {t(w, "chips", "籌碼")}
          </h3>
          <p>
            {revision !== a.revision
              ? walletError(w, "stale")
              : a.available < STARTING_STACK
                ? t(w, "Short by ", "尚欠 ") +
                  chips(STARTING_STACK - a.available)
                : t(w, "Wallet after buy-in", "買入後錢包餘額") +
                  " · " +
                  chips(a.available - STARTING_STACK)}
          </p>
          {view === "rebuy" && table && started(table.game) && (
            <p>{walletError(w, "boundary")}</p>
          )}
          <button
            className="primary"
            disabled={
              disabled ||
              a.available < STARTING_STACK ||
              revision !== a.revision ||
              (!session && !command) ||
              (view === "rebuy" && !!table && started(table.game))
            }
            onClick={() =>
              void confirm(
                command ?? { kind: "rebuy", session: session!, revision },
              )
            }
          >
            {t(w, "Confirm buy-in", "確認買入")}
          </button>
          {(a.available < STARTING_STACK || view === "rebuy") && shortcuts}
          {a.available < STARTING_STACK && canEnter && (
            <button onClick={close}>{t(w, "Play practice", "練習遊戲")}</button>
          )}
          {view === "rebuy" &&
            table &&
            session &&
            !started(table.game) &&
            !table.game.away?.includes(table.seat) && (
              <button
                disabled={disabled}
                onClick={async () => {
                  if (
                    await c.execute({
                      kind: "away",
                      session,
                      version: table.version,
                    })
                  )
                    close();
                }}
              >
                {w.away}
              </button>
            )}
          <button onClick={view === "rebuy" ? close : () => show("tables")}>
            {w.back}
          </button>
        </>
      )}
      <PlayOnly w={w} />
    </>
  );
}
