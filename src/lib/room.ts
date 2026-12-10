export type RoomConnection = "not-connected" | "connected";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function makeRoomCode(rng: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += ALPHABET[Math.floor(rng() * ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}

const DEFAULT_DATABASE_URL =
  "https://codercyfl-poker-7984c-default-rtdb.asia-southeast1.firebasedatabase.app";

export function firebaseDatabaseUrl(): string {
  return (process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL || DEFAULT_DATABASE_URL).replace(/\/$/, "");
}

export function roomConnection(): RoomConnection {
  // Live rules deny all reads and writes. A database URL alone is not a live room.
  return "not-connected";
}

export function roomLink(code: string, origin: string, basePath: string): string {
  const base = basePath.replace(/\/$/, "");
  return `${origin}${base}/?room=${encodeURIComponent(code)}`;
}
