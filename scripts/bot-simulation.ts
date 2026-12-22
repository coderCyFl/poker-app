// Run with node --import tsx scripts/bot-simulation.ts
import { bestHigh } from "../src/lib/variants";
import { createTable } from "../src/lib/rounds";
import { chooseBotAction, chooseDiscards } from "../src/lib/bots";
import { mulberry32, freshDeck, shuffle, type Card } from "../src/lib/cards";
import {
  applyAction,
  potTotal,
  type GameState,
  type HeroAction,
} from "../src/lib/game";
const N = 500,
  rng = mulberry32(2401),
  policyRandom = mulberry32(119);
const cards = (str: string): Card[] =>
  str.split(" ").map((s) => ({
    rank: "--23456789TJQKA".indexOf(s[0]),
    suit: s[1] as Card["suit"],
  }));
const bot: (g: GameState, s: number, r: () => number) => HeroAction =
  chooseBotAction;
const counts: Record<string, number[]> = {};
function sample(label: string, g: GameState, seat: number) {
  const result = bot(g, seat, policyRandom);
  const row = (counts[label] ??= [0, 0, 0, 0, 0]);
  row[0]++;
  if (result.type === "call") row[1]++;
  if (result.type === "fold") row[2]++;
  if ("amount" in result) {
    row[3]++;
    row[4] += result.amount / potTotal(g);
  }
}
for (let i = 0; i < N; i++) {
  const g = createTable("holdem", false, undefined, 0, rng);
  const facing = applyAction(g, 3, { type: "raise", amount: 300 });
  sample("early vs 3x", facing, 4);
  const re = applyAction(facing, 4, { type: "raise", amount: 1200 });
  sample("vs 12x reraise", re, 5);
  const flop = createTable("holdem", false, undefined, 0, rng);
  flop.street = "flop";
  flop.toAct = 1;
  flop.board = cards("9h 5s 2c");
  flop.players[1].hole = cards("9d 9c");
  flop.currentBet = 0;
  flop.players.forEach((p) => {
    p.bet = 0;
    p.committed = 200;
  });
  flop.pot = 1200;
  sample("flopped set", flop, 1);
  const omaha = createTable("omaha", false, undefined, 0, rng);
  omaha.street = "river";
  omaha.toAct = 1;
  omaha.board = cards("9h 8h 7h Ks 3c");
  omaha.players[1].hole = cards("9c 8s 5d 2d");
  omaha.players.forEach((p) => (p.bet = 0));
  omaha.players[3].bet = omaha.currentBet = 950;
  omaha.pot = 1200;
  sample("wet Omaha two pair", omaha, 1);
  const stud = createTable("stud", false, undefined, 0, rng);
  stud.street = "seventh";
  stud.toAct = 1;
  const stub = shuffle(freshDeck(), rng);
  stud.players.forEach((p) => {
    p.hole = stub.splice(0, 7);
    p.bet = 0;
  });
  const [category, rank] = bestHigh("stud", stud.players[1].hole, []);
  if (category === 1 && rank <= 7) {
    stud.players[3].bet = stud.currentBet = 900;
    stud.pot = 1200;
    sample("Stud low pair seventh", stud, 1);
  }
}
for (const [name, [n, c, f, b, s]] of Object.entries(counts))
  console.log(name, {
    n,
    call: c,
    fold: f,
    betOrRaise: b,
    meanBetToPot:
      name === "flopped set" ? Number((s / b).toFixed(3)) : undefined,
  });
const draws = Array(6).fill(0),
  deckRng = mulberry32(51);
for (let i = 0; i < 500; i++)
  draws[chooseDiscards(shuffle(freshDeck(), deckRng).slice(0, 5)).length]++;
console.log("2-7 counts 0 through 5", draws);
