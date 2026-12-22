import test from "node:test";
import assert from "node:assert/strict";
import {applyAction,createInitialState,maxRaiseTo,potTotal,startHand} from "./game";
import {type Card,type Suit,cardId} from "./cards";
import {bestHigh,highKey,initialCards,streets,variants} from "./variants";
import {chooseBotAction} from "./bots";

const cards=(str:string):Card[]=>str.split(" ").map(s=>({rank:"--23456789TJQKA".indexOf(s[0]),suit:s[1] as Suit}));
test("high hands include wheel and ordered kickers",()=>{
 assert.deepEqual(highKey(cards("Ac 2h 3d 4s 5h")),[4,5]);
 assert.deepEqual(highKey(cards("4c 4h 3d 3s Ah")),[2,4,3,14]);
 assert.deepEqual(highKey(cards("4c 4h 4d 3s 3h")),[6,4,3]);
});
test("Omaha must use exactly two private cards, even with a royal board",()=>{
 const board=cards("As Ks Qs Js Ts");
 assert.deepEqual(bestHigh("holdem",cards("2h 3h"),board),[8,14]);
 assert.equal(bestHigh("omaha",cards("2h 3h 4d 7c"),board)[0],0);
 assert.deepEqual(bestHigh("omaha",cards("8s 9s 2h 3d"),board),[8,12]);
});
test("Omaha pot cap includes call, engine rejects overbet",()=>{
 const g=createInitialState("omaha",true,{opponents:2});
 assert.equal(maxRaiseTo(g,0),350);
 assert.equal(applyAction(g,0,{type:"raise",amount:351}),g);
 const next=applyAction(g,0,{type:"raise",amount:350});
 assert.equal(maxRaiseTo(next,1),1150);
});
for(const v of variants){
 test(v+" six seats, ordered streets, unique cards, chip conservation and next deal",()=>{
  const base=createInitialState(v);
  for(const p of base.players){p.sittingOut=false;p.stack=5000}
  let g=startHand(base);
  assert.ok(g.players.every(p=>p.hole.length===initialCards[v]));
  if(v==="stud"){
   const low=g.players[g.bringInSeat!].hole[2].rank;
   assert.ok(g.players.every(p=>p.hole[2].rank>=low));
   assert.equal(potTotal(g),110);
  }
  const seen=new Set();
  for(let i=0;g.street!=="showdown"&&i<60;i++){
   seen.add(g.street);
   const actor=g.toAct!;assert.notEqual(actor,null);
   const prev=g.players[actor].hole;
   const board=g.board.slice(),draw=g.street==="draw";
   g=applyAction(g,actor,draw?{type:"draw",discard:[0,1,2,3,4]}:{type:g.currentBet>g.players[actor].bet?"call":"check"});
   assert.deepEqual(g.board.slice(0,board.length),board);
   if(draw)assert.ok(g.players[actor].hole.every(c=>!prev.map(cardId).includes(cardId(c))));
   const cards=[...g.board,...g.deck,...g.players.flatMap(p=>p.hole)].map(cardId);
   assert.equal(new Set(cards).size,cards.length);
   assert.equal(g.players.reduce((n,p)=>n+p.stack,potTotal(g)),30000);
  }
  assert.deepEqual([...seen],streets[v]);assert.ok(g.winners.length);
  assert.equal(g.board.length,v==="holdem"||v==="omaha"?5:0);
  if(v==="stud")assert.ok(g.players.every(p=>p.hole.length===7));
  assert.equal(startHand(g).handNo,g.handNo+1);
 });
 test(v+" bots progress without illegal loops",()=>{
  for(let i=0;i<24;i++){
   let g=createInitialState(v);
   for(let n=0;n<100&&g.toAct!==null;n++){
    const actor=g.toAct;g=applyAction(g,actor,chooseBotAction(g,actor));
   }
   assert.equal(g.street,"showdown");
  }
 });
}
test("main pot, split side pot and uncalled return",()=>{
 const g=createInitialState("holdem",true,{opponents:2});
 g.street="river";g.board=cards("2s 4h 6c 8d Tc");
 const players=g.players.filter(p=>p.hole.length);
 for(const [i,p] of players.entries()){
  p.hole=cards(["Th Td","Ac Kd","Ad Kh"][i]);p.stack=0;p.bet=p.committed=[100,200,300][i];p.allIn=true;
 }
 players[2].allIn=false;players[2].stack=1;g.currentBet=300;g.toAct=players[2].id;
 const result=applyAction(g,players[2].id,{type:"check"});
 assert.deepEqual(result.players.filter(p=>p.hole.length).map(p=>p.stack),[300,100,201]);
});
