import { BB, formatChips, soloOptions, type Difficulty } from "@/lib/game";
import { studAnte, studBringIn } from "@/lib/variants";
import type { Words } from "@/lib/i18n";
import type { Mode } from "@/lib/mixed";
import { usePrefs, t } from "./ThemeProvider";

export function SoloSetup({ w, mode }: { w: Words; mode: Mode }) {
  const { p, update } = usePrefs();
  const options = soloOptions(p.solo);
  function change(patch: Partial<typeof options>) {
    update({ solo: { ...options, ...patch } });
  }
  return (
    <fieldset className="solo-options">
      <legend>{t(w, "Solo setup", "單人設定")}</legend>
      <label>
        {t(w, "Opponents", "對手人數")}
        <select
          value={options.opponents}
          onChange={(e) => change({ opponents: +e.target.value })}
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t(w, "Difficulty", "難度")}
        <select
          value={options.difficulty}
          onChange={(e) => change({ difficulty: e.target.value as Difficulty })}
        >
          {["easy", "normal", "hard"].map((k, i) => (
            <option key={k} value={k}>
              {t(w, ["Easy", "Normal", "Hard"][i], ["簡單", "普通", "困難"][i])}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t(w, "Each stack", "每人籌碼")}
        <select
          value={options.buyIn}
          onChange={(e) => change({ buyIn: +e.target.value })}
        >
          {[50, 100, 200].map((n) => (
            <option key={n} value={n}>
              {formatChips(n * BB)}{" "}
              {mode === "stud" ? w.chips : "· " + n + " BB"}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t(w, "Your turn", "思考時間")}
        <select
          value={options.turnSeconds}
          onChange={(e) => change({ turnSeconds: +e.target.value })}
        >
          <option value={0}>{t(w, "Unlimited", "不限時")}</option>
          <option value={30}>30 {w.seconds}</option>
        </select>
      </label>
      <small>
        {options.difficulty === "easy"
          ? t(
              w,
              "Easy calls more often and varies its decisions widely.",
              "簡單較常跟注，決定較多變。",
            )
          : options.difficulty === "hard"
            ? t(
                w,
                "Hard attacks late, adapts to observed steals and mixes raises.",
                "困難善用後位，根據偷盲紀錄調整及混合加注。",
              )
            : t(
                w,
                "Normal balances position, price and aggression.",
                "普通按位置及價格平衡攻守。",
              )}
      </small>
      <small>
        {t(
          w,
          "Busted bots sit out. Settings and manual pause stop solo time. Sizing and confirmation use your remaining time.",
          "電腦出局後停玩。設定和暫停會停止單人計時，調整注碼及確認時繼續計時。",
        )}
      </small>
      <small>
        {mode === "stud" &&
          w.ante + " " + studAnte + " · " + w.bring + " " + studBringIn + " · "}
        {t(
          w,
          "Saved for new games and Quick play. Practice chips only.",
          "適用於新遊戲及快速開始。只用練習籌碼。",
        )}
      </small>
    </fieldset>
  );
}
