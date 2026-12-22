// Independent, repeatable decision opportunities. Vary deal independently
// from the policy so that changing one decision never changes the next deal.
import { createTable } from "../src/lib/rounds";
import { applyAction, toCallAmount, type GameState } from "../src/lib/game";
import { mulberry32, type Card } from "../src/lib/cards";
import { chooseBotAction } from "../src/lib/bots";
const cards = (s: string): Card[] =>
  s.split(" ").map((x) => ({
    rank: "--23456789TJQKA".indexOf(x[0]),
    suit: x[1] as Card["suit"],
  }));
const results: Record<string, Record<string, number[]>> = {};
for (const difficulty of ["easy", "normal", "hard"] as const) {
  const rows = (results[difficulty] = {} as Record<string, number[]>);
  for (let i = 0; i < 2400; i++) {
    const rand = () => mulberry32(i + 7701);
    function sample(
      label: string,
      g: GameState,
      metric: "raise" | "call" | "fold" | "defend" | "jam" | "open",
    ) {
      const id = g.toAct!,
        p = g.players[id],
        a = chooseBotAction(g, id, rand());
      const count = (key: string, yes: boolean) => {
        const row = (rows[key] ??= [0, 0]);
        row[0] += Number(yes);
        row[1]++;
      };
      const raise = "amount" in a;
      if (metric === "open") {
        count(label + " VPIP", raise || a.type === "call");
        count(label + " limp", a.type === "call");
        count(label + " PFR", raise);
      } else
        count(
          label,
          metric === "raise"
            ? raise
            : metric === "defend"
              ? a.type !== "fold"
              : metric === "jam"
                ? raise && a.amount === p.stack + p.bet
                : a.type === metric,
        );
    }
    const table = (variant: "holdem" | "omaha" = "holdem") =>
      createTable(variant, false, undefined, 1, mulberry32(2510 + i), {
        difficulty,
      });
    const fold = (g: GameState) => applyAction(g, g.toAct!, { type: "fold" });
    const raise = (g: GameState, amount: number) =>
      applyAction(g, g.toAct!, { type: "raise", amount });
    const call = (g: GameState) =>
      applyAction(g, g.toAct!, {
        type: toCallAmount(g, g.toAct!) ? "call" : "check",
      });
    const utg = table(),
      co = fold(fold(utg)),
      btn = fold(co);
    sample("UTG", utg, "open");
    sample("CO", co, "open");
    sample("BTN", btn, "open");
    const open = raise(utg, 300);
    sample("HJ 3bet vs UTG", open, "raise");
    sample("CO cold 4bet", raise(open, 900), "raise");
    sample("UTG 4bet vs HJ", fold(fold(fold(fold(raise(open, 900))))), "raise");
    sample(
      "UTG fold to CO squeeze",
      fold(fold(fold(raise(call(open), 1350)))),
      "fold",
    );
    sample("BB defend vs BTN", fold(raise(btn, 250)), "defend");
    sample("PLO HJ 3bet", raise(table("omaha"), 300), "raise");
    // Keep the opener range identical across runs. Give each spot the
    // same visible cards regardless of the sampled policy.
    const opening = utg.players[3].hole;
    const [hi, lo] = opening.map((c) => c.rank).sort((a, b) => b - a);
    if (
      (hi === lo && hi >= 6) ||
      (hi >= 13 && lo >= 10) ||
      (hi === 14 && opening[0].suit === opening[1].suit)
    ) {
      sample(
        "UTG range 4bet",
        fold(fold(fold(fold(raise(open, 900))))),
        "raise",
      );
      sample(
        "UTG range fold squeeze",
        fold(fold(fold(raise(call(open), 1350)))),
        "fold",
      );
    }
    for (const amount of [550, 1000]) {
      const large = raise(utg, amount);
      sample("HJ call " + amount, large, "call");
    }
    const limped = call(utg);
    const facing = fold(fold(fold(fold(raise(limped, 600)))));
    facing.players[3].hole = cards("Ah 4s");
    sample("A4o UTG limp-call 600", facing, "call");
    for (const [hand, suits] of [
      ["3395", "shdc"],
      ["77T2", "shdc"],
      ["9TJK", "shdc"],
      ["9TJK", "shsh"],
    ]) {
      const plo = raise(table("omaha"), 300);
      plo.players[4].hole = cards(
        [...hand].map((r, j) => r + suits[j]).join(" "),
      );
      sample(hand + " " + suits + " PLO HJ 3bet", plo, "raise");
      if (hand === "9TJK") {
        const bb = fold(fold(fold(fold(plo))));
        bb.players[2].hole = plo.players[4].hole;
        sample(hand + " " + suits + " PLO BB defend", bb, "defend");
      }
    }
    const weak = raise(call(raise(table("omaha"), 350)), 1367);
    weak.players[0].hole = cards("7s 7h Td 2c");
    sample("PLO BTN 77T2 call 1367", weak, "call");
    for (const spot of ["UTG", "CO"]) {
      const g = structuredClone(spot === "UTG" ? utg : co);
      g.players[g.toAct!].hole = cards("Ah Qc");
      sample(spot + " AQo", g, "open");
    }
    const cold = raise(raise(table("omaha"), 300), 917);
    sample("PLO CO cold call 917", cold, "call");
    const kings = call(fold(raise(fold(fold(fold(table("omaha")))), 250)));
    kings.street = "river";
    kings.board = cards("9h 8h 7h 2s 3c");
    kings.players[2].hole = cards("Kc Ks 5d Qd");
    kings.pot = 4800;
    sample("PLO BB bare kings call 4800", raise(call(kings), 4800), "call");
    for (const depth of [1, 1.5, 3.5, 10, 15, 23, 50, 71, 100]) {
      btn.players[0].stack = depth * 100;
      sample("BTN jam " + depth, btn, "jam");
    }
    for (const [texture, board] of [
      ["dry", "Kh 6d 2c"],
      ["wet", "Jh Th 8s"],
    ]) {
      const g = call(fold(raise(fold(fold(fold(table()))), 250)));
      g.board = cards(board);
      if (
        g.players[2].hole.some((c) =>
          g.board.some((b) => c.rank === b.rank && c.suit === b.suit),
        )
      )
        continue;
      sample("BB lead " + texture, g, "raise");
      sample("BB check-raise " + texture, raise(call(g), 300), "raise");
    }
    const turn = call(fold(raise(fold(fold(fold(table()))), 250)));
    turn.street = "turn";
    turn.board = cards("Ah 9d 6d 2s");
    turn.players[2].hole = cards("Ac 4c");
    turn.pot = 1900;
    sample("BB weak ace call pot turn", raise(call(turn), 1900), "call");
  }
}
console.log(JSON.stringify(results, null, 2));
