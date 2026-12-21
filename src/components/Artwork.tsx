const icons = {
  wallet:
    "M20 9V6H5a2 2 0 0 1 0-4h12v4M3 4v14a2 2 0 0 0 2 2h15v-5M21 10h-5a2.5 2.5 0 0 0 0 5h5z",
  lock: "M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  join: "M9 5H4v14h5M13 8l4 4-4 4M7 12h10M20 3v18",
  plus: "M5 12h14M12 5v14",
  group:
    "M12 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M10.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M15 4a3.5 3.5 0 0 1 0 7M16 14q6 0 6 6",
  back: "M20 12H4m7-7-7 7 7 7",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  next: "m9 6 6 6-6 6",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  theme:
    "M12 2a10 10 0 1 0 0 20c4 0 0-4 2-6 2-2 8 2 8-5q0-8-10-9ZM6 11h.3M10 6.7h.3M16 7.5h.3",
  settings:
    "M3 6h4m5 0h9M3 18h9m5 0h4M12 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M17 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
  chat: "M21 11a9 9 0 0 1-12 8.5L3 21l1.5-5A9 9 0 1 1 21 11ZM8 10h8m-8 4h5",
  play: "M6 4v16l14-8Z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.5",
  down: "m6 10 6 6 6-6",
  sort: "M4 5h16M4 12h11M4 19h6",
  sound: "M3 9v6h4l5 4V5L7 9zM16 8q4 4 0 8m3-11q7 7 0 14",
  globe:
    "M22 12A10 10 0 1 0 2 12a10 10 0 0 0 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20",
  bolt: "m14 2-11 12h7l-1 8 12-13h-8z",
  cards: "M9 3h11v16H9zM6 6l-4 2 4 13 8-1",
  pause: "M8 5v14m8-14v14",
};
export function Icon({
  name,
  size = 20,
}: {
  name: keyof typeof icons;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <svg viewBox="0 0 86 38" role="img" aria-label="P.K">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M2 36V2h20a12 12 0 0 1 0 24H12v10zM12 10v8h9a4 4 0 0 0 0-8ZM50 2h10v14L73 2h12L69 19l16 17H72L60 23v13H50z"
      />
      <path fill="var(--ac)" d="M39 24q2 4 6 6-4 2-6 6-2-4-6-6 4-2 6-6" />
    </svg>
  );
}
export function Portrait({ seat }: { seat: number }) {
  const i = Number.isInteger(seat) && seat >= 0 && seat < 6 ? seat : 0;
  const [bg, fur, ear] = [
    ["#b5aeff", "#473b7d", "#7569ac"],
    ["#ffb69e", "#b3493c", "#e77a47"],
    ["#97d7f2", "#2e4e80", "#496d91"],
    ["#b5dfc8", "#237471", "#58a098"],
    ["#e9b5ec", "#71376f", "#944c9b"],
    ["#f4d79a", "#a56c4c", "#d19254"],
  ][i];
  return (
    <span className="portrait" aria-hidden>
      <svg viewBox="0 0 60 60">
        <circle cx="30" cy="30" r="30" fill={bg} />
        <path
          fill={fur}
          d={
            "M8 60V34L" +
            (i % 2 ? "4 7 23 18H37L56 7" : "10 10Q18 5 23 18H37Q44 5 50 10") +
            "L52 34V60Z"
          }
        />
        <path d="M9 30Q29 4 51 30L30 43Z" fill={ear} />
        <path
          d="M11 34Q21 26 30 39Q40 26 49 34Q50 53 30 54Q10 53 11 34Z"
          fill="#fff5de"
        />
        <path
          stroke="#15172d"
          strokeWidth="4"
          strokeLinecap="round"
          d="M19 33v3m22-3v3"
        />
        <path fill="#171829" d="M26 40Q30 37 34 40L30 44Z" />
        <path
          stroke="#15172d"
          strokeWidth="1.6"
          fill="none"
          d="M25 45q3 3 5-2 2 5 5 2"
        />
      </svg>
    </span>
  );
}
export const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export function CountdownTimer({
  seconds,
  total,
}: {
  seconds: number;
  total: number;
}) {
  return (
    <svg className="timer" viewBox="0 0 24 24" aria-hidden>
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        fill="none"
        strokeWidth="3"
        pathLength="100"
        strokeDasharray={(100 * seconds) / total + " 100"}
      />
    </svg>
  );
}
