import { type PracticeRules } from "@/lib/practiceRules";
import { t } from "./ThemeProvider";
import type { Words } from "@/lib/i18n";

export function RoomRules({
  w,
  value: r,
  change,
  stud = false,
}: {
  w: Words;
  value: PracticeRules;
  change?: (value: PracticeRules) => void;
  stud?: boolean;
}) {
  const menu = (
    field: Exclude<keyof PracticeRules, "rebuy">,
    title: string,
    values: number[],
    render = (n: number) => String(n),
  ) => (
    <label>
      {title}
      <select
        value={r[field]}
        onChange={(e) => change?.({ ...r, [field]: Number(e.target.value) })}
      >
        {values.map((n) => (
          <option key={n} value={n}>
            {render(n)}
          </option>
        ))}
      </select>
    </label>
  );
  const seconds = (n: number) => (n ? n + w.seconds : t(w, "Off", "關閉"));
  const blinds = (n: number) => n / 2 + " / " + n;
  return (
    <details className="practice-rules">
      <summary>
        {t(w, "Table rules", "牌桌規則")} · {r.seats} {t(w, "seats", "座位")} ·{" "}
        {stud ? "10 / 50" : blinds(r.blind)} · {r.stack}
      </summary>
      {change ? (
        <fieldset className="solo-options">
          {menu("seats", w.seats, [2, 3, 4, 5, 6])}
          {!stud &&
            menu("blind", t(w, "Blinds", "盲注"), [50, 100, 200], blinds)}
          {menu(
            "stack",
            t(w, "Starting stack", "起始籌碼"),
            [2500, 5000, 10000, 20000],
          )}
          {menu(
            "turn",
            t(w, "Turn clock", "行動時間"),
            [0, 15, 30, 60],
            seconds,
          )}
          {!!r.turn &&
            menu(
              "bank",
              t(w, "Reserve per hand", "每局額外時間"),
              [0, 10, 20],
              seconds,
            )}
          {menu(
            "disconnect",
            t(w, "Offline grace", "斷線寬限"),
            [25, 45, 60],
            seconds,
          )}
          <label>
            {w.buy}
            <input
              type="checkbox"
              checked={r.rebuy}
              onChange={(e) => change({ ...r, rebuy: e.target.checked })}
            />
          </label>
        </fieldset>
      ) : (
        <p>
          {t(w, "Clock + reserve per hand", "行動時間及每局額外時間")} ·{" "}
          {seconds(r.turn)} + {seconds(r.bank)} · {w.buy} {r.rebuy ? "✓" : "×"}
        </p>
      )}
      <small>
        {t(
          w,
          "Host pause and removal take effect between hands. Removed players keep their chips in an exit receipt. Seats only, no spectators. Unused reserve carries across this hand. After",
          "房主可在兩局之間暫停或移除玩家，離桌收據保留籌碼。不開放旁觀。額外時間只限本局。斷線後",
        )}{" "}
        {seconds(r.disconnect)}{" "}
        {t(
          w,
          "offline, auto-check, fold or stand pat.",
          "自動過牌、棄牌或不換牌。",
        )}
      </small>
    </details>
  );
}
