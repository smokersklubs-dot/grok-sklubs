/* S2: the origin bots' pages are served on (PAGES_ORIGIN on the server, given by /api/me), when it is not the app's own.
   Chat previews accept links on either origin (PagePreview.tsx); the app's CSP lets it frame that origin. */
let pagesOrigin = "";
export const setPagesOrigin = (value: unknown) => {
  try { pagesOrigin = typeof value === "string" && value ? new URL(value).origin : ""; } catch { pagesOrigin = ""; }
};
/** A page address of this server: the app's origin, or its pages origin. */
export const isSeparatePagesOrigin = (origin:string, own:string) => origin!==own && !!pagesOrigin && origin===pagesOrigin;
export const isPagesOrigin = (origin: string, own: string) => origin === own || (!!pagesOrigin && origin === pagesOrigin);
