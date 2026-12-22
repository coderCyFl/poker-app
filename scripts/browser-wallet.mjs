// Only the loopback demo, with fresh addresses and real emulator verification.
import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import jsQR from "jsqr";
import { PNG } from "pngjs";
const root = "http://localhost:3100/",
  auth = "http://127.0.0.1:9099/",
  api = "http://127.0.0.1:8787/";
const dir = "build/wallet/";
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
let step = "";
const btn = (p, name) => p.getByRole("button", { name, exact: true }).first();
const click = async (p, name) => {
  step = String(name);
  await btn(p, name).click();
};
const see = async (p, s) => {
  step = String(s);
  await p.getByText(s, { exact: false }).first().waitFor();
};
async function screen(p, name) {
  await p.waitForTimeout(280);
  assert.ok(
    await p
      .locator("dialog")
      .evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
    name + " overflow",
  );
  await p.screenshot({ path: dir + name + ".png", animations: "disabled" });
}
async function profile(name, width = 390) {
  const p = await browser.newPage({
    viewport: { width, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(9500);
  p.on("pageerror", (e) => errors.push(e.name));
  await p.route("**/*", (route) =>
    [root, auth, api].some((prefix) => route.request().url().startsWith(prefix))
      ? route.continue()
      : route.abort(),
  );
  await p.addInitScript(
    (n) =>
      localStorage.setItem(
        "pk.preferences",
        JSON.stringify({ nickname: n, avatar: n === "Alex" ? 1 : 2 }),
      ),
    name,
  );
  return p;
}
async function fill(p, user) {
  await p.locator("input[type=email]").fill(user.email);
  await p.locator("input[type=password]").fill(user.password);
}
async function register(p) {
  const user = {
    email: randomUUID() + "@example.test",
    password: randomUUID(),
  };
  await p.goto(root);
  await click(p, "Wallet");
  await fill(p, user);
  await click(p, "Create account");
  await see(p, "Open the verification link");
  await click(p, "Refresh verification");
  await see(p, "Still waiting");
  await click(p, "Resend verification");
  await see(p, "Email resent");
  const codes = await (
    await fetch(auth + "emulator/v1/projects/demo-pk-crystal/oobCodes")
  ).json();
  const verify = codes.oobCodes.filter((x) => x.email === user.email).at(-1);
  assert.ok(verify);
  const update = await fetch(
    auth + "identitytoolkit.googleapis.com/v1/accounts:update?key=demo-key",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oobCode: verify.oobCode }),
    },
  );
  assert.equal(update.status, 200);
  await click(p, "Refresh verification");
  await see(p, "Welcome! 10,000");
  await click(p, "Collect welcome coins");
  await see(p, "Play with friends");
  user.id = (await p.locator(".cr-copy b").first().innerText()).slice(1);
  return user;
}
async function balance(p, n) {
  step = "balance " + n;
  await p.locator(".cashier strong").filter({ hasText: n }).waitFor();
  assert.equal(await p.locator(".cashier strong").innerText(), n);
}
async function qr(p) {
  const png = PNG.sync.read(await p.locator("svg.room-qr").screenshot());
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
}
const a = await profile("Alex"),
  b = await profile("Sam");
