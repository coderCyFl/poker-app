import {useEffect,useRef,useState} from "react";
import {makeRoomCode} from "@/lib/room";
import {createInitialState,STARTING_STACK,startHand,type GameState} from "@/lib/game";
import {claimSeat,fetchRoom,prepareOnlineState,withPending,writeRoom,sameTurn,type PendingAction,type Snapshot} from "@/lib/firebaseRoom";
import {appendChat,readChat,type ChatMessage} from "@/lib/roomChat";
import type {Variant} from "@/lib/variants";
import {dealerAdvance,packSealedRoom,playerView} from "@/lib/roomSync";
import {loadRoomKeyPair} from "@/lib/roomSeal";

type Session={messages:ChatMessage[];code:string;seat:number;id:string;game:GameState;pending:boolean};
export type RoomError="missing"|"full"|"offline"|"conflict"|"keys";
function message(error:unknown):RoomError {
  if(error instanceof Error) switch(error.message){
    case "full":case "missing":case "keys":case "conflict":return error.message;
  }
  return "offline";
}

export function useRoom(){
 const [session,setSession]=useState<Session|null>(null);
 const [error,setError]=useState<RoomError|null>(null);
 const [busy,setBusy]=useState(false);
 const messages=useRef<ChatMessage[]>([]);
 const snapshot=useRef<Snapshot|null>(null);
 const locked=useRef(false);
 const wake=useRef(()=>{});
 const code=session?.code, id=session?.id,seat=session?.seat;

 async function enter(requested?:string,variant:Variant="draw"){
  if(locked.current)return;
  locked.current=true;setBusy(true);setError(null);
  try{
   const id=localStorage.getItem("poker-client-id")||crypto.randomUUID();
   localStorage.setItem("poker-client-id",id);
   const {publicKey}=await loadRoomKeyPair();
   const code=requested||makeRoomCode();
   let seat=0;
   if(!requested){
    const initial=prepareOnlineState(createInitialState(variant),new Set([0]));
    for(const p of initial.players){p.stack=STARTING_STACK;p.nameEn="Player "+(p.id+1);p.nameZh="玩家 "+(p.id+1)}
    initial.handNo=0;
    const doc=await packSealedRoom(startHand(initial),{"0":{clientId:id,publicKey}},1,id);
    await writeRoom(code,doc,"null_etag");
   }else{
    for(let attempt=0;;attempt++){
     const {doc,etag}=await fetchRoom(code);
     const claimed=claimSeat(doc.seats,id,publicKey);
     seat=claimed.seat;
     if(seat<0)throw new Error("full");
     if(doc.seats[seat]?.publicKey){
      if(doc.seats[seat].publicKey?.n!==publicKey.n) throw new Error("keys");
      break;
     }
     try{
      await writeRoom(code,{...doc,seats:claimed.seats,rev:doc.rev+1},etag);break;
     }catch(e){if(message(e)!=="conflict"||attempt>=3)throw e}
    }
   }
   const current=await fetchRoom(code);
   const game=await playerView(current.doc,seat);
   messages.current=await readChat(current.doc,seat);
   snapshot.current=current;
   setSession({messages:messages.current,code,id,seat,game,pending:!!current.doc.pending});
   history.replaceState(null,"","?room="+code);return true;
  }catch(e){setError(message(e))}
  finally{locked.current=false;setBusy(false)}
 }

 useEffect(()=>{
  if(!code||!id||seat===undefined)return;
  let stopped=false,timer=0,running=false,checked="";
  async function tick(room:string,client:string,index:number){
   if(stopped||running)return;
   running=true;
   let delay=1000;
   try{
    if(locked.current)return;
    const before=snapshot.current;
    const next=await fetchRoom(room);
    if(stopped||locked.current||before!==snapshot.current)return;
    const {doc,etag}=next;
    if(doc.seats[index]?.clientId!==client)throw new Error("keys");
    if(before && doc.rev<before.doc.rev) throw new Error("conflict");
    if(before?.etag!==etag){
      const game=await playerView(doc,index);
      const chat=await readChat(doc,index,messages.current);
      if(stopped||locked.current||before!==snapshot.current)return;
      snapshot.current=next;
      messages.current=chat;
      setSession({messages:chat,code:room,id:client,seat:index,game,pending:!!doc.pending});
    }
    setError(null);
    if(checked!==etag && (doc.dealerClientId??doc.seats[0]?.clientId)===client){
      const advanced=await dealerAdvance(doc,client);
      if(!advanced)checked=etag;
      if(advanced&&!stopped&&!locked.current&&snapshot.current?.etag===etag){
        await writeRoom(room,advanced.doc,etag);
        delay=0;
      }
    }
   }catch(e){if(!stopped){setError(message(e));delay=message(e)==="conflict"?100:1900}}
   finally{
    running=false;
    if(!stopped) timer=window.setTimeout(run,delay);
   }
  }
  const run=()=>{clearTimeout(timer);void tick(code,id,seat)};
  wake.current=run;run();
  window.addEventListener("online",run);
  return ()=>{stopped=true;clearTimeout(timer);window.removeEventListener("online",run)};
 },[code,id,seat]);

 async function submit(action:PendingAction){
  const base=snapshot.current;
  if(!code||!base||base.doc.pending||locked.current)return;
  locked.current=true;setBusy(true);setError(null);
  try{
    // Only retry when chat changed independently. Never replay into a new turn.
    let current=base;
    for(let attempt=0;;attempt++){
      try{
        await writeRoom(code,withPending(current.doc,action,current.doc.rev+1),current.etag);
        break;
      }catch(e){
        if(message(e)!=="conflict"||attempt>=2)throw e;
        current=await fetchRoom(code);
        if(!sameTurn(base.doc,current.doc))throw e;
      }
    }
    setSession(s=>s&&({...s,pending:true}));
  }catch(e){setError(message(e))}
  finally{snapshot.current=null;locked.current=false;setBusy(false);wake.current()}
 }
 async function send(text:string){
  if(!code||seat===undefined||!id)return false;
  const key=crypto.randomUUID();
  for(let attempt=0;attempt<3;attempt++){
   try{
    const {doc,etag}=await fetchRoom(code);
    if(doc.seats[seat]?.clientId!==id)return false;
    if(!doc.chat?.some(m=>m.id===key))await writeRoom(code,await appendChat(doc,seat,text,key),etag);
    wake.current();
    return true;
   }catch(e){if(message(e)!=="conflict")return false}
  }
  return false;
 }
 function leave(){
  if(locked.current)return;
  snapshot.current=null;setSession(null);setError(null);
  history.replaceState(null,"",location.pathname);
 }
 return {session,busy,error,enter,leave,submit,send,clearError:()=>setError(null)};
}
