/** A read belongs to exactly one account and one complete request path. */
export function readScope(account: string | null, path: string | null): string | null {
  return account && path ? JSON.stringify([account, path]) : null;
}
export interface ReadSnapshot<T> {
  scope: string | null;
  data: T | null;
  error: string | null;
  notFound: boolean;
  loading: boolean;
}
export function emptyRead<T>(scope: string | null): ReadSnapshot<T> {
  return { scope, data: null, error: null, notFound: false, loading: scope !== null };
}
export function visibleRead<T>(snapshot: ReadSnapshot<T>, scope: string | null): ReadSnapshot<T> {
  return snapshot.scope === scope && scope !== null ? snapshot : emptyRead(scope);
}