try {
  const alex = await register(a),
    sam = await register(b);
  await balance(a, "10,000");
  await balance(b, "10,000");
  await screen(a, "wallet");
  await click(b, "Receive");
  const link = await qr(b);
  assert.equal(link, root + "?player=" + sam.id);
  const personalQR = await b.locator("svg.room-qr").screenshot();
  await screen(b, "receive");
  await click(b, "Back to Wallet");
  await click(a, "Send");
  await a
    .getByLabel("Exact player ID")
    .fill("  #" + sam.id.toLowerCase() + "  ");
  await click(a, "Find player");
  await a.getByLabel("Amount").fill("2000");
  await click(a, "Review transfer");
  await screen(a, "confirmation");
  await click(a, "Confirm send");
  await see(a, "Transfer complete");
  await see(a, "8,000");
  await screen(a, "receipt");
  await click(a, "Back to Wallet");
  await balance(a, "8,000");
  await balance(b, "12,000");
  await see(b, "Alex sent you 2,000 Crystals");
  console.log("Welcome and gift · 8,000 / 12,000");
  await click(a, "Play with friends");
  await click(a, "Create Crystal table");
  await see(a, "3,000");
  await click(a, "Confirm buy-in");
  await click(a, "Invite friends");
  const room = await a.locator("dialog .code").innerText();
  assert.equal(await qr(a), root + "?crystalRoom=" + room);
  const tableQR = await a.locator("svg.room-qr").screenshot();
  await click(a, "Close");
  await b.goto(root + "?crystalRoom=" + room);
  await click(b, "Join Crystal table");
  await see(b, "7,000");
  await click(b, "Confirm buy-in");
  await click(a, "Raise");
  await a.locator(".sizing input[type=text]").fill("2500");
  await click(a, "Raise 2,500");
  await click(b, /^Call /);
  await click(b, "Check");
  await click(a, "Bet");
  await a.locator(".sizing input[type=text]").fill("100");
  await click(a, "Bet 100");
  await click(b, "Fold");
  await a.locator(".pot.paid").waitFor();
  await see(a, "7,500");
  await click(a, "Return to lobby?");
  await click(a, "End session for everyone");
  await click(a, "Confirm end");
  await see(a, "10,500");
  await see(b, "9,500");
  await see(a, "+2,500");
  await see(b, "2,500");
  await screen(a, "return");
  await click(a, "Lobby");
  await click(b, "Lobby");
  await click(a, "Wallet");
  await click(b, "Wallet");
  await balance(a, "10,500");
  await balance(b, "9,500");
  console.log("Settled · 10,500 / 9,500");
  await click(b, "Get free coins");
  await click(b, "Claim 5,000");
  await see(b, "Claimed today");
  await see(b, "14,500");
  await click(b, "Back to Wallet");
  await balance(b, "14,500");
  await click(b, "Get free coins");
  await screen(b, "daily");
  await b.reload();
  await click(b, "Wallet");
  await balance(b, "14,500");
  await click(b, "Sign out");
  await see(b, "Sign in");
  await b.locator("input[type=email]").fill(sam.email);
  await click(b, "Reset password");
  await see(b, "Check your email to reset");
  const device = await profile("Other", 320);
  await device.goto(root + "?player=" + alex.id);
  await fill(device, sam);
  await click(device, "Sign in");
  await see(device, "Amount");
  await see(device, "14,500");
  await click(device, "Back to Wallet");
  await balance(device, "14,500");
  await see(device, sam.id);
  assert.equal(
    await device.getByText("Alex sent you 2,000 Crystals").count(),
    0,
  );
  await screen(device, "wallet-320");
  await device.clock.setFixedTime(new Date("2040-08-10T12:00:00Z"));
  await click(device, "Get free coins");
  await see(device, "Claimed today");
  await click(device, "Back to Wallet");
  await click(device, "View all");
  await see(device, "Received");
  await see(device, "Alex");
  assert.equal(await device.locator(".cr-activity details").count(), 6);
  assert.equal(errors.length, 0);
  console.log(
    "Daily, reload, sign out, second device, clock change, personal link and six history rows passed",
  );
  await click(device, "Back to Wallet");
  await click(a, "Send");
  await a
    .locator("dialog button.cr-person, dialog button:has(.cr-person)")
    .first()
    .click();
  await a.getByLabel("Amount").fill("500");
  await click(a, "Review transfer");
  await click(device, "Send");
  await device.getByLabel("Exact player ID").fill("  " + alex.id);
  await click(device, "Find player");
  await device.getByLabel("Amount").fill("100");
  await click(device, "Review transfer");
  await click(device, "Confirm send");
  await see(device, "Transfer complete");
  await see(a, "Balance or table changed");
  assert.ok(await btn(a, "Confirm send").isDisabled());
  await click(a, "Cancel");
  await click(a, "Review transfer");
  await device.context().setOffline(true);
  let commands = 0;
  await a.route(api + "command", async (route) => {
    commands++;
    const result = await route.fetch();
    assert.equal(result.status(), 200);
    await route.abort("failed");
  });
  await a.route(api + "receipt", (route) => route.abort());
  await btn(a, "Confirm send").evaluate((el) => {
    el.click();
    el.click();
  });
  await see(a, "Confirmation pending");
  await a.reload();
  await click(a, "Wallet");
  await see(a, "Confirmation pending");
  await a.unroute(api + "receipt");
  await click(a, "Check and retry original request");
  await see(a, "Transfer complete");
  await see(a, "10,100");
  await see(a, sam.id);
  assert.equal(commands, 1);
  await click(a, "Back to Wallet");
  await click(a, "View all");
  const ref = await a
    .locator(".cr-activity details")
    .first()
    .locator(":scope > small")
    .last()
    .textContent();
  assert.ok(ref.includes("Reference"));
  await device.context().setOffline(false);
  await click(device, "Back to Wallet");
  await balance(device, "14,900");
  await click(device, "View all");
  assert.equal(
    await device
      .locator(".cr-activity details")
      .filter({ hasText: ref })
      .count(),
    1,
  );
  assert.equal(
    await a.locator(".cr-activity details").filter({ hasText: ref }).count(),
    1,
  );
  console.log(
    "Stale confirmation, repeated tap, dropped reply, reload, offline recipient, matched receipts passed",
  );
  await click(a, "Back to Wallet");
  await click(a, "Send");
  async function camera(image) {
    await a.evaluate(
      async (uri) => {
        const image = new Image();
        image.src = uri;
        await image.decode();
        const frame = document.createElement("canvas");
        frame.width = image.width;
        frame.height = image.height;
        const ctx = frame.getContext("2d");
        Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
          configurable: true,
          value: async () => {
            const stream = frame.captureStream(10);
            const loop = setInterval(() => {
              if (!stream.active) clearInterval(loop);
              else ctx.drawImage(image, 0, 0);
            }, 100);
            return stream;
          },
        });
      },
      "data:image/png;base64," + image.toString("base64"),
    );
    await click(a, "Scan Receive QR");
  }
  await camera(tableQR);
  await see(a, "Use a P.K Receive QR");
  await click(a, "Close scanner");
  await camera(personalQR);
  await see(a, "Amount");
  await see(a, sam.id);
  await click(a, "Back to Wallet");
  await click(a, "Send");
  await a.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: () =>
        Promise.reject(new DOMException("denied", "NotAllowedError")),
    });
  });
  await click(a, "Scan Receive QR");
  await see(a, "Camera unavailable");
  await click(a, "Close scanner");
  await a.getByLabel("Exact player ID").fill(root + "?crystalRoom=" + room);
  assert.ok(await btn(a, "Find player").isDisabled());
  await a.getByLabel("Exact player ID").fill(link);
  await click(a, "Find player");
  await a.getByLabel("Amount").fill("10001");
  await click(a, "Review transfer");
  await click(a, "Cancel");
  await a.getByLabel("Amount").fill("100000");
  await see(a, "Not enough available");
  await click(a, "Back to Wallet");
  await a.context().setOffline(true);
  await click(a, "Send");
  await a.getByLabel("Exact player ID").fill(sam.id);
  await click(a, "Find player");
  await see(a, "Can’t reach the wallet");
  await btn(a, "Retry").waitFor();
  await click(a, "Retry");
  await see(a, "Can’t reach the wallet");
  await a.context().setOffline(false);
  await btn(a, "Retry").waitFor({ state: "hidden" });
  await click(a, "Find player");
  await see(a, "Amount");
  await a.unroute(api + "command");
  await a.getByLabel("Amount").fill("6000");
  await click(a, "Review transfer");
  await click(a, "Confirm send");
  await see(a, "Transfer complete");
  await click(a, "Back to Wallet");
  await click(a, "Play with friends");
  await click(a, "Create Crystal table");
  await see(a, "Short by 900");
  assert.ok(await btn(a, "Confirm buy-in").isDisabled());
  await click(a, "Get free coins");
  await click(a, "Claim 5,000");
  await see(a, "9,100");
  await a.evaluate(() => localStorage.setItem("river-lang", "zh"));
  await a.reload();
  await click(a, "錢包");
  await see(a, "可用餘額");
  await screen(a, "wallet-zh");
  await click(a, "接收");
  await see(a, "接收水晶");
  assert.equal(errors.length, 0);
  console.log(
    "Camera denied, paste fallback, invalid room link, offline retry and Chinese UI passed",
  );
} catch (err) {
  console.error("Step:", step, err.name, err.message.split("\n")[0]);
  for (const p of browser.contexts().flatMap((c) => c.pages())) {
    console.error(
      (await p.locator("body").innerText())
        .replace(/\S+@\S+/g, "[test]")
        .slice(-460),
    );
  }
  process.exitCode = 1;
} finally {
  await browser.close();
}
