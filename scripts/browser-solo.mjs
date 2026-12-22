import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const dir = (process.env.PK_SHOTS || "build/gameplay") + "/";
mkdirSync(dir, { recursive: true });
const url = "http://localhost/poker-app/";
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  let step = "setup",
    p;
  const errors = [];
  try {
    async function page(width = 390, height = 844) {
      const p = await b.newPage({
        viewport: { width, height },
        isMobile: width < 1000,
        hasTouch: width < 1000,
      });
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.error(e.message);
      });
      p.setDefaultTimeout(5500);
      await p.route("**/*", (route) => route.abort());
      await p.route("http://localhost/poker-app/**", (route) =>
        route.fulfill({
          path:
            "out/" +
            (new URL(route.request().url()).pathname.slice(
              "/poker-app/".length,
            ) || "index.html"),
        }),
      );
      await p.emulateMedia({ reducedMotion: "reduce" });
      await p.clock.install({ time: new Date("2026-12-20T02:00:00Z") });
      await p.clock.pauseAt(new Date("2026-12-20T02:00:03Z"));
      await p.goto(url, { waitUntil: "networkidle" });
      return p;
    }
    const click = async (sel) => p.locator(sel).first().click();
    const btn = async (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const close = () => click("dialog h2 button");
    const shot = async (name) => {
      await p.waitForTimeout(220);
      await p.screenshot({ path: dir + name + ".png", animations: "disabled" });
    };
    const tick = async (ms) => {
      await p.clock.runFor(ms);
      await p.waitForTimeout(120);
    };
    const text = async (sel) => p.locator(sel).first().innerText();
    p = await page();
    await click(".feature-title");
    await p.locator(".solo-options").waitFor();
    await shot("setup");
    await btn("Play solo");
    await p.locator(".board").waitFor();
    assert.equal(await p.locator(".seat").count(), 5);
    await shot("six-seats");
    await click(".results-button");
    await tick(12000);
    assert.equal(await p.locator(".rankline b").count(), 6);
    assert.equal(
      await p
        .locator(".rankline b")
        .allTextContents()
        .then((t) => t.join("")),
      "111111",
    );
    await p.locator(".ranks details").nth(1).locator("summary").click();
    assert.match(await text(".ranks details:nth-child(3)"), /9,950/);
    await shot("results");
    await btn("Action log");
    assert.equal(await p.locator(".event").count(), 2);
    await tick(4000);
    assert.equal(await p.locator(".event").count(), 2);
    await close();
    console.log(
      "Six seats, 6 tied rows, exact blind and no bots behind results/log",
    );
    step = "timed";
    await p.reload({ waitUntil: "networkidle" });
    await click(".feature-title");
    const fields = p.locator(".solo-options select");
    await fields.nth(0).selectOption("1");
    await fields.nth(3).selectOption("30");
    await btn("Play solo");
    await click("dialog .primary");
    await tick(23050);
    assert.match(await text(".seconds"), /^7/);
    await click(".results-button");
    await tick(20000);
    assert.match(await text(".turn-return"), /7/);
    await shot("timed-panel");
    await btn("Action log");
    await tick(12000);
    await close();
    await tick(30);
    assert.match(await text(".seconds"), /^7/);
    await btn("Chat");
    await tick(10000);
    await close();
    await btn("Settings");
    await btn("Appearance");
    await tick(10000);
    await close();
    await btn("Settings");
    await btn("Pause");
    await tick(20000);
    await click(".results-button");
    await close();
    await btn("Resume");
    await tick(50);
    assert.match(await text(".seconds"), /^7/);
    for (let i = 0; i < 3; i++) {
      await click(".results-button");
      await close();
    }
    await p.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await tick(22000);
    await p.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await tick(30);
    assert.match(await text(".seconds"), /^7/);
    console.log(
      "7s remaining after panels, manual Pause, rapid close, pagehide and pageshow",
    );
    await tick(2200);
    assert.match(await text(".turn-time"), /Fold/);
    await shot("warning");
    await tick(5000);
    await p.locator(".turn-notice").waitFor();
    assert.match(await text(".turn-notice"), /Time expired/);
    await tick(1500);
    await click(".results-button");
    await btn("Action log");
    await shot("action-log");
    assert.equal(
      await p
        .locator(".event")
        .filter({ hasText: /Time expired/ })
        .count(),
      1,
    );
    await tick(12000);
    assert.match(await text(".title"), /Hand 1/);
    await close();
    await tick(3700);
    await p
      .getByText(/Hand 2/)
      .first()
      .waitFor();
    assert.match(await text(".turn-notice"), /Hand 1/);
    console.log("Expiry exactly once, held next deal, notice on Hand 2");
    step = "history";
    await p.reload({ waitUntil: "networkidle" });
    await btn("History");
    await click("dialog .session");
    await click("dialog details:has(.hand-detail) summary");
    await p.locator(".hand-detail").first().scrollIntoViewIfNeeded();
    await shot("history");
    assert.match(await text(".hand-detail"), /Time expired/);
    await close();
    await p.evaluate(() => {
      for (const k of Object.keys(localStorage).filter((k) =>
        k.startsWith("pk.page."),
      )) {
        const rows = JSON.parse(localStorage[k]);
        rows.forEach((r) => delete r.events);
        localStorage[k] = JSON.stringify(rows);
      }
    });
    await btn("History");
    await click("dialog .session");
    await click("dialog details:has(.hand-detail) summary");
    assert.match(await text(".hand-detail"), /unavailable/);
    await close();
    step = "saved options";
    await click(".feature-buttons .primary");
    await click("dialog .primary");
    assert.equal(await p.locator(".seat").count(), 1);
    assert.match(await text(".seconds"), /^30/);
    await click(".actions .primary");
    await p.locator(".sizing input[type=text]").fill("10000");
    await click(".sizing form .primary");
    assert.match(await text(".confirm-amount"), /9,950/);
    await shot("all-in");
    await close();
    await btn("Settings");
    await p.locator(".settings select").selectOption("bb");
    await close();
    assert.match(await text(".hero .identity"), /99.5 BB/);
    await click("header .quiet");
    await btn("Fold & leave now");
    await p.locator(".lobby").waitFor();
    assert.equal(await p.locator("dialog").count(), 0);
    await btn("History");
    await p.locator(".session").first().waitFor();
    await close();
    await click(".wallet-nav");
    assert.equal(await p.locator(".wallet-actions").count(), 0);
    await close();
    console.log(
      "Refresh history, saved Quick play, all-in, units, immediate exit, wallet",
    );
    step = "desktop";
    p = await page(1366, 820);
    await p.evaluate(() => {
      localStorage.setItem(
        "pk.preferences",
        JSON.stringify({ theme: "cloud", speed: "fast" }),
      );
      localStorage.setItem("river-lang", "zh");
    });
    await p.reload({ waitUntil: "networkidle" });
    await p.locator(".game-card").nth(1).click();
    await click("dialog .primary");
    await shot("stud-desktop-zh");
    assert.equal(await p.locator(".seat .shown .back").count(), 10);
    await click(".seat .shown");
    assert.equal(await p.locator(".card-zoom .card").count(), 1);
    assert.equal(await p.locator(".card-zoom .back").count(), 2);
    await close();
    await click(".results-button");
    await click(".log-nav button");
    await shot("log-desktop-zh");
    assert.equal(await p.locator(".event").count(), 13);
    console.log(
      "Traditional Chinese light desktop Stud, card zoom, all posts and exposed cards",
    );
    step = "small";
    p = await page(320, 568);
    await click(".feature-buttons .primary");
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await shot("six-small");
    await click(".results-button");
    await btn("Action log");
    assert.ok(
      await p.evaluate(
        () => document.querySelector("dialog").scrollWidth <= innerWidth,
      ),
    );
    await close();
    await p.setViewportSize({ width: 951, height: 585 });
    await shot("wide");
    assert.deepEqual(errors, []);
    console.log("small portrait and 951x585 wide, zero browser errors");
  } catch (e) {
    console.error(step, e.stack);
    if (p) await p.screenshot({ path: dir + "failed.png" });
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
