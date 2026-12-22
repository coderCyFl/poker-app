import { useState, useRef, useCallback, useEffect } from "react";
import type {
  Account,
  Activity,
  Command,
  Confirmation,
  Identity,
  TablePreview,
} from "@/lib/crystal";
import { usePrefs } from "./ThemeProvider";

// No defaults to production. The loopback demo is deliberately a separate build.
const demo = process.env.NEXT_PUBLIC_CRYSTAL_LOCAL === "1";
const endpoint = process.env.NEXT_PUBLIC_CRYSTAL_API;
const key = process.env.NEXT_PUBLIC_CRYSTAL_FIREBASE_KEY;
const tokenKey = "pk.crystal." + endpoint;
export const crystalConfigured = !!(
  key &&
  endpoint &&
  (demo || endpoint.startsWith("https://"))
);
type Login = {
  idToken: string;
  refreshToken: string;
  expires: number;
  localId: string;
};
type Pending = { id: string; command: Command };
const authPath = demo ? process.env.NEXT_PUBLIC_CRYSTAL_AUTH_BASE : "https://";
async function auth(path: string, body: object) {
  const r = await fetch(
    authPath +
      "identitytoolkit.googleapis.com/v1/accounts:" +
      path +
      "?key=" +
      key,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    },
  );
  const json = await r.json();
  if (r.status >= 500) throw Error("offline");
  if (!r.ok) {
    const message = json.error?.message ?? "";
    if (message.startsWith("TOO_MANY_ATTEMPTS")) throw Error("rate");
    if (message === "EMAIL_EXISTS") throw Error("exists");
    if (message.startsWith("WEAK_PASSWORD")) throw Error("weak");
    throw Error("signin");
  }
  return json;
}
async function renew(login: Login): Promise<Login> {
  const response = await fetch(
    authPath + "securetoken.googleapis.com/v1/token?key=" + key,
    {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: login.refreshToken,
      }),
      signal: AbortSignal.timeout(9000),
    },
  );
  if (response.status >= 500) throw Error("offline");
  if (!response.ok) throw Error("auth");
  const data = await response.json();
  return {
    idToken: data.id_token,
    refreshToken: data.refresh_token,
    expires: Date.now() + Number(data.expires_in) * 1000,
    localId: login.localId,
  };
}
function problem(e: unknown) {
  return e instanceof Error &&
    !["AbortError", "TimeoutError", "TypeError", "SyntaxError"].includes(e.name)
    ? e.message
    : "offline";
}

