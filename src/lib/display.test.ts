import assert from "node:assert/strict";
import test from "node:test";
import {applyAction,createInitialState,displayHand,formatBB} from "./game";
test("display order is independent of the original discard index",()=>{
 const g=createInitialState();g.street="draw";g.toAct=0;
 g.players[0].hole=[{rank:8,suit:"s"},{rank:7,suit:"h"},{rank:5,suit:"s"},{rank:8,suit:"d"},{rank:12,suit:"s"}];
 const order=displayHand(g.players[0].hole).map(x=>x.index);
 assert.deepEqual(order,[4,0,2,1,3]);
 const next=applyAction(g,0,{type:"draw",discard:[order[0],order[2]]});
 const expected=g.players[0].hole.slice();expected[4]=g.deck.at(-1)!;expected[2]=g.deck.at(-2)!;
 assert.deepEqual(next.players[0].hole,expected);
 assert.deepEqual([5000,11230,0].map(formatBB),["50 BB","112.3 BB","0 BB"]);
});
