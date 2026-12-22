import type {DatabaseSync} from "node:sqlite";
import {rollback} from "../sqltx.js";
/** Queue insertion and mission receipt commit together. SAVEPOINT supports nesting in an existing transaction. */
export function missionSavepoint<T>(db:DatabaseSync,fn:()=>T):T {
 db.exec("SAVEPOINT ma03_link");
 try {const value=fn();db.exec("RELEASE ma03_link");return value;}
 catch(e){rollback(db,"ROLLBACK TO ma03_link; RELEASE ma03_link");throw e;}
}
export function persistLinkedQueue(db:DatabaseSync,add:()=>number|null,link:(id:number)=>void):number {
 return missionSavepoint(db,()=>{const id=add();if(id===null||!Number.isSafeInteger(id)||id<1)throw Error("Durable queue unavailable");link(id);return id;});
}
