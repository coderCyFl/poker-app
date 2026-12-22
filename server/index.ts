import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { walletServer } from "./api";
import { Store } from "./store";

const local = process.argv.includes("--emulator");
const projectId = local ? "demo-pk-crystal" : process.env.PK_FIREBASE_PROJECT;
const origin = process.env.PK_ORIGIN ?? (local ? "http://localhost:3100" : "");
const file = local ? ".wallet-data/demo.sqlite" : process.env.PK_DB;
if (local) process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
else if (
  process.env.FIREBASE_AUTH_EMULATOR_HOST ||
  projectId?.startsWith("demo-") ||
  !origin.startsWith("https://") ||
  !file?.startsWith("/")
)
  throw Error(
    "Use HTTPS, an absolute private database path and a production Auth project",
  );
if (
  !projectId ||
  !file ||
  new URL(origin).origin !== origin ||
  resolve(file).startsWith(resolve("public") + "/") ||
  resolve(file).startsWith(resolve("out") + "/")
)
  throw Error("Check PK_FIREBASE_PROJECT, PK_ORIGIN and PK_DB");
process.umask(0o077);
mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
const db = new Store(file);
const auth = getAuth(initializeApp({ projectId }));
const server = walletServer(db, origin, async (token) => {
  const decoded = await auth.verifyIdToken(token, true);
  if (
    !decoded.email_verified ||
    !decoded.email ||
    decoded.firebase.sign_in_provider !== "password"
  )
    throw Error("Verify email");
  return decoded.uid;
});
const tick = setInterval(() => {
  db.tick();
}, 2000);
const audit = setInterval(() => db.audit(), 300000);
server.listen(Number(process.env.PORT ?? 8787), "127.0.0.1", () =>
  console.log("Crystal service ready on loopback", local ? "(emulator)" : ""),
);
function stop() {
  clearInterval(tick);
  clearInterval(audit);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
