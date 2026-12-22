import { createServer } from "node:http";
import { Refused, Store } from "./store";

export function walletServer(
  store: Store,
  origin: string,
  verify: (token: string) => Promise<string>,
) {
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const reply = (value: unknown, status = 200) => {
      res.statusCode = status;
      res.end(JSON.stringify(value));
    };
    if (req.headers.origin !== origin)
      return reply({ error: "forbidden" }, 403);
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (req.method === "OPTIONS") return reply(null, 204);
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json"
    )
      return reply({ error: "forbidden" }, 403);
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return reply({ error: "auth" }, 401);
    let uid: string;
    try {
      uid = await verify(token);
      if (!uid) throw Error();
    } catch {
      return reply({ error: "auth" }, 401);
    }
    try {
      store.limit(uid, "request", 180);
      let body = "";
      req.setEncoding("utf8");
      for await (const part of req) {
        body += part;
        if (body.length > 4096) throw new Refused("invalid");
      }
      const data = JSON.parse(body);
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw new Refused("invalid");
      switch (req.url) {
        case "/open":
          return reply(store.open(uid, data.name, data.avatar));
        case "/wallet":
          return reply(store.read(uid, data.atTable === true));
        case "/notice":
          return reply(store.notice(uid, data.seq));
        case "/preview":
          return reply(store.preview(uid, data.code));
        case "/lookup":
          return reply(store.lookup(uid, data.id));
        case "/history":
          return reply(store.history(uid, data.before));
        case "/receipt":
          return reply(store.receipt(uid, data.id));
        case "/command":
          return reply(store.execute(uid, data.id, data.command));
        default:
          return reply({ error: "forbidden" }, 403);
      }
    } catch (e) {
      if (e instanceof Refused)
        return reply({ error: e.message }, e.message === "rate" ? 429 : 400);
      if (e instanceof SyntaxError) return reply({ error: "invalid" }, 400);
      reply({ error: "unavailable" }, 503);
    }
  });
  server.requestTimeout = 10000;
  return server;
}
