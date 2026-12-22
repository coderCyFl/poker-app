import test from "node:test";
import assert from "node:assert/strict";
import {buyBack,createInitialState,startHand} from "./game";
import {variants} from "./variants";
for(const v of variants)test(v+" no auto refill, manual buy-back only once between hands",()=>{
 const g=createInitialState(v);g.players[0].stack=0;
 assert.equal(buyBack(g,0),g);
 g.street="showdown";
 const sit=startHand(g);assert.equal(sit.players[0].stack,0);assert.equal(sit.players[0].hole.length,0);
 const paid=buyBack(g,0);assert.equal(paid.players[0].stack,10000);assert.equal(buyBack(paid,0),paid);
 assert.ok(startHand(paid).players[0].hole.length);
});
