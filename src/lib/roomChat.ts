import type {RoomDoc} from "./firebaseRoom";
import {loadRoomKeyPair,openJson,sealJson,type SealedBlob} from "./roomSeal";
export type ChatMessage={id:string;seat:number;text:string};
export async function appendChat(doc:RoomDoc,seat:number,text:string,id:string){
 if(!doc.seats[seat] || !text.trim() || text.length>200)throw new Error("invalid");
 const copies:Record<string,SealedBlob>={};
 for(const [key,claim] of Object.entries(doc.seats)){
  if(claim.publicKey)copies[key]=await sealJson(text.trim(),claim.publicKey);
 }
 return {...doc,rev:doc.rev+1,chat:[...(doc.chat??[]),{id,seat,copies}].slice(-25)};
}
export async function readChat(doc:RoomDoc,seat:number,previous:ChatMessage[]=[]){
 const {privateKey}=await loadRoomKeyPair();
 const result:ChatMessage[]=[];
 for(const entry of doc.chat??[]){
  const copy=entry.copies[seat];
  if(!copy)continue;
  const cached=previous.find(m=>m.id===entry.id);
  if(cached){result.push(cached);continue}
  try{
   const text=await openJson<string>(copy,privateKey);
   if(typeof text==="string")result.push({id:entry.id,seat:entry.seat,text});
  }catch{ /* An unreadable chat entry must not interrupt a hand. */ }
 }
 return result;
}
