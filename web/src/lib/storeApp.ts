/**
 * Opened from a store build of the phone app (App Store / Google Play): the app opens this site with `?app=store`
 * (mobile/src/lib/storeRules.ts webUrl). Apple App Review Guideline 3.1.1 and Google Play's Payments policy forbid an app
 * from leading to an outside purchase of digital goods, so in that browser session the site shows no prices and no « Buy »
 * button (credits packs, the pricing link, the subscription checkout and its payment portal). Everything else works, and what an account already has keeps working; people
 * buy from the website opened on their own. Kept for the browser tab's life (sessionStorage), so moving between pages
 * of the site does not bring the prices back.
 */
const KEY = "sklubot.storeApp";
let cached: boolean | null = null;

/** Reads the mark from the page address and the tab's storage (the arguments are for the tests). */
export function storeApp(search?: string, storage?: Pick<Storage, "getItem" | "setItem">): boolean {
  if (cached !== null) return cached;
  let on = false;
  try {
    const store = storage ?? window.sessionStorage;
    if (new URLSearchParams(search ?? window.location.search).get("app") === "store") { store.setItem(KEY, "1"); on = true; }
    else on = store.getItem(KEY) === "1";
  } catch { on = false; }
  cached = on;
  return on;
}

/** Tests only. */
export const resetStoreApp = () => { cached = null; };
