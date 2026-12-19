import {test} from "node:test";
import assert from "node:assert/strict";
import {createInitialState,startHand} from "./game";
import {normalizeRoomDoc,prepareOnlineState,withPending,sameTurn,claimSeat,type RoomDoc} from "./firebaseRoom";
import {loadRoomKeyPair} from "./roomSeal";
import {dealerAdvance,packSealedRoom,playerView,openOwnHole} from "./roomSync";
import {appendChat,readChat} from "./roomChat";
import {variants,streets,upcards} from "./variants";

const store=new Map<string,string>();
Object.defineProperty(globalThis,"localStorage",{value:{getItem:(k:string)=>store.get(k),setItem:(k:string,v:string)=>store.set(k,v)},configurable:true});
const wire=(d:RoomDoc)=>normalizeRoomDoc(JSON.parse(JSON.stringify(d,(_,v)=>v===null||Array.isArray(v)&&!v.length?undefined:v)))!;
test("two independent key pairs: private hands, chat, every street, reveal and synced rebuy",async()=>{
 const host=await loadRoomKeyPair();store.clear();const guest=await loadRoomKeyPair();
 const use=(keys:typeof host)=>store.set("poker-room-keypair",JSON.stringify(keys));
 const seats={0:{clientId:"host",publicKey:host.publicKey},1:{clientId:"guest",publicKey:guest.publicKey}};
 for(const v of variants){
  const start=prepareOnlineState(createInitialState(v),new Set([0,1]));
  start.players.forEach(p=>p.stack=5000);
  let doc=wire(await packSealedRoom(startHand(start),seats,1,"host"));
  const chat=await appendChat(doc,1,"test caption","1");
  assert.ok(sameTurn(doc,chat));doc=wire(chat);
  assert.equal(await dealerAdvance(doc,"guest"),null);
  const seen=new Set();
  for(let step=0;doc.public.street!=="showdown"&&step<16;step++){
   const {street,toAct,players,currentBet}=doc.public;seen.add(street);
   const seat=toAct!;
   use(guest);const view=await playerView(doc,1);
   assert.deepEqual(await openOwnHole(doc,0),[]);
   assert.equal(view.players[1].hole.length,players[1].holeCount);
   assert.deepEqual(view.board,doc.public.board);
   use(host);
   if(v==="stud")assert.deepEqual(upcards(view.players[0].hole),upcards(await openOwnHole(doc,0)));
   const action=street==="draw"?{type:"draw" as const,discard:seat?[1,3]:[]}:{type:currentBet>players[seat].bet?"call" as const:"check" as const};
   const queued=wire(withPending(doc,{kind:"action",seat,action},doc.rev+1));
   assert.equal(sameTurn(doc,queued),false);
   const next=await dealerAdvance(queued,"host");assert.ok(next);
   assert.equal(next.doc.rev,doc.rev+2);
   doc=wire(next.doc);
  }
  assert.deepEqual([...seen],streets[v]);assert.ok(doc.public.winners.length);
  assert.ok(!JSON.stringify(doc).includes('"deck"'));assert.ok(!JSON.stringify(doc).includes('"hole"'));
  assert.ok(!JSON.stringify(doc).includes('test caption'));
  const own=await openOwnHole(doc,0);use(guest);
  const view=await playerView(doc,1);
  assert.deepEqual(view.players[0].hole,own);
  assert.equal((await readChat(doc,1))[0].text,"test caption");
  use(host);doc.public.players[1].stack=0;
  const paid=await dealerAdvance(withPending(doc,{kind:"buyBack",seat:1},doc.rev+1),"host");
  assert.ok(paid);use(guest);assert.equal((await playerView(wire(paid.doc),1)).players[1].stack,5000);
  use(host);const next=await dealerAdvance(withPending(paid.doc,{kind:"nextHand",seat:1},paid.doc.rev+1),"host");
  assert.equal(next?.state.handNo,doc.public.handNo+1);
 }
});
test("full seats reject unknown client, reconnect recovers the claimed seat",()=>{
 const seats=Object.fromEntries(Array.from({length:6},(_,i)=>[i,{clientId:String(i)}]));
 assert.equal(claimSeat(seats,"unknown").seat,-1);assert.equal(claimSeat(seats,"2").seat,2);
});
