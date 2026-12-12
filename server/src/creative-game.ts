import {REACT_PROJECT_FORMAT,type ReactProject} from "./reactartifact-compiler.js";
export type GameSpec={title:string;pairs:number;theme:"ocean"|"forest"|"violet";seed:number};
export function parseGameSpec(raw:unknown):GameSpec{
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw new Error("Invalid game configuration");
 const o=raw as Record<string,unknown>,keys=["title","pairs","theme","seed"];
 if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k))||typeof o.title!=="string"||!o.title.trim()||o.title.length>100||typeof o.pairs!=="number"||!Number.isInteger(o.pairs)||o.pairs<3||o.pairs>12||!["ocean","forest","violet"].includes(o.theme as string)||typeof o.seed!=="number"||!Number.isSafeInteger(o.seed)||o.seed<0||o.seed>2147483647)throw new Error("Invalid game configuration");
 return {title:o.title,pairs:o.pairs,theme:o.theme as GameSpec["theme"],seed:o.seed};
}
export function gameDeck(pairs:number,seed:number){
 if(!Number.isInteger(pairs)||pairs<3||pairs>12||!Number.isInteger(seed)||seed<0||seed>2147483647)throw new Error("Invalid deck");
 const deck=Array.from({length:pairs*2},(_,i)=>i%pairs);
 let state=seed>>>0;
 for(let i=deck.length-1;i>0;i--){state=(Math.imul(state,1664525)+1013904223)>>>0;const j=state%(i+1);[deck[i],deck[j]]=[deck[j],deck[i]];}
 return deck;
}
export function memoryGameProject(raw:unknown):{title:string;project:ReactProject}{
 const spec=parseGameSpec(raw),deck=gameDeck(spec.pairs,spec.seed);
 const theme={ocean:"#2563eb",forest:"#15803d",violet:"#7c3aed"}[spec.theme];
 const app=`import React,{useState} from "react";
import "./style.css";
const deck=${JSON.stringify(deck)},title=${JSON.stringify(spec.title).replace(/</g,"\\u003c")};
export default function App(){
 const [first,F]=useState(-1),[second,S]=useState(-1),[matched,M]=useState<number[]>([]),[moves,N]=useState(0);
 function choose(i:number){if(matched.includes(i)||first===i||second!==-1)return;if(first===-1){F(i);return;}N(n=>n+1);if(deck[first]===deck[i]){M(m=>[...m,first,i]);F(-1);}else S(i);}
 function next(){F(-1);S(-1);}
 function reset(){next();M([]);N(0);}
 return <main><h1>{title}</h1><p role="status">{matched.length/2}/{deck.length/2} pairs · {moves} moves</p><div className="board">{deck.map((v,i)=>{const revealed=matched.includes(i)||first===i||second===i;return <button key={i} type="button" className={revealed?"revealed":""} aria-label={revealed?"Card "+(i+1)+": "+(v+1):"Hidden card "+(i+1)} disabled={matched.includes(i)||first===i||second!==-1} onClick={()=>choose(i)}>{revealed?v+1:"?"}</button>})}</div>{second!==-1&&<button type="button" onClick={next}>Next attempt</button>}{matched.length===deck.length&&<p role="status">All pairs found!</p>}<button type="button" onClick={reset}>Restart</button><small>Local game. No network, score upload or persistent account data.</small></main>
}`;
 const css=`*{box-sizing:border-box}body{margin:0;font:16px system-ui;color:#172033;background:#f8fafc}main{max-width:760px;margin:auto;padding:16px}h1{overflow-wrap:anywhere}.board{display:grid;grid-template-columns:repeat(auto-fit,minmax(64px,1fr));gap:8px;margin:12px 0}.board button{min-height:64px;background:${theme};color:white;border:2px solid ${theme};font-size:24px}.board button.revealed{background:white;color:#172033}button{border-radius:8px;padding:10px;margin:2px;cursor:pointer}button:focus-visible{outline:3px solid #111827;outline-offset:2px}small{display:block;margin-top:12px}`;
 return {title:spec.title,project:{format:REACT_PROJECT_FORMAT,version:1,entry:"App.tsx",files:[{path:"App.tsx",content:app},{path:"style.css",content:css}]}};
}
