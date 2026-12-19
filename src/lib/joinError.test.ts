import test from "node:test";
import assert from "node:assert/strict";
import {fetchRoom,writeRoom,packRoom} from "./firebaseRoom";
import {createInitialState} from "./game";
test("missing room, retry, ETag precondition and stale write rejection",async t=>{
 const doc=packRoom(createInitialState(),{},2);
 let requests=0;
 t.mock.method(globalThis,"fetch",async (_url:string,init:RequestInit)=>{
  requests++;
  if(init.method==="PUT"){
    assert.equal(new Headers(init.headers).get("If-Match"),'"revision"');
    return new Response(null,{status:412});
  }
  return Response.json(requests===1?null:doc,{headers:{ETag:'"revision"'}});
 });
 await assert.rejects(fetchRoom("ABC123"),/missing/);
 const found=await fetchRoom("ABC123");
 await assert.rejects(writeRoom("ABC123",found.doc,found.etag),/conflict/);
 assert.equal(requests,3);
});
