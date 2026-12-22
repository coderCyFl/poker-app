import test from "node:test";
import assert from "node:assert/strict";
import {applyAction,createInitialState} from "./game";
import {normalizeRoomDoc,packRoom,viewFromRoom} from "./firebaseRoom";
test("Firebase missing nulls do not skip Draw or lose stand pat",()=>{
 let g=createInitialState();
 for(let i=0;i<6;i++){
  const packed=packRoom(g,{},1);
  const raw=JSON.parse(JSON.stringify(packed,(_,v)=>v===null?undefined:v));
  const doc=normalizeRoomDoc(raw)!;
  const view=viewFromRoom(doc,0,[],Object.fromEntries(g.players.map(p=>[p.id,p.hole])));
  assert.equal(view.players[g.toAct!].drew,null);assert.equal(view.players[g.toAct!].lastAction,null);
  g=applyAction({...view,deck:g.deck},g.toAct!,{type:i===5?"check":"call"});
 }
 assert.equal(g.street,"draw");
 const wire=normalizeRoomDoc({public:{players:[{drew:0},{drew:false}]},pending:{kind:"action",seat:1,action:{type:"draw"}}})!;
 for(const obj of [wire.public,viewFromRoom(wire,0)]){
  assert.equal(obj.players[0].drew,0);assert.equal(obj.players[1].drew,null);
  assert.deepEqual([obj.toAct,obj.bbSeat,obj.sbSeat,obj.bringInSeat],[null,null,null,null]);
 }
 assert.deepEqual(wire.pending,{kind:"action",seat:1,action:{type:"draw",discard:[]}});
});
