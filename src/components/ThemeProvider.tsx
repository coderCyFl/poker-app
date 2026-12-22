"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { defaultSolo, soloOptions } from "@/lib/game";
import { Brand, Portrait } from "./Artwork";
import { PlayingCard } from "./PlayingCard";
import type { Words } from "@/lib/i18n";
export const defaults = {
  theme: "midnight",
  table: "match",
  deck: "classic",
  back: "geo",
  size: "normal",
  motion: "normal",
  sound: false,
  music: false,
  haptic: false,
  reduce: false,
  ambient: true,
  confirm: true,
  nickname: "Nova",
  avatar: 0,
  delay: 5,
  speed: "normal",
  solo: defaultSolo,
  units: "chips",
};
type Prefs = typeof defaults;
const Context = createContext({
  p: defaults,
  update: (_patch: Partial<Prefs>) => {
    void _patch;
  },
});
export const usePrefs = () => useContext(Context);
const key = "pk.preferences";
let cache: Prefs | undefined;
const read = () => {
  if (!cache) {
    try {
      const data = JSON.parse(localStorage.getItem(key) || "{}");
      cache = { ...defaults, ...data, solo: soloOptions(data?.solo ?? {}) };
    } catch {
      cache = defaults;
    }
  }
  return cache!;
};
const subscribe = (f: () => void) => {
  window.addEventListener(key, f);
  return () => window.removeEventListener(key, f);
};
function update(patch: Partial<Prefs>) {
  cache = { ...read(), ...patch };
  try {
    localStorage.setItem(key, JSON.stringify(cache));
  } catch {}
  window.dispatchEvent(new Event(key));
}
export function ThemeProvider({ children }: { children: ReactNode }) {
  const p = useSyncExternalStore(subscribe, read, () => defaults);
  useEffect(() => {
    const system = matchMedia("(prefers-color-scheme:light)");
    const apply = () =>
      Object.assign(document.documentElement.dataset, {
        theme:
          p.theme === "system"
            ? system.matches
              ? "cloud"
              : "midnight"
            : p.theme,
        table: p.table,
        deck: p.deck,
        back: p.back,
        size: p.size,
        motion: p.reduce ? "instant" : p.motion,
        ambient: String(p.ambient),
      });
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [p]);
  useEffect(() => {
    let ctx: AudioContext | undefined,
      timer = 0,
      step = 0;
    const touch = () => {
      if (p.haptic) navigator.vibrate?.(10);
      if (!p.music || ctx || !window.AudioContext) return;
      ctx = new AudioContext();
      function play() {
        if (!ctx || document.hidden) return;
        const tone = ctx.createOscillator(),
          gain = ctx.createGain(),
          t = ctx.currentTime;
        tone.frequency.value = [
          146.83, 220, 277.18, 329.63, 246.94, 185, 220, 293.66,
        ][step++ % 8];
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.018, t + 0.3);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 3);
        tone.connect(gain).connect(ctx.destination);
        tone.start();
        tone.stop(t + 3);
      }
      play();
      timer = window.setInterval(play, 1050);
    };
    document.addEventListener("click", touch);
    return () => {
      document.removeEventListener("click", touch);
      clearInterval(timer);
      void ctx?.close();
    };
  }, [p.music, p.haptic]);
  return <Context.Provider value={{ p, update }}>{children}</Context.Provider>;
}
export const t = (w: Words, en: string, zh: string) =>
  w.you === "You" ? en : zh;
