/**
 * Store rules that depend on how the app was built (docs/STORES.md, « Achats »).
 *
 * Apple App Review Guideline 3.1.1 (and 3.1.3: no button, link or call to action toward an outside purchase of digital
 * content) and Google Play's Payments policy (digital goods are bought through Play billing, or not offered in the app):
 * the App Store and Google Play builds show no price, no « Ajouter du crédit » / « Acheter » button and no link to a
 * checkout. People who already pay keep everything they have; they manage their plan on the website, opened on their own.
 * When the app opens the server's website for other reasons (settings, connections), it adds `?app=store` so the site
 * hides its prices and buy buttons in that browser session too (web/src/lib/storeApp.ts).
 *
 * The flag is decided at build time (app.config.ts extra.purchaseUi): off for the store variant (Android) and for every
 * iOS build (only the App Store or TestFlight install them), on for the « complet » APK installed from a file, unless
 * SKLUBOT_PURCHASE_UI=0/1 says otherwise.
 */
export interface BuildExtra { variant?: string; purchaseUi?: boolean }

export function purchaseUiAllowed(extra: BuildExtra | undefined, os: string): boolean {
  if (typeof extra?.purchaseUi === "boolean") return extra.purchaseUi && os !== "ios";
  return os !== "ios" && extra?.variant !== "store";
}

/** The server's website as the app opens it: marked as opened from a store build when purchases are not allowed. */
export function webUrl(origin: string, path = "/", purchaseUi = false): string {
  const base = `${origin.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
  if (purchaseUi) return base;
  return `${base}${base.includes("?") ? "&" : "?"}app=store`;
}
