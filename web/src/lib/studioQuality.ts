/**
 * The check before export lives on the server (server/src/studioquality.ts) so the bots read the same warnings as the
 * editor; this file keeps the editor's import path.
 */
export * from "../../../server/src/studioquality.ts";
