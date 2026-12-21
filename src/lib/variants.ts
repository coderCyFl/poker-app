import type { Card } from "./cards";

export const variants = ["holdem","omaha","stud","draw"] as const;
export type Variant = typeof variants[number];
export const streets = {
 holdem:["preflop","flop","turn","river"],
 omaha:["preflop","flop","turn","river"],
 stud:["third","fourth","fifth","sixth","seventh"],
 draw:["predraw","draw","postdraw"]
} as const;
export const initialCards={holdem:2,omaha:4,stud:3,draw:5};
export const studAnte=10;
export const studBringIn=50;
export const upcards=(cards:Card[])=>cards.slice(2,6);

// Use deal positions, before any client-side hand sorting. Seventh is down.
export function studRows(dealt: Card[]) {
  return {
    exposed: upcards(dealt),
    concealed: [...dealt.slice(0, 2), ...dealt.slice(6, 7)],
  };
}

const categories=[
 ["High card","高牌"],["One pair","一對"],["Two pair","兩對"],["Three of a kind","三條"],["Straight","順子"],["Flush","同花"],["Full house","葫蘆"],["Four of a kind","四條"],["Straight flush","同花順"]
];

export function compareKeys(a:number[],b:number[]){
 for(let i=0;i<Math.max(a.length,b.length);i++){
  const d=(a[i]??0)-(b[i]??0);
  if(d)return d;
 }
 return 0;
}

// Also ranks exposed Stud hands before five cards, where only groups count.
export function highKey(cards:Card[]){
 const ranks=cards.map(c=>c.rank).sort((a,b)=>b-a);
 const groups=[...new Set(ranks)].map(rank=>({rank,n:ranks.filter(r=>r===rank).length})).sort((a,b)=>b.n-a.n||b.rank-a.rank);
 const flush=cards.length===5&&cards.every(c=>c.suit===cards[0].suit);
 const straight=groups.length===5?(ranks[0]-ranks[4]===4?ranks[0]:ranks[0]===14&&ranks[1]===5?5:0):0;
 if(straight)return [flush?8:4,straight];
 const first=groups[0]?.n,second=groups[1]?.n;
 const category=first===4?7:first===3&&second===2?6:flush?5:first===3?3:first===2?(second===2?2:1):0;
 return [category,...groups.map(g=>g.rank)];
}
function choose(cards:Card[],count:number):Card[][]{
 if(count===0)return [[]];
 const sets:Card[][]=[];
 for(let i=0;i<=cards.length-count;i++){
  for(const rest of choose(cards.slice(i+1),count-1))sets.push([cards[i],...rest]);
 }
 return sets;
}
export function winningFive(variant:Variant,hole:Card[],board:Card[]){
 const hands=variant==="omaha"?choose(hole,2).flatMap(pair=>choose(board,3).map(triple=>[...pair,...triple])):choose([...hole,...board],5);
 let best:Card[]=[],key:number[]=[];
 for(const hand of hands){
  const candidate=highKey(hand);
  if(!key.length||compareKeys(candidate,key)>0){key=candidate;best=hand}
 }
 return {key,best};
}
export function bestHigh(variant:Variant,hole:Card[],board:Card[]){
 return winningFive(variant,hole,board).key;
}
export function highLabel(key:number[],zh:boolean){
 return categories[key[0]]?.[zh?1:0]??"";
}
