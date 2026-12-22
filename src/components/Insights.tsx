import { useState } from "react";
import type { Words } from "@/lib/i18n";
import { type Entry, type Settlement } from "@/lib/ledger";
import { stats, tableInfo, position, exportHands } from "@/lib/tableInfo";
import { type GameState, formatChips } from "@/lib/game";
import { t } from "./ThemeProvider";
export function SeatStats({
  w,
  rows,
  player,
  me,
}: {
  w: Words;
  rows: Settlement[];
  player: Entry;
  me: string;
}) {
  const s = stats(rows, player.id);
  const key = "pk.note." + me + "." + player.id;
  const [note, write] = useState(() => {
    try {
      return localStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  });
  return (
    <>
      {!!s.sample && (
        <p>
          {t(w, "Hold’em & Omaha", "德州及奧馬哈")} · n={s.sample}
          <br />
          VPIP {s.vpip} · PFR {s.pfr} · 3-bet {s.three} (n={s.opportunities})
          <br />
          AF {s.af} ({s.aggressive}/{s.calls}) · bb/100 {s.rate}
        </p>
      )}
      {player.id !== me && (
        <label>
          {t(w, "Private note on this device", "本機私人筆記")}
          <input
            value={note}
            maxLength={240}
            onChange={(e) => {
              write(e.target.value);
              try {
                localStorage.setItem(key, e.target.value);
              } catch {
                window.dispatchEvent(new Event("pk.storage-full"));
              }
            }}
          />
        </label>
      )}
    </>
  );
}
export function Readout({
  game: g,
  seat,
  w,
}: {
  game: GameState;
  seat: number;
  w: Words;
}) {
  const info = tableInfo(g, seat);
  return (
    <div className="readout">
      <b>
        {position(g, seat)} {t(w, "Effective", "有效籌碼")}{" "}
        {formatChips(info.effective)} · SPR {info.spr?.toFixed(1) ?? "—"}
      </b>
      <p>
        {t(w, "Pot odds", "底池賠率")}{" "}
        {info.price ? info.price.toFixed(1) + "%" : "—"} ·{" "}
        {t(w, "Last aggressor", "最後進攻者")} {info.aggressor ?? "—"}
      </p>
      {info.pots.map((pot, i) => (
        <p key={i}>
          {i ? t(w, "Side pot ", "邊池 ") + i : t(w, "Main pot", "主池")}{" "}
          {formatChips(pot.amount)} ·{" "}
          {pot.eligible
            .map((id) => g.ledger?.people.findLast((r) => r.seat === id)?.name)
            .join(", ")}
        </p>
      ))}
    </div>
  );
}
export function DownloadHands({
  rows,
  me,
  w,
}: {
  rows: Settlement[];
  me: string;
  w: Words;
}) {
  return (
    <button
      onClick={() => {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(exportHands(rows, me), null, 2)], {
            type: "application/json",
          }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = "pk-history.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }}
    >
      {t(w, "Export visible hands", "匯出已顯示牌局")} · JSON
    </button>
  );
}
