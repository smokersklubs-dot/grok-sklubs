/** Up to this size, the server keeps a copy of a file it replaces or deletes (botfileops.ts). Above it, nothing is kept: the app says so before deleting. */
export const KEPT_COPY_MAX_BYTES = 20 * 1024 * 1024;