const themes = [
  "Midnight",
  "Cyber Violet",
  "Arctic Blue",
  "Emerald",
  "Crimson",
  "Sakura",
  "Obsidian",
  "Cloud",
];
const names = [
  "午夜",
  "賽博紫",
  "極地藍",
  "翡翠",
  "緋紅",
  "櫻花",
  "黑曜石",
  "雲白",
];
export function AppearanceSettings({ w }: { w: Words }) {
  const { p, update } = usePrefs();
  function select(
    k: "deck" | "back" | "size" | "table" | "motion",
    label: string,
    values: string[],
    en: string,
    zh: string,
  ) {
    return (
      <label>
        {label}
        <select value={p[k]} onChange={(e) => update({ [k]: e.target.value })}>
          {values.map((v, i) => (
            <option value={v} key={v}>
              {t(w, en, zh).split("|")[i]}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <>
      <div className="preview">
        <Brand />
        <i className="back" />
        <PlayingCard card={{ rank: 14, suit: "s" }} />
        <PlayingCard card={{ rank: 10, suit: "d" }} />
        <PlayingCard card={{ rank: 9, suit: "c" }} />
      </div>
      <div className="themes">
        {themes.map((name, i) => {
          const theme = name.toLowerCase().split(" ")[0];
          return (
            <button
              key={theme}
              aria-pressed={p.theme === theme}
              onClick={() => update({ theme })}
            >
              <span data-theme={theme}>
                <i />
              </span>
              {t(w, name, names[i])}
            </button>
          );
        })}
      </div>
      <button
        aria-pressed={p.theme === "system"}
        onClick={() =>
          update({ theme: p.theme === "system" ? "midnight" : "system" })
        }
      >
        {t(w, "Follow device appearance", "跟隨裝置外觀")}
      </button>
      <div className="pickers">
        {select(
          "table",
          t(w, "Table", "牌桌"),
          ["match", "green", "blue", "purple", "wine", "black"],
          "Match theme|Emerald green|Midnight blue|Royal purple|Burgundy|Charcoal",
          "配合主題|翡翠綠|午夜藍|皇家紫|酒紅|炭黑",
        )}
        {select(
          "deck",
          w.cards,
          ["classic", "minimal", "dark", "four", "large"],
          "Classic white|Minimal|Dark premium|Four colours|Large index",
          "經典白|簡約|深色|四色|大字",
        )}
        {select(
          "back",
          t(w, "Card backs", "牌背"),
          ["geo", "night", "violet", "carbon", "pk"],
          "Geometric|Midnight|Violet|Carbon|P.K",
          "幾何|午夜|紫羅蘭|碳纖維|P.K",
        )}
        {select(
          "size",
          t(w, "Card size", "牌面大小"),
          ["small", "normal", "large"],
          "Small|Standard|Large",
          "小|標準|大",
        )}
        {select(
          "motion",
          w.speed,
          ["slow", "normal", "fast", "instant"],
          "Slow|Normal|Fast|Instant",
          "慢|正常|快|即時",
        )}
      </div>
      {(
        ["reduce", "ambient", "sound", "music", "haptic", "confirm"] as const
      ).map((k, i) => (
        <label className="toggle" key={k}>
          {t(
            w,
            [
              "Reduce motion",
              "Ambient lighting",
              "Sound effects",
              "Background music",
              "Haptic feedback",
              "Confirm all-in bets",
            ][i],
            [
              "減少動態效果",
              "環境光",
              "音效",
              "背景音樂",
              "觸覺回饋",
              "全押前確認",
            ][i],
          )}
          <input
            type="checkbox"
            checked={p[k]}
            onChange={() => update({ [k]: !p[k] })}
          />
        </label>
      ))}
      <button
        onClick={() =>
          update({
            ...defaults,
            nickname: p.nickname,
            avatar: p.avatar,
            speed: p.speed,
            delay: p.delay,
            units: p.units,
            solo: p.solo,
          })
        }
      >
        {t(w, "Restore appearance defaults", "還原預設外觀")}
      </button>
    </>
  );
}
export function Profile({ w }: { w: Words }) {
  const { p, update } = usePrefs();
  const [nick, setNick] = useState(p.nickname);
  return (
    <>
      <label>
        {t(w, "Nickname for new games", "新遊戲暱稱")}
        <input
          maxLength={14}
          value={nick}
          onChange={(e) => {
            setNick(e.target.value);
            update({ nickname: e.target.value.trim() || "Nova" });
          }}
        />
      </label>
      <div className="avatars">
        {Array.from({ length: 6 }, (_, avatar) => (
          <button
            key={avatar}
            aria-label={t(w, "Avatar ", "頭像 ") + (avatar + 1)}
            aria-pressed={avatar === p.avatar}
            onClick={() => update({ avatar })}
          >
            <Portrait seat={avatar} />
          </button>
        ))}
      </div>
    </>
  );
}
