import {createHash} from "node:crypto";
import type {QueueScope} from "./creative-compute-queue.js";
export type DeliveryScope={userId:string;botId:string;generation:number;thread:number};
export function computeConversationScope(s:DeliveryScope):QueueScope{
 if(!s.userId||!s.botId||!Number.isSafeInteger(s.generation)||s.generation<0||!Number.isSafeInteger(s.thread)||s.thread<0)throw Error("compute-scope-refused");
 return {tenantId:s.userId,projectId:createHash("sha256").update(JSON.stringify([s.botId,s.generation,s.thread])).digest("hex")};
}
