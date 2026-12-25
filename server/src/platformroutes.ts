import type { Context, Hono } from "hono";
import { registerFloorEmailRoutes } from "./flooremail.js";
import { registerPrivateBotRoutes } from "./agent/privatebots.js";
import { registerElicitationRoutes } from "./mcpelicit.js";
import { registerBotFileRoutes } from "./botfileops.js";
import { registerDeveloperStudioRoutes } from "./developerstudio.js";
import { registerServerUpdateRoutes } from "./serverupdate.js";
import { registerMemberChatRoutes } from "./memberchats.js";
import { registerQrSignInPrivate, registerQrSignInPublic } from "./qrsignin.js";
import type { UserRecord } from "./store.js";

/**
 * « Plateforme, fichiers et membres » (29/11): the routes of this batch, registered from routes.ts in two calls so that
 * routes.ts does not grow. Public: the phone's QR exchange. Private (signed in): QR codes and phones, e-mail codes for
 * floor approvals, and the others added below.
 */
export interface PlatformDeps { throttle(key: string, limit?: number): void; clientIp(c: Context): string; publicUser(u: UserRecord): unknown }

export function registerPlatformPublic(api: Hono<any>, deps: PlatformDeps) {
  registerQrSignInPublic(api, deps);
}

export function registerPlatformPrivate(api: Hono<any>) {
  registerQrSignInPrivate(api);
  registerFloorEmailRoutes(api);
  registerPrivateBotRoutes(api);
  registerElicitationRoutes(api);
  registerBotFileRoutes(api);
  registerDeveloperStudioRoutes(api);
  registerServerUpdateRoutes(api);
  registerMemberChatRoutes(api);
}
