// Store rules that depend on the build (lib/storeRules.ts; docs/STORES.md « Achats ») and the iPhone permission texts in
// every language of the app (locales/<language>.json, app.config.ts `locales`).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { purchaseUiAllowed, webUrl } from "../src/lib/storeRules";
import { LOCALES } from "../../server/src/clientshared/locales";

describe("no purchase in the store builds (Apple 3.1.1, Google Play Payments)", () => {
  it("is off on iOS and in the store variant, on in the complet APK", () => {
    expect(purchaseUiAllowed({ variant: "store" }, "android")).toBe(false);
    expect(purchaseUiAllowed({ variant: "complet" }, "android")).toBe(true);
    expect(purchaseUiAllowed({ variant: "complet" }, "ios")).toBe(false);
    expect(purchaseUiAllowed({ variant: "complet", purchaseUi: true }, "ios")).toBe(false);
    expect(purchaseUiAllowed({ variant: "store", purchaseUi: false }, "android")).toBe(false);
    expect(purchaseUiAllowed(undefined, "android")).toBe(true);
  });
  it("marks the website as opened from a store app (web/src/lib/storeApp.ts hides prices and checkout)", () => {
    expect(webUrl("https://s.example/", "/", false)).toBe("https://s.example/?app=store");
    expect(webUrl("https://s.example", "/confidentialite?x=1", false)).toBe("https://s.example/confidentialite?x=1&app=store");
    expect(webUrl("https://s.example", "privacy", false)).toBe("https://s.example/privacy?app=store");
    expect(webUrl("https://s.example", "/", true)).toBe("https://s.example/");
  });
});

describe("iPhone permission texts", () => {
  it("exist in every language, with a reason, and the config lists them all", () => {
    const config = readFileSync(join(__dirname, "..", "app.config.ts"), "utf8");
    for (const l of LOCALES) {
      // iOS-only: nested under « ios » so Expo does not write them into Android's strings.xml (lint ExtraTranslation).
      const file = JSON.parse(readFileSync(join(__dirname, "..", "locales", `${l}.json`), "utf8")) as Record<string, unknown>;
      expect(Object.keys(file)).toEqual(["ios"]);
      const texts = file.ios as Record<string, string>;
      expect(Object.keys(texts).sort()).toEqual(["NSCameraUsageDescription", "NSMicrophoneUsageDescription", "NSPhotoLibraryUsageDescription"]);
      for (const v of Object.values(texts)) expect(v.length).toBeGreaterThan(20);
      expect(config).toContain(`"${l}"`);
    }
    expect(config).toContain("locales: LOCALE_FILES");
  });
});
