import { api, errText } from "../api";
import type { NativeState } from "../store";
import { invalidateTodayAccount } from "./todayAccount";
import type { Connector, TodayReport, User } from "../types";

type IntegrationState = { user: User | null; connectors: Connector[] | null; connectorsError: string | null; native: NativeState | null; today: TodayReport | null };
type Get = () => Pick<IntegrationState, "user">;
type Set = (patch: Partial<IntegrationState>) => void;
let connectorLoad = 0, nativeLoad = 0;

/** Clear old account data in the same store update that changes the signed-in user. */
export function accountIntegrationSignIn(previous: User | null, user: User): Partial<IntegrationState> {
  if (previous?.id === user.id) return { user };
  connectorLoad++; nativeLoad++; invalidateTodayAccount();
  return { user, connectors: null, connectorsError: null, native: null, today: null };
}

/** A response is usable only for the account and generation of the request that fetched it. */
export async function loadAccountNative(get: Get, set: Set) {
  const accountId = get().user?.id, serial = ++nativeLoad;
  if (!accountId) return;
  try {
    const native = await api<NativeState>("GET", "/native", undefined, undefined, accountId);
    if (get().user?.id === accountId && serial === nativeLoad) set({ native });
  } catch {
    /* keep the previous state for this account only */
  }
}

export async function loadAccountConnectors(get: Get, set: Set) {
  const accountId = get().user?.id, serial = ++connectorLoad;
  if (!accountId) return;
  try {
    const r = await api<{ connectors: Connector[] }>("GET", "/connectors", undefined, undefined, accountId);
    if (get().user?.id === accountId && serial === connectorLoad) set({ connectors: r.connectors, connectorsError: null });
  } catch (e) {
    if (get().user?.id === accountId && serial === connectorLoad) set({ connectorsError: errText(e) });
  }
}
