import {createHmac,timingSafeEqual} from "node:crypto";
import {config} from "./config.js";
const marker=/<!--sklubot-rapier-v1:([a-f0-9]{64})-->$/;
const signature=(html:string)=>createHmac("sha256",config.sessionSecret).update("cm064-trusted-wasm-html-v1\0").update(html).digest("hex");
// Only the typed server generator signs its fixed template with validated data.
export function signRapierDocument(html:string){return html+"<!--sklubot-rapier-v1:"+signature(html)+"-->";}
export function verifiedRapierDocument(html:unknown){
 if(typeof html!=="string"||Buffer.byteLength(html)>2000000)return false;
 const m=marker.exec(html);if(!m)return false;
 const body=html.slice(0,m.index),expected=signature(body);
 return timingSafeEqual(Buffer.from(m[1],"hex"),Buffer.from(expected,"hex"));
}
