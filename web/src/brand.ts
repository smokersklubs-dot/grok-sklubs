/**
 * The product's name, in one place: it is not final and will change. Everything the public landing page shows uses it
 * (texts that need it carry a `{brand}` placeholder, filled at render: components/landing/kit.tsx `useLt`), so renaming
 * is a one-line change here (plus the page title in index.html and the app-wide texts that still say it).
 */
export const BRAND = "Sklubot";
