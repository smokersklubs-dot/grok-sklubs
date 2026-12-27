import { bots, rows } from "../store.js";
import { isPrivateBot } from "./privatebots.js";
import type { RoomTurnScope, Trigger } from "./turn-request.js";

/** A durable wake is valid only for the original room, source and current eligible recipient. */
export function roomScopeAllowed(botId: string, scope: RoomTurnScope): boolean {
  const room=bots.byId(scope.roomId), bot=bots.byId(botId);
  if(!room||!bot||bot.id!==scope.recipientId||bot.kind!=="agent"||room.kind!=="room"||room.userId!==scope.ownerId||bot.userId!==scope.ownerId||room.generation!==scope.roomGeneration||bot.generation!==scope.recipientGeneration||!room.memberIds.includes(botId)||bot.hidden||bot.parentId||bot.listHidden||isPrivateBot(botId))return false;
  if(scope.thread){const root=rows.get(room.id,room.generation,scope.thread);if(!root||root.body.kind!=="message"||(root.thread??0)!==0)return false;}
  const source=rows.get(room.id,room.generation,scope.sourceSeq);
  return !!source&&source.body.kind==="message"&&(source.thread??0)===scope.thread;
}
export function legacyRoomWake(trigger: Trigger): boolean {
  return trigger.kind==="system"&&trigger.text.startsWith("New message in the group chat ")&&!trigger.roomContext;
}
