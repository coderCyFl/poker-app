import {useEffect,useRef,useState} from "react";
import type {Words} from "@/lib/i18n";
import type {ChatMessage} from "@/lib/roomChat";
type Props={messages:ChatMessage[];seat:number;w:Words;sent:()=>void;send:(text:string)=>Promise<boolean>};

export function RoomChat({messages,seat,w,send,sent}:Props){
 const [draft,setDraft]=useState("");
 const [busy,setBusy]=useState(false);
 const [failed,setFailed]=useState(false);
 const list=useRef<HTMLDivElement>(null);
 const last=messages.at(-1)?.id;
 useEffect(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight},[last]);
 return <>
 <div role="log" ref={list} className="chat">
 {!messages.length&&<p>{w.chatEmpty}</p>}
 {messages.map(m=><p className={m.seat===seat?"mine":""} key={m.id}><b>{m.seat===seat?w.you:w.player+" "+(m.seat+1)}</b>{m.text}</p>)}
 </div>
 {failed&&<div role="alert">{w.chatFail}</div>}
 <form className="compose" onSubmit={async e=>{e.preventDefault();if(!draft.trim()||busy)return;
 setBusy(true);const ok=await send(draft);if(ok){setDraft("");sent()}setFailed(!ok);setBusy(false)}}>
 <input aria-label={w.type} placeholder={w.type} maxLength={200} value={draft} readOnly={busy} onChange={e=>setDraft(e.target.value)}/>
 <button className="primary" disabled={!draft.trim()||busy}>{w.send}</button>
 </form></>
}
