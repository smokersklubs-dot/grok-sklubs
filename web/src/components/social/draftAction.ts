/** Multi-step actions must adopt the server's new ID/revision before making a second request.
 * If the second request fails, retry on that saved draft instead of creating another or using a stale revision. */
export async function saveBeforeAction<T, R>(current: T | null, dirty: boolean,
  persist: (current: T | null) => Promise<T>, commit: (saved: T) => void, action: (saved: T) => Promise<R>): Promise<R> {
  const saved = current === null || dirty ? await persist(current) : current;
  if (current === null || dirty) commit(saved);
  return action(saved);
}
