/** A route may carry only an owned, saved draft id; never a draft from another account. */
export type WorkflowSelection = { accountId: string; draftId: string };
export function workflowSelection(accountId: string, value: unknown): WorkflowSelection | null {
  const draft = (value as { draft?: { ownerId?: unknown; id?: unknown } } | null)?.draft;
  return accountId && draft?.ownerId === accountId && typeof draft.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(draft.id)
    ? { accountId, draftId: draft.id } : null;
}
export function selectedWorkflow<T>(selection: WorkflowSelection | null, accountId: string, items: readonly T[]): T | null {
  if (!selection || selection.accountId !== accountId) return null;
  return items.find(item => workflowSelection(accountId, item)?.draftId === selection.draftId) ?? null;
}
/** Synchronous lock shared by every entry button, including file reads before a POST. */
export function workflowEntryGate() {
  let active: symbol | null = null;
  let live = true;
  return {
    mount() { live = true; },
    unmount() { live = false; active = null; },
    begin() { if (!live || active) return null; active = Symbol(); return active; },
    current(token: symbol) { return live && active === token; },
    finish(token: symbol) { if (active !== token) return false; active = null; return live; },
  };
}
