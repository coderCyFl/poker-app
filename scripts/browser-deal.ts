// Run against the static Pages export using node --import tsx scripts/browser-deal.ts.
import { chromium, type Page } from "playwright-core";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import {
  mulberry32,
  shuffle,
  freshDeck,
  rankLabel,
  suitSymbol,
} from "../src/lib/cards";
import { createTable, advancePoker } from "../src/lib/rounds";
import {
  startHand,
  applyAction,
  toCallAmount,
  currentLabel,
  type GameState,
} from "../src/lib/game";
import { enroll, soloStep } from "../src/lib/ledger";
import { packPractice, practiceKey } from "../src/lib/practiceSave";
import { turnId } from "../src/lib/turn";
import type { Mode } from "../src/lib/mixed";

const dir = "build/gameplay-fix/";
mkdirSync(dir, { recursive: true });
function fixture(v: Mode, opponents = 1) {
  const g = createTable(
    v,
    false,
    { order: ["holdem", "omaha"], random: false, length: 1 },
    1234,
    mulberry32(104),
    { opponents, turnSeconds: 30 },
  );
  g.practice = { seed: 104, draws: [] };
  if (g.casino) {
    g.practice.seed = 856;
    g.deck = shuffle(
      Array.from({ length: 6 }, () => freshDeck()).flat(),
      mulberry32(856),
    );
  }
  enroll(g, Date.now());
  return g;
}
function advance(g: GameState) {
  const seat = g.toAct!;
  const next = applyAction(
    g,
    seat,
    g.street === "draw"
      ? { type: "draw", discard: [1, 2] }
      : { type: toCallAmount(g, seat) ? "call" : "check" },
  );
  return soloStep(g, next, 1235);
}
const root = "http://localhost/poker-app/";
async function run() {
  const browser = await chromium.launch({ channel: "chrome" });
  const errors: string[] = [];
  let p!: Page;
  const shot = (name: string) => p.screenshot({ path: dir + name + ".png" });
  async function setup(motion: string, width = 1280, height = 800) {
    p = await browser.newPage({
      viewport: { width, height },
      hasTouch: true,
      reducedMotion: motion === "reduced" ? "reduce" : "no-preference",
    });
    p.setDefaultTimeout(10000);
    p.setDefaultNavigationTimeout(25000);
    p.on("pageerror", (err) => errors.push(err.message));
    await p.route("**/*", (r) => r.abort());
    await p.route(root + "**", (r) =>
      r.fulfill({
        path:
          "out/" +
          (new URL(r.request().url()).pathname.slice(11) || "index.html"),
      }),
    );
    await p.addInitScript((motion) => {
      localStorage.setItem(
        "pk.preferences",
        JSON.stringify({ motion, speed: "slow", confirm: true }),
      );
      // Hold the real CSS animation partway through its final face, then allow
      // the browser to finish it. This makes the mid-flip assertion repeatable.
      document.addEventListener("animationstart", (e) => {
        if (!sessionStorage.hold || !["flip", "deal"].includes(e.animationName))
          return;
        const target = e.target as HTMLElement;
        if (!target.matches(".board .card")) return;
        for (const a of target.getAnimations()) {
          a.pause();
          a.currentTime =
            Number(a.effect!.getTiming().delay) +
            Number(a.effect!.getTiming().duration) * 0.24;
        }
      });
    }, motion);
    await p.goto(root);
  }
  async function load(g: GameState, hold = false, left = 30000) {
    await p.reload({ waitUntil: "domcontentloaded" });
    const save = packPractice(g, { key: turnId(g), left })!;
    await p.evaluate(
      ([key, text, hold]) => {
        sessionStorage[key] = text;
        sessionStorage.hold = hold;
      },
      [practiceKey, save, hold ? "1" : ""],
    );
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.locator("button.room-progress").first().click();
  }
  async function ready(g: GameState) {
    await p.locator(".board[aria-busy=false]").waitFor();
    assert.equal(await p.locator(".community .card").count(), g.board.length);
    assert.equal(
      await p.locator(".hero .card").count(),
      g.players[0].hole.length,
    );
    for (const c of [...g.board, ...g.players[0].hole]) {
      const face = p
        .locator(".community .card,.hero .card")
        .and(
          p.locator(
            '[aria-label="' + rankLabel(c.rank) + suitSymbol(c.suit) + '"]',
          ),
        );
      assert.ok(
        await face.evaluate(
          (el) =>
            getComputedStyle(el).opacity === "1" &&
            el.getBoundingClientRect().width > 10,
        ),
      );
    }
    if (g.toAct === 0) {
      assert.ok(
        (await p.locator("footer [role=status]").innerText()).includes(
          currentLabel(g, 0, false),
        ),
      );
      assert.match(await p.locator(".seconds").innerText(), /^30/);
      assert.ok(await p.locator(".actions button").count());
    }
  }
  const resume = () =>
    p.evaluate(() => {
      sessionStorage.hold = "";
      for (const a of document.getAnimations())
        if (a.playState === "paused") a.play();
    });
  const state = () =>
    p.evaluate((k) => JSON.parse(sessionStorage[k]).state, practiceKey);
  try {
    for (const motion of process.argv.includes("--layout")
      ? []
      : ["slow", "normal", "instant", "reduced"]) {
      await setup(motion);
      for (const v of ["holdem", "omaha", "stud", "draw", "mixed"] as const) {
        let g = fixture(v);
        if (v === "mixed") {
          const done = soloStep(g, applyAction(g, 0, { type: "fold" }));
          g = soloStep(done, advancePoker({ ...done, deadline: 20 }, 21, true));
          assert.equal(g.variant, "omaha");
        }
        while (g.toAct !== null) {
          if (g.toAct !== 0) {
            g = advance(g);
            continue;
          }
          const animated = motion === "normal" || motion === "slow";
          console.log(motion, v, g.street, g.serial);
          await load(g, animated);
          if (animated) {
            await p.waitForFunction(() =>
              document.getAnimations().some((a) => a.playState === "paused"),
            );
            assert.equal(
              await p
                .locator(".actions button,.on-turn,.seconds,footer small")
                .count(),
              0,
            );
            assert.ok(await p.locator(".board[aria-busy=true]").count());
            await p.keyboard.press("x");
            await p.keyboard.press("c");
            assert.equal((await state()).serial, g.serial);
            if (v === "stud" && g.street === "fourth") {
              await p.setViewportSize({ width: 1200, height: 760 });
              await p.evaluate(() => {
                sessionStorage.hold = "";
                document.getAnimations().forEach((a) => a.cancel());
              });
              await p.setViewportSize({ width: 1280, height: 800 });
            } else await resume();
          }
          await ready(g);
          if (v === "holdem" && g.street === "turn" && motion === "slow") {
            await shot("river-1-turn");
            await p.evaluate(() => (sessionStorage.hold = "1"));
            await p.locator(".actions .call").click();
            await p.waitForFunction(
              () =>
                document.querySelectorAll(".community .card").length === 5 &&
                document.getAnimations().some((a) => a.playState === "paused"),
            );
            assert.equal(
              await p.locator(".actions button,.seconds,footer small").count(),
              0,
            );
            const before = (await state()).serial;
            await p.touchscreen.tap(960, 748);
            await p.touchscreen.tap(960, 748);
            await p.keyboard.press("x");
            assert.equal((await state()).serial, before);
            assert.equal(
              await p
                .locator(".community .card")
                .evaluateAll(
                  (els) =>
                    els.filter((el) => +getComputedStyle(el).opacity === 1)
                      .length,
                ),
              4,
            );
            await shot("river-2-flip");
            await resume();
            await p.locator(".board[aria-busy=false]").waitFor();
            await shot("river-3-ready");
          }
          if (v === "holdem" && g.street === "river") {
            if (motion === "slow") await shot("river-4-choice");
            const old = g.serial!;
            await p.locator(".actions .call").evaluate((b) => {
              (b as HTMLElement).click();
              (b as HTMLElement).click();
            });
            assert.equal((await state()).serial, old + 1);
          }
          g = advance(g);
        }
      }
      console.log(
        motion,
        "Hold'em, Omaha, Stud, Draw and Mixed decisions passed",
      );
      await p.close();
    }
    await setup("instant", 390, 844);
    const bj = fixture("blackjack");
    await load(bj, false, 15000);
    const bet = async () => {
      await p.locator(".chips button").nth(1).click();
      await p.locator(".casino-footer .primary").click();
    };
    await bet();
    await p.getByRole("button", { name: "Double down" }).click();
    assert.match(await p.locator(".casino-footer").innerText(), /5200/);
    await shot("bj-5200");
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.locator(".room-progress").first().click();
    await p.locator(".chips").waitFor({ timeout: 8000 });
    await bet();
    await p.getByRole("button", { name: "Stand", exact: true }).click();
    assert.match(await p.locator(".casino-footer").innerText(), /5100/);
    await shot("bj-5100");
    assert.equal((await state()).ledger.id, bj.ledger!.id);
    await p.locator("header .quiet").click();
    await p.locator("dialog .primary").click();
    await p.locator(".receipt").waitFor();
    assert.match(await p.locator(".receipt").innerText(), /\+100/);
    await shot("exit-receipt");
    const zero = fixture("holdem", 5);
    delete zero.practice;
    zero.players[1].stack += zero.players[2].stack + zero.players[2].bet;
    zero.players[2].stack = 0;
    zero.players[1].stack += zero.players[1].bet;
    zero.players[1].bet = zero.players[2].bet = 0;
    zero.handNo = 12;
    const next = startHand(zero, mulberry32(104));
    next.practice = { seed: 104, draws: [] };
    next.ledger!.people[1].stack = 20000;
    next.ledger!.people[2].stack = 0;
    await load(next);
    await p.locator(".seat").filter({ hasText: "Out" }).first().waitFor();
    await shot("out-hand-13");
    await p.close();
    await setup("instant", 320, 568);
    await load(fixture("holdem"));
    await p.locator(".actions .primary").click();
    const field = p.locator(".sizing input[type=text]");
    for (const value of ["250.5", "99,999", "", "-1", "199", "10001"]) {
      await field.fill(value);
      assert.ok(await p.locator(".sizing .primary").isDisabled());
    }
    await field.fill("250");
    await shot("size-320");
    await p.setViewportSize({ width: 320, height: 350 });
    await p.waitForTimeout(100);
    assert.ok(
      await p.evaluate(
        () =>
          document.querySelector(".sizing .primary")!.getBoundingClientRect()
            .bottom <= 351 &&
          document.querySelector(".hero .card")!.getBoundingClientRect()
            .height > 15,
      ),
    );
    await shot("size-320-short");
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [1280, 800],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(120);
      assert.ok(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector(".sizing .primary")!.getBoundingClientRect()
              .bottom <=
              innerHeight + 1,
        ),
      );
      for (const selector of [".pot strong", ".hero .card", ".seat .plate b"]) {
        const rect = await p.locator(selector).first().boundingBox();
        const panel = await p.locator(".sizing").boundingBox();
        assert.ok(
          rect &&
            panel &&
            rect.height > 8 &&
            rect.y >= 0 &&
            rect.y + rect.height <= panel.y + 2,
          selector + " visible at " + width,
        );
      }
      await shot("size-" + width);
    }
    await field.fill("10000");
    await p.locator(".sizing .primary").click();
    await p.locator(".confirm-amount").waitFor();
    const flop = advance(advance(advance(fixture("holdem"))));
    assert.equal(flop.street, "flop");
    assert.equal(flop.toAct, 0);
    await load(flop);
    await p.locator(".actions .primary").click();
    for (const [width, height] of [
      [320, 568],
      [844, 390],
      [1280, 800],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(160);
      const board = await p.locator(".community .card").last().boundingBox();
      const hero = await p.locator(".hero .card").first().boundingBox();
      assert.ok(
        board &&
          hero &&
          board.height > 20 &&
          hero.height > 20 &&
          (board.y + board.height < hero.y || board.x + board.width < hero.x),
        "flop and hero at " + width,
      );
      await shot("flop-size-" + width);
    }
    await load(fixture("holdem"), false, 3500);
    await p.locator(".actions .primary").click();
    await field.fill("10000");
    await p.locator(".sizing .primary").click();
    await p.locator("dialog .warning").waitFor();
    await p.locator(".turn-notice").waitFor();
    assert.equal(await p.locator("dialog").count(), 0);
    assert.equal(
      (await state()).events.filter(
        (e: { source: string }) => e.source === "timeout",
      ).length,
      1,
    );
    await load(fixture("stud"));
    await p.locator(".hero .card").first().waitFor();
    const saved = await state();
    const hero = await p
      .locator(".hero .card")
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.locator("button.room-progress").first().click();
    await p.locator(".hero .card").first().waitFor();
    assert.deepEqual(
      await p
        .locator(".hero .card")
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label"))),
      hero,
    );
    assert.equal((await state()).ledger.id, saved.ledger.id);
    await p.reload({ waitUntil: "domcontentloaded" });
    await p
      .getByRole("button", { name: "Join Room", exact: true })
      .first()
      .click();
    const code = p.locator("dialog input");
    assert.equal(await code.inputValue(), "");
    await code.fill("ABC23456");
    assert.ok(await p.locator("dialog .primary").isDisabled());
    await p.keyboard.press("Escape");
    assert.deepEqual(errors, []);
    console.log(
      "Blackjack carry-over and receipt, busted bot, sizing and all-in timeout passed",
    );
  } finally {
    await browser.close();
  }
}
run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