export function useCrystal() {
  const { p } = usePrefs();
  const [account, setAccount] = useState<Account>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>();
  const [notice, setNotice] = useState<Activity>();
  const notifying = useRef(false);
  const [welcome, setWelcome] = useState<Activity>();
  const [verifying, setVerifying] = useState<Login>();
  const [opening, setOpening] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [offset, setOffset] = useState(0);
  const credentials = useRef<Login | undefined>(undefined),
    locked = useRef(false),
    snapshot = useRef<Account | undefined>(undefined),
    serial = useRef(0);
  const clear = useCallback(() => {
    serial.current++;
    credentials.current = undefined;
    snapshot.current = undefined;
    sessionStorage.removeItem(tokenKey);
    setAccount(undefined);
    setPending(undefined);
    setNotice(undefined);
    setWelcome(undefined);
    setVerifying(undefined);
    setOpening(false);
    setPlaying(false);
    setError("");
  }, []);
  const call = useCallback(
    async <T>(path: string, payload: object = {}): Promise<T> => {
      let login = credentials.current;
      if (!crystalConfigured || !login) throw Error("auth");
      if (login.expires < Date.now() + 60000) {
        const refreshed = await renew(login);
        if (credentials.current?.localId !== login.localId) throw Error("auth");
        credentials.current = login = refreshed;
        sessionStorage.setItem(tokenKey, JSON.stringify(login));
      }
      const res = await fetch(endpoint + "/" + path, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + login.idToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: AbortSignal.timeout(8500),
      });
      if (res.status >= 500) throw Error("offline");
      const json = await res.json();
      if (res.status === 403) throw Error("origin");
      if (res.status === 401) throw Error("auth");
      if (!res.ok) throw Error(json.error || "unavailable");
      return json;
    },
    [],
  );
  const refresh = useCallback(
    async (open = false) => {
      const number = ++serial.current;
      const data = await call<Account>(
        open ? "open" : "wallet",
        open
          ? { name: p.nickname.trim() || "Player", avatar: p.avatar }
          : { atTable: playing },
      );
      if (number !== serial.current) return;

      setOpening(false);
      if (data.welcomed)
        setWelcome(data.recent.find((row) => row.kind === "welcome"));
      if (data.table) setOffset(data.table.time - Date.now());
      snapshot.current = data;
      setAccount(data);
      setError((old) => (old === "offline" ? "" : old));
    },
    [call, p.nickname, p.avatar, playing],
  );
  const fail = useCallback(
    (e: unknown) => {
      const code = problem(e);
      if (code === "auth") clear();
      setError(code);
    },
    [clear],
  );
  useEffect(() => {
    if (!crystalConfigured) return;
    const login = sessionStorage.getItem(tokenKey);
    if (login) {
      try {
        credentials.current = JSON.parse(login);
      } catch {
        sessionStorage.removeItem(tokenKey);
      }
    }
    let reading = false;
    const read = async () => {
      if (!credentials.current || locked.current || reading) return;
      reading = true;
      const start = serial.current;
      if (!snapshot.current) setOpening(true);
      try {
        await refresh(!snapshot.current);
      } catch (e) {
        if (start + 1 === serial.current) fail(e);
      } finally {
        reading = false;
      }
    };
    void read();
    const timer = setInterval(
      () => {
        if (!document.hidden) void read();
      },
      playing ? 1250 : 6000,
    );
    window.addEventListener("online", read);
    window.addEventListener("focus", read);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", read);
      window.removeEventListener("focus", read);
    };
  }, [playing, refresh, fail]);
  useEffect(() => {
    const id = account?.id;
    if (!id) return;
    const saved = sessionStorage.getItem("pk.pending." + id);
    if (saved) {
      try {
        const req = JSON.parse(saved);
        queueMicrotask(() => setPending(req));
      } catch {
        sessionStorage.removeItem("pk.pending." + id);
      }
    }
  }, [account?.id]);
  useEffect(() => {
    const seq = account?.unreadGift;
    if (
      !seq ||
      notice ||
      notifying.current ||
      document.hidden ||
      (playing && account.table?.game.toAct === account.table?.seat)
    )
      return;
    notifying.current = true;
    void call<Activity | null>("notice", { seq })
      .then((gift) => {
        if (gift && snapshot.current?.id === account.id) setNotice(gift);
      })
      .catch(() => {
        /* Recheck the journal on the next poll. */
      })
      .finally(() => {
        notifying.current = false;
      });
  }, [account, call, playing, notice]);
  const run = async <T>(fn: () => Promise<T>) => {
    if (locked.current) return;
    serial.current++;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      return await fn();
    } catch (e) {
      fail(e);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const connect = async (login: Login) => {
    setVerifying(undefined);
    setOpening(true);
    credentials.current = login;
    sessionStorage.setItem(tokenKey, JSON.stringify(login));
    await refresh(true);
    return "signed";
  };
  const verify = (resend: boolean) =>
    run(async () => {
      if (!verifying) throw Error("auth");
      const fresh = await renew(verifying);
      setVerifying(fresh);
      if (resend) {
        await auth("sendOobCode", {
          requestType: "VERIFY_EMAIL",
          idToken: fresh.idToken,
        });
        return "resent";
      }
      const info = await auth("lookup", { idToken: fresh.idToken });
      if (!info.users?.[0]?.emailVerified) throw Error("verify");
      return connect(fresh);
    });
  const sign = (
    type: "register" | "login" | "reset",
    email: string,
    password: string,
  ) =>
    run(async () => {
      if (type === "reset") {
        await auth("sendOobCode", { requestType: "PASSWORD_RESET", email });
        return "reset";
      }
      const user = await auth(
        type === "register" ? "signUp" : "signInWithPassword",
        { email, password, returnSecureToken: true },
      );
      const login: Login = {
        idToken: user.idToken,
        refreshToken: user.refreshToken,
        expires: Date.now() + Number(user.expiresIn) * 1000,
        localId: user.localId,
      };
      const info = await auth("lookup", { idToken: user.idToken });
      if (!info.users?.[0]?.emailVerified) {
        setVerifying(login);
        await auth("sendOobCode", {
          requestType: "VERIFY_EMAIL",
          idToken: login.idToken,
        });
        return "verify";
      }
      return connect(login);
    });
  const execute = (command: Command, retry = false, expected?: Identity) =>
    run(async () => {
      if (!account) throw Error("auth");
      const key = "pk.pending." + account.id;
      const stored = sessionStorage.getItem(key);
      if (stored && !retry) throw Error("pending");
      if (retry && !stored) throw Error("stale");
      const req: Pending = retry
        ? JSON.parse(stored!)
        : { command, id: crypto.randomUUID() };
      if (!retry && command.kind === "send") {
        const target = await call<Identity>("lookup", {
          id: command.recipient,
        });
        if (
          !expected ||
          expected.id !== target.id ||
          expected.name !== target.name ||
          expected.avatar !== target.avatar
        )
          throw Error("stale");
        // The server rechecks the revision atomically with the debit.
      }
      sessionStorage.setItem(key, JSON.stringify(req));
      const done = () => {
        sessionStorage.removeItem(key);
        setPending(undefined);
      };
      let result: Confirmation | null = null;
      try {
        if (retry)
          result = await call<Confirmation | null>("receipt", { id: req.id });
        if (!result) result = await call<Confirmation>("command", req);
      } catch (e) {
        if (problem(e) === "offline") {
          try {
            result = await call<Confirmation | null>("receipt", { id: req.id });
          } catch {}
          if (!result) {
            setPending(req);
            throw Error("pending");
          }
        } else {
          if (retry && ["auth", "rate"].includes(problem(e))) setPending(req);
          else done();
          await refresh().catch(() => {});
          throw e;
        }
      }
      done();
      await refresh().catch(fail);
      return result;
    });
  return {
    account,
    offset,
    error,
    busy,
    playing,
    pending,
    notice,
    welcome,
    opening,
    verifying: !!verifying,
    verify,
    collect: () => setWelcome(undefined),
    retry: () => run(() => refresh(!snapshot.current)),
    preview: (code: string) =>
      run(() => call<TablePreview>("preview", { code })),
    sign,
    execute,
    clear,
    openTable: () => setPlaying(true),
    home: () => setPlaying(false),
    dismiss: () => setNotice(undefined),
    clearError: () => setError(""),
    lookup: (id: string) => run(() => call<Identity>("lookup", { id })),
    more: (before: number) =>
      run(() => call<Activity[]>("history", { before })),
  };
}
export type WalletClient = ReturnType<typeof useCrystal>;
