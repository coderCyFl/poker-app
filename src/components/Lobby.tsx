import {useState} from "react";
import {gameName} from "@/lib/i18n";
import {variants,type Variant} from "@/lib/variants";
import styles from "@/app/page.module.css";
import type { ReactNode } from "react";
import type { Words } from "@/lib/i18n";
import "./lobby.css";

export function AceOfSpades() {
  return (
    <svg className="ace" viewBox="0 0 72 100" aria-hidden="true">
      <rect x="1" y="1" width="70" height="98" rx="6" fill="#f3ecda" />
      <rect
        x="4"
        y="4"
        width="64"
        height="92"
        rx="3"
        fill="none"
        stroke="#b29865"
        strokeWidth=".8"
      />
      <g fill="#132923">
        <g id="ace-corner">
          <text
            x="12"
            y="18"
            textAnchor="middle"
            fontFamily="Georgia,serif"
            fontSize="13"
          >
            A
          </text>
          <path d="M12 20c-1 2-4 3-4 5s2 3 3.5 1L10 29h4l-1.5-3c1.5 2 3.5 1 3.5-1s-3-3-4-5Z" />
        </g>
        <use href="#ace-corner" transform="rotate(180 36 50)" />
        <path d="M36 23C30 34 14 39 14 52c0 12 15 15 20 5-1 7-4 11-9 15h22c-5-4-8-8-9-15 5 10 20 7 20-5 0-13-16-18-22-29Z" />
      </g>
      <path
        d="M36 30C30 38 18 42 18 52c0 7 8 10 13 4M36 30C42 38 54 42 54 52c0 7-8 10-13 4M30 69h12"
        fill="none"
        stroke="#c2a46c"
        strokeWidth="1"
      />
      <path
        fill="#dcc189"
        d="m36 37 2.3 9.7L46 49l-7.7 2.3L36 61l-2.3-9.7L26 49l7.7-2.3Z"
      />
    </svg>
  );
}


type Props={w:Words;busy:boolean;solo:(v:Variant)=>void;create:(v:Variant)=>void;join:()=>void;children:ReactNode};
export function Lobby({w,busy,solo,create,join,children}:Props){
 const [filter,setFilter]=useState<Variant|"all">("all");
 const tabs=["all",...variants] as const;
 return <section className={styles.home}>
 <div className={styles.heading}><h1>{w.modes}</h1><span>{w.play}</span></div>
 <div role="group" aria-label={w.categories} className={styles.tabs}>
 {tabs.map(v=><button key={v} onClick={()=>setFilter(v)} aria-pressed={filter===v}>{v==="all"?w.allGames:v==="draw"?w.drawTab:w[v]}</button>)}
 </div>
 <section className={styles.list}>
 <h2>{w.single} · {w.start}</h2>
 {variants.map((v,i)=>filter==="all"||v===filter?<article key={v}>
 <span aria-hidden>{"♠♥♣♦"[i]}</span>
 <div><h3>{gameName(w,v)}</h3><p>{v==="omaha"?w.pl:v==="stud"?w.seven:w.nl} · {w.seats}</p></div>
 <button disabled={busy} onClick={()=>solo(v)}>{w.playNow}</button></article>:null)}
 </section>
 <section className={styles.friends}>
 <h2>{w.choose}</h2><p>{w.friendsInfo}</p>
 <div><button disabled={busy} onClick={()=>create(filter==="all"?"holdem":filter)}>{w.create}</button>
 <button disabled={busy} onClick={join}>{w.join}</button></div>
 </section>
 {children}
 </section>
}
