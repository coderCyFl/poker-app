import { DownloadHands, Readout, SeatStats } from "./Insights";
import { useState } from "react";
import { gameName, type Words } from "@/lib/i18n";
import { formatChips as chips } from "@/lib/game";
import { standings, bought, net, type Entry } from "@/lib/ledger";
import {
  cacheRows,
  clearHistory,
  listHistory,
  pageOf,
  type Snapshot,
} from "@/lib/history";
import { older } from "@/lib/archive";
import type { Mode } from "@/lib/mixed";
import { variants } from "@/lib/variants";
import { HandDetails } from "./ActionLog";
import { Portrait } from "./Artwork";
import { t } from "./ThemeProvider";

export const signed = (w: Words, n: number) =>
  n ? (n > 0 ? "+" : "−") + chips(Math.abs(n)) : t(w, "Even", "持平");
function duration(ms: number) {
  const sec = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
const mine = (s: Snapshot) => s.ledger.people.find((r) => r.id === s.me)!;
function status(w: Words, s: Snapshot) {
  return s.ledger.ended
    ? t(w, "Finished", "已結束")
    : mine(s).left
      ? t(w, "Exit snapshot", "離桌快照")
      : s.paused
        ? t(w, "Paused", "已暫停")
        : t(w, "Active", "進行中");
}
function Delta({ w, n }: { w: Words; n: number }) {
  return (
    <strong className={n > 0 ? "positive" : n < 0 ? "negative" : ""}>
      {signed(w, n)}
    </strong>
  );
}
function totals(w: Words, r: Entry) {
  return (
    <dl>
      <dt>{t(w, "Total buy-ins", "總買入")}</dt>
      <dd>{chips(bought(r))}</dd>
      <dt>{t(w, "Chips taken out", "已取出籌碼")}</dt>
      <dd>{chips(r.out)}</dd>
      <dt>{t(w, "Completed hands / rounds", "已結算局數")}</dt>
      <dd>{r.played}</dd>
    </dl>
  );
}
export function Receipt({ w, s }: { w: Words; s: Snapshot }) {
  const r = mine(s);
  return (
    <div className="receipt">
      <p>
        {w.net} · {w.chips}
      </p>
      <Delta w={w} n={net(r)} />
      {totals(w, r)}
      <p>
        {gameName(w, s.ledger.mode)} · {duration((r.left ?? s.at) - r.joined)}
      </p>
    </div>
  );
}
export function Results({
  s,
  w,
  away = [],
  lost = [],
  live = false,
  game,
}: {
  s: Snapshot;
  w: Words;
  away?: number[];
  lost?: number[];
  live?: boolean;
  game?: import("@/lib/game").GameState;
}) {
  const l = s.ledger,
    me = mine(s);
  const people = standings(l.people);
  const samples = new Map(l.recent.map((h) => [h.hand, h]));
  for (let i = 1; i <= l.last; i += 20)
    for (const h of pageOf(s.me, i))
      if (!samples.has(h.hand)) samples.set(h.hand, h);
  const hands = [...samples.values()];
  function state(r: Entry) {
    if (r.left)
      return l.ended && r.left === l.ended
        ? t(w, "Finished", "已結束")
        : t(w, "Left", "已離桌");
    if (r.leaving) return t(w, "Leaving · Pending", "離桌中 · 待結算");
    if (!r.stack) return t(w, "Out", "出局");
    if (lost.includes(r.seat)) return w.lost;
    return away.includes(r.seat) ? w.sit : w.playing;
  }
  return (
    <>
      <p>
        {gameName(w, l.mode)} ·{" "}
        {duration((l.ended ?? me.left ?? s.at) - l.started)} · {status(w, s)}
        <br />
        {t(w, "Last settled hand", "最近結算局")} {l.last ? "#" + l.last : "—"}{" "}
        · {w.play}
      </p>
      {game && !game.casino && s.pending && (
        <Readout w={w} game={game} seat={me.seat} />
      )}
      {s.pending && (
        <p className="notice">
          {t(
            w,
            "Pending · Outstanding bets are excluded.",
            "待結算 · 未結算下注不計入盈虧。",
          )}
        </p>
      )}
      {l.partial && (
        <p>
          {t(
            w,
            "Incomplete history. Tracking begins at the first known balance.",
            "紀錄不完整，由首個已知餘額開始計算。",
          )}
        </p>
      )}
      {me.left && !l.ended && (
        <p>
          {t(
            w,
            "At your departure only. The table may still be playing.",
            "僅顯示離桌當刻的紀錄，牌局可能仍在進行。",
          )}
        </p>
      )}
      <div className="ranks">
        <div className="rankline">
          <span>{w.player}</span>
          <span>{t(w, "Bought in", "買入")}</span>
          <span>{t(w, "Settled / exit", "已結算或取出")}</span>
          <span>{w.net}</span>
        </div>
        {people.map(({ player: r, rank }) => (
          <details className={r.id === me.id ? "personal" : ""} key={r.id}>
            <summary className="rankline">
              <span>
                <b>{rank}</b>
                <Portrait seat={r.avatar} />
                <span>
                  {r.name} {r.id === me.id && "· " + w.you}
                  <small>
                    {r.bot ? w.bot + " · " : ""}
                    {state(r)}
                  </small>
                </span>
              </span>
              <span>{chips(bought(r))}</span>
              <span>{chips(r.left ? r.out : r.stack)}</span>
              <Delta w={w} n={net(r)} />
            </summary>
            {totals(w, r)}
            <dl>
              <dt>{t(w, "Starting buy-in", "起始買入")}</dt>
              <dd>{chips(r.start)}</dd>
              <dt>{t(w, "Rebuys", "再買入")}</dt>
              <dd>{chips(bought(r) - r.start)}</dd>
              {game && !r.left && s.pending && (
                <>
                  <dt>{t(w, "Chips behind", "手上籌碼")}</dt>
                  <dd>{chips(game.players[r.seat].stack)}</dd>
                  <dt>{t(w, "Committed this hand", "本局已投入")}</dt>
                  <dd>
                    {chips(
                      game.casino?.bets.find((b) => b.seat === r.seat)?.spent ??
                        game.players[r.seat].committed,
                    )}
                  </dd>
                </>
              )}
              {l.recent
                .at(-1)
                ?.rows.filter((x) => x.id === r.id)
                .map((x) => (
                  <span key={x.id} style={{ display: "contents" }}>
                    <dt>{t(w, "Last hand net", "上局淨額")}</dt>
                    <dd>{signed(w, x.delta)}</dd>
                    <dt>{t(w, "Gross award", "派彩總額")}</dt>
                    <dd>{chips(x.payout)}</dd>
                    <dt>{t(w, "Uncalled return", "未跟注退回")}</dt>
                    <dd>
                      {chips(
                        l.recent
                          .at(-1)
                          ?.events?.reduce(
                            (n, e) =>
                              e.type === "return" && e.participant === r.id
                                ? n - e.added
                                : n,
                            0,
                          ) ?? 0,
                      )}
                    </dd>
                  </span>
                ))}
              <dt>{t(w, "Settled balance", "已結算餘額")}</dt>
              <dd>{chips(r.stack)}</dd>
            </dl>
            <SeatStats w={w} rows={hands} player={r} me={s.me} />
            {r.rebuys.map((b, i) => (
              <p key={i}>
                #{b.hand} · {w.buy} +{chips(b.amount)}
              </p>
            ))}
            {Object.entries(r.games).map(([g, n]) => (
              <p key={g}>
                {gameName(w, g as Mode)} · <Delta n={n} w={w} />
              </p>
            ))}
          </details>
        ))}
      </div>
      {live ? null : <Breakdown key={s.me} s={s} w={w} />}
    </>
  );
}
function Breakdown({ s, w }: { s: Snapshot; w: Words }) {
  const l = s.ledger;
  const [rows, setRows] = useState(() =>
    [
      ...new Map(
        [...pageOf(s.me, l.last), ...l.recent].map((h) => [h.hand, h]),
      ).values(),
    ].sort((a, b) => a.hand - b.hand),
  );
  const [cursor, setCursor] = useState(l.page);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState("");
  const [date, setDate] = useState("");
  const bottom = rows[0]?.hand ?? l.last + 1;
  async function load() {
    setLoading(true);
    setError(false);
    try {
      let more = pageOf(s.me, bottom - 1).filter((h) => h.hand < bottom);
      let key = cursor;
      while (!more.length && key) {
        const page = await older(key, l.id, s.me);
        cacheRows(s.me, page.rows);
        more = page.rows.filter((h) => h.hand < bottom);
        key = page.previous;
        setCursor(key);
      }
      if (!more.length) throw Error();
      setRows([...more, ...rows]);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  const selected = rows.filter(
    (h) => (!filter || h.game === filter) && (!date || day(h.at) === date),
  );
  const points = [0];
  for (const h of selected)
    points.push(
      points.at(-1)! + (h.rows.find((r) => r.id === s.me)?.delta ?? 0),
    );
  const scale = Math.max(1, ...points.map(Math.abs));
  const name = (id: string) => l.people.find((r) => r.id === id)?.name;
  return (
    <>
      <h3>{t(w, "Hand history", "每局紀錄")}</h3>
      <Filters {...{ w, date, setDate, filter, setFilter }} />
      <DownloadHands rows={selected} me={s.me} w={w} />
      <p>
        {t(w, "Cumulative net · shown hands", "累計盈虧 · 已顯示局數")}{" "}
        {selected.length} · <Delta n={points.at(-1)!} w={w} />
      </p>
      <svg className="chart" viewBox="0 0 320 94" aria-hidden>
        <path
          d="M0 47H320"
          stroke="currentColor"
          strokeDasharray="4 5"
          opacity=".45"
        />
        <polyline
          fill="none"
          stroke="var(--active)"
          strokeWidth="3"
          points={points
            .map((n, i) =>
              [
                3 + (314 * i) / Math.max(1, selected.length),
                47 - (n / scale) * 40,
              ].join(","),
            )
            .join(" ")}
        />
      </svg>
      {selected
        .slice()
        .reverse()
        .map((h) => (
          <details key={h.hand}>
            <summary>
              #{h.hand} · {gameName(w, h.game)} ·{" "}
              <Delta w={w} n={h.rows.find((r) => r.id === s.me)?.delta ?? 0} />
            </summary>
            {h.house === undefined && <HandDetails row={h} me={s.me} w={w} />}
            {h.rows.map((r) => (
              <p key={r.id}>
                {name(r.id)} · {w.net} <Delta w={w} n={r.delta} />{" "}
                {r.payout > 0 &&
                  " · " +
                    (r.delta > 0 ? w.win + " · " : "") +
                    w.paid +
                    " " +
                    chips(r.payout)}
              </p>
            ))}
            {h.house !== undefined && (
              <p>
                {t(w, "House", "莊家盈虧")} <Delta w={w} n={h.house} />
              </p>
            )}
          </details>
        ))}
      {bottom > 1 && !l.partial && (
        <button disabled={loading} onClick={load}>
          {t(w, "Load earlier hands", "載入較早牌局")}
        </button>
      )}
      {error && (
        <p>
          {t(
            w,
            "Earlier records unavailable on this device.",
            "此裝置無法取得更早紀錄。",
          )}
        </p>
      )}
    </>
  );
}
const day = (ms: number) => {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
function Filters({
  w,
  filter,
  setFilter,
  date,
  setDate,
}: {
  w: Words;
  filter: string;
  setFilter: (v: string) => void;
  date: string;
  setDate: (v: string) => void;
}) {
  return (
    <div className="pickers">
      <label>
        {w.game}
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">{w.allGames}</option>
          {([...variants, "mixed", "blackjack", "baccarat"] as const).map(
            (v) => (
              <option key={v} value={v}>
                {gameName(w, v)}
              </option>
            ),
          )}
        </select>
      </label>
      <label>
        {t(w, "Date", "日期")}
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
    </div>
  );
}
export function History({ w }: { w: Words }) {
  const [list, setList] = useState(listHistory);
  const [selected, select] = useState<Snapshot>();
  const [date, setDate] = useState("");
  const [filter, setFilter] = useState("");
  const [confirm, ask] = useState(false);
  const shown = list.filter(
    (s) =>
      (!date || day(s.ledger.started) === date) &&
      (!filter || s.ledger.mode === filter || filter in mine(s).games),
  );
  if (selected)
    return (
      <>
        <button onClick={() => select(undefined)}>
          {t(w, "Back to history", "返回紀錄")}
        </button>
        <Results w={w} s={selected} />
      </>
    );
  return (
    <>
      <Filters {...{ w, filter, setFilter, date, setDate }} />
      {!shown.length && (
        <p>{t(w, "No sessions to show.", "沒有符合的紀錄。")}</p>
      )}
      {shown.map((s) => (
        <button className="session" key={s.me} onClick={() => select(s)}>
          <span>
            {gameName(w, s.ledger.mode)} · {status(w, s)}
            <small>
              {day(s.ledger.started)} · {duration(s.at - s.ledger.started)} ·{" "}
              {w.hand} × {mine(s).played}
            </small>
          </span>
          <Delta w={w} n={net(mine(s))} />
        </button>
      ))}
      <p>
        {t(
          w,
          "Last saved on this browser until cleared or storage fills. Room results stay in Firebase while retained. Leaving saves an exit snapshot. Clearing local history keeps shared records.",
          "瀏覽器保留上次儲存的資料，直至清除或空間用盡。房間紀錄由 Firebase 保留。離桌時儲存快照，清除本機紀錄不影響共享紀錄。",
        )}
      </p>
      {!!list.length && (
        <button
          className="fold"
          onClick={() => {
            if (!confirm) ask(true);
            else {
              clearHistory();
              setList([]);
            }
          }}
        >
          {confirm
            ? t(w, "Confirm deletion on this device", "確認清除此裝置紀錄")
            : t(w, "Clear local history", "清除本機紀錄")}
        </button>
      )}
      {confirm && !!list.length && (
        <button onClick={() => ask(false)}>{w.back}</button>
      )}
    </>
  );
}
