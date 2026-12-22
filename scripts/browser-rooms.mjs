import jsQR from "jsqr";
import { PNG } from "pngjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const url = "http://localhost/poker-app/";
const rooms = new Map();
async function api(route) {
  const req = route.request(),
    key = req.url().split("/").at(-1),
    data = rooms.get(key);
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "ETag",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
    "Content-Type": "application/json",
  };
  const etag = data ? '"' + data.rev + '"' : "null_etag";
  if (req.method() === "PUT") {
    if (req.headers()["if-match"] !== etag)
      return route.fulfill({ status: 412, headers, body: "{}" });
    const doc = JSON.parse(req.postData(), (k, v) =>
      v?.[".sv"] === "timestamp"
        ? Date.now()
        : v === null || (Array.isArray(v) && !v.length)
          ? undefined
          : v,
    );
    rooms.set(key, doc);
  }
  return route.fulfill({
    status: 200,
    headers: { ...headers, ETag: etag },
    body: JSON.stringify(rooms.get(key) || null),
  });
}
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  let code;
  try {
    const errors = [];
    const pages = await Promise.all(
      [382, 951].map(async (width) => {
        const p = await b.newPage({
          viewport: { width, height: 585 },
          isMobile: true,
          hasTouch: true,
        });
        p.on("pageerror", (e) => errors.push(e.message));
        await p.route("**/*", (route) => route.abort());
        await p.route("http://localhost/poker-app/**", (route) => {
          const name = new URL(route.request().url()).pathname.slice(
            "/poker-app/".length,
          );
          return route.fulfill({ path: "out/" + (name || "index.html") });
        });
        await p.route("**/rooms/*.json", api);
        p.setDefaultTimeout(12000);
        return p;
      }),
    );
    const [host, guest] = pages;
    async function go(p, path = "") {
      await p.goto(url + path, { waitUntil: "networkidle" });
      await p.addStyleTag({ content: "nextjs-portal{display:none}" });
    }
    async function waitFor(f, ms = 12000) {
      let t = Date.now();
      while (!f()) {
        if (Date.now() - t > ms) throw Error("timeout: " + f);
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    await go(guest, "?room=ABC234");
    await guest.locator("dialog .primary").click();
    await guest.getByText("Room not found. Check the code.").first().waitFor();
    await guest.keyboard.press("Escape");
    await guest.locator(".profile").click();
    await guest.locator('dialog input[maxlength="14"]').fill("Jade");
    await guest.locator(".avatars button").nth(2).click();
    await guest.keyboard.press("Escape");
    await guest
      .getByRole("button", { name: "Switch to Traditional Chinese" })
      .click();
    await guest.getByRole("button", { name: "切換至英文" }).click();
    await go(guest);
    await guest.locator(".profile").click();
    assert.equal(
      await guest.locator('dialog input[maxlength="14"]').inputValue(),
      "Jade",
    );
    assert.equal(
      await guest
        .locator(".avatars button")
        .nth(2)
        .getAttribute("aria-pressed"),
      "true",
    );
    await guest.keyboard.press("Escape");
    console.log("Missing room, saved profile and live language changes passed");
    const doc = () => rooms.get(code + ".json"),
      state = () => doc().public;
    const cards = (p, s) =>
      p
        .locator(s + " .card")
        .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    async function join() {
      await go(guest, "?room=" + code);
      await guest.locator("dialog .primary").click();
      await guest.locator(".stud-hand").waitFor();
    }
    async function create(mixed) {
      await go(host);
      await host
        .locator(".game-card")
        .nth(mixed ? 3 : 1)
        .click();
      await host.getByRole("button", { name: "Play with friends" }).click();
      if (mixed) {
        const panel = host.locator(".mix-editor");
        for (const text of [/Hold/, /Omaha/])
          await panel
            .locator("button[aria-pressed=true]")
            .filter({ hasText: text })
            .click();
        await panel.getByRole("button", { name: "1", exact: true }).click();
      }
      await host.locator("dialog .primary").click();
      code = await host.locator("dialog .code").innerText();

      const png = PNG.sync.read(await host.locator(".room-qr").screenshot());
      const decoded = jsQR(
        new Uint8ClampedArray(png.data),
        png.width,
        png.height,
      );
      assert.equal(decoded?.data, url + "?room=" + code);
      assert.equal(
        await host.locator("dialog input").inputValue(),
        decoded.data,
      );
      assert.ok(await host.locator("dialog").getByText(/Share/).count());
      console.log(
        "Decoded QR matches invite URL and contains only the six-character room code",
      );
      await host.locator("dialog h2 button").click();
      await join();
      await waitFor(() => !state().players[1].sittingOut);
      await host.locator(".stud-hand").waitFor();
      assert.equal(state().variant, "stud");
    }
    await create(false);
    await host.locator("header nav [aria-label=Room]").click();
    assert.equal(
      await host.locator("dialog input").inputValue(),
      url + "?room=" + code,
    );
    await host.keyboard.press("Escape");
    await pages[state().toAct].locator(".results-button").click();
    await pages[state().toAct].locator(".log-nav button").first().click();
    await pages[state().toAct].locator(".turn-return").waitFor();
    assert.match(
      await pages[state().toAct].locator(".turn-return").innerText(),
      /Your turn/,
    );
    await pages[state().toAct].locator(".turn-return").click();
    console.log("Reopened invite and active player return from Log passed");
    const streets = ["third", "fourth", "fifth", "sixth", "seventh"];
    const seen = new Set();
    let old = [[], []];
    while (state().street !== "showdown") {
      let { street, toAct } = state();
      const actor = pages[toAct];
      if (!actor) throw Error("Missing player at " + street);
      const n = 3 + streets.indexOf(street);
      if (!seen.has(street)) {
        if (n === 5) {
          await join();
          console.log("Reconnected guest on fifth street");
        }
        for (const p of pages)
          await p.waitForFunction(
            (n) => document.querySelectorAll(".stud-hand .card").length === n,
            n,
          );
        for (let i = 0; i < 2; i++) {
          const p = pages[i],
            q = pages[1 - i];
          const up = await cards(p, ".stud-row:first-child"),
            down = await cards(p, ".stud-row:last-child");
          assert.equal(up.length, Math.min(n - 2, 4));
          assert.equal(down.length, n === 7 ? 3 : 2);
          assert.deepEqual(await cards(q, ".seat .shown"), up);
          assert.equal(state().players[i].exposed.length, up.length);
          assert.equal(state().players[i].hole, undefined);
          assert.equal(
            await q.locator(".seat .shown .back").count(),
            n === 7 ? 3 : 2,
          );
          assert.ok(
            !JSON.stringify(doc()).match(
              /"(deck|hole|privateKey|events|before|ownHand)":/,
            ),
          );
          if (n === 5) {
            await q.locator(".seat .shown").click();
            assert.deepEqual(await cards(q, ".card-zoom"), up);
            await q.keyboard.press("Escape");
            await q.locator(".results-button").click();
            await q.locator(".log-nav button").first().click();
            const all = await q.locator(".log-scroll").innerText();
            assert.ok(down.every((c) => !all.includes(c)));
            await q.keyboard.press("Escape");
          }
          assert.equal(
            (await cards(q, ".board")).some((a) => down.includes(a)),
            false,
          );
          const tree = await q.locator(".seat .shown").ariaSnapshot();
          assert.ok(!down.some((c) => tree.includes(c)));
          const order = [...down.slice(0, 2), ...up, ...down.slice(2)];
          assert.deepEqual(order.slice(0, old[i].length), old[i]);
          old[i] = order;
        }
        if (n === 5 || n === 7) {
          await actor.locator(".actions .primary").click();
          const field = actor.locator(".sizing input[type=text]");
          await field.focus();
          await field.fill("250");
          const accessible = await actor
            .locator(".sizing .primary")
            .evaluate((el) => {
              const r = el.getBoundingClientRect();
              return r.bottom <= innerHeight + 1 && r.top >= 0;
            });
          assert.ok(accessible, "raise panel submit on screen");
          await actor.keyboard.press("Escape");
          await field.waitFor({ state: "detached" });
        }
        console.log(street, "ok");
        seen.add(street);
      }
      await actor.locator(".actions .call").click();
      await waitFor(
        () =>
          !doc().pending &&
          (state().toAct !== toAct || state().street !== street),
      );
    }
    assert.equal(seen.size, 5);
    for (let i = 0; i < 2; i++) {
      await pages[i].locator(".shown .card").nth(6).waitFor();
      assert.deepEqual(await cards(pages[i], ".seat .shown"), old[1 - i]);
      assert.equal(
        await pages[i]
          .locator('.stud-row:last-child[aria-label*="Revealed"]')
          .count(),
        1,
      );
    }
    console.log("Showdown reveals the correct full hands");
    for (const p of pages) {
      assert.ok(
        await p.evaluate(() =>
          Object.keys(localStorage).some((k) => k.startsWith("pk.own.")),
        ),
      );
      assert.ok(
        await p.evaluate(() =>
          Object.keys(localStorage)
            .filter((k) => k.startsWith("pk.page."))
            .map((k) => JSON.parse(localStorage[k]))
            .some((a) => a[0]?.events?.length),
        ),
      );
    }
    await waitFor(() => state().handNo === 2);
    for (const p of pages)
      await p.waitForFunction(() =>
        document.querySelector(".title")?.innerText.includes("Hand 2"),
      );
    await pages[state().toAct].locator(".actions .fold").click();
    await waitFor(() => state().street === "showdown");
    for (const p of pages) {
      await p.locator(".pot.paid").waitFor();
      assert.ok((await cards(p, ".seat .shown")).length <= 1);
    }
    console.log("Fold keeps private cards hidden");
    await create(true);
    await pages[state().toAct].locator(".actions .fold").click();
    await waitFor(() => state().variant === "draw", 20000);
    for (const p of pages) {
      await p.locator(".board.draw .hand .card").nth(4).waitFor();
      assert.equal(await p.locator(".stud-row").count(), 0);
    }
    console.log(
      "Stud to Draw in Mixed Poker works, original single row restored on both screens",
    );
    // Check two private draws. The exposure rules differ before and after showdown.
    for (let i = 0; i < 4; i++) {
      const { street, toAct, serial } = state(),
        actor = pages[toAct];
      if (street === "draw") {
        await actor.locator(".hero .card[aria-pressed=false]").first().click();
        await actor.locator(".actions .primary").click();
      } else await actor.locator(".actions .call").click();
      await waitFor(() => !doc().pending && state().serial > serial);
    }
    for (const p of pages) {
      await p.waitForFunction(() =>
        document
          .querySelector(".phase")
          ?.innerText.trim()
          .toLowerCase()
          .includes("after draw"),
      );
      assert.equal(await p.locator(".seat .card").count(), 0);
      await p.locator(".results-button").click();
      await p.locator(".log-nav button").first().click();
      const log = await p.locator(".events").innerText();
      assert.ok(!/[♠♥♦♣]/.test(log));
      assert.equal(await p.locator(".event").count(), 6);
      await p.keyboard.press("Escape");
      assert.ok(
        await p.evaluate(() =>
          Object.keys(localStorage)
            .filter((k) => k.startsWith("pk.own.") && k.endsWith(".2"))
            .some((k) => {
              const r = JSON.parse(localStorage[k]);
              return (
                r.before?.length === 5 &&
                r.cards?.length === 5 &&
                JSON.stringify(r.before) !== JSON.stringify(r.cards)
              );
            }),
        ),
      );
    }
    console.log(
      "Draw counts, owner-only before and after and masked observer DOM",
    );
    await guest.locator("header .quiet").click();
    await guest.locator("dialog button.fold").first().click();
    await guest.locator(".lobby").waitFor();
    await waitFor(() => !doc().pending);
    if (state().toAct === 0) await host.locator(".actions .call").click();
    await waitFor(
      () => state().street === "showdown" && !doc().seats[1],
      15000,
    );
    await guest
      .locator(".room-progress")
      .filter({ hasText: "Exit receipt" })
      .waitFor();
    await guest.locator(".room-progress").click();
    await guest.locator(".receipt").waitFor();
    assert.equal(Object.keys(doc().receipts).length, 1);
    console.log(
      "Guest immediate leave through host, seat released and one receipt",
    );
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(e.stack);
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
