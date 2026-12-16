import { I18nManager } from "react-native";
import { LANGUAGES, errText, getLocale, setLocale, t, tn } from "../src/i18n";
import { ar } from "../src/i18n/ar";
import { en } from "../src/i18n/en";
import { hi } from "../src/i18n/hi";
import { ja } from "../src/i18n/ja";

/** Japanese, Arabic and Hindi (docs/LANGUES.md): offered in the picker with their own names, complete, Arabic right to left. */
afterEach(() => setLocale("fr"));

test("the picker offers the ten languages, the new ones written in their own script", () => {
  const labels = Object.fromEntries(LANGUAGES.map((l) => [l.id, l.label]));
  expect(Object.keys(labels)).toHaveLength(10);
  expect(labels.ja).toBe("日本語");
  expect(labels.ar).toBe("العربية");
  expect(labels.hi).toBe("हिन्दी");
});

test("every English text has its Japanese, Arabic and Hindi translation (Japanese needs no _one form)", () => {
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    const pairOne = key.endsWith("_one") && `${key.slice(0, -4)}_other` in en;
    if (!pairOne) expect([key, typeof ja[key]]).toEqual([key, "string"]);
    expect([key, typeof ar[key]]).toEqual([key, "string"]);
    expect([key, typeof hi[key]]).toEqual([key, "string"]);
  }
});

test("texts, plurals and server errors follow the chosen language", () => {
  setLocale("ja");
  expect(getLocale()).toBe("ja");
  expect(t("common.cancel")).toBe(ja["common.cancel"]);
  expect(tn("bots.unread", 1)).toBe(ja["bots.unread_other"]!.replace("{n}", "1"));
  setLocale("hi");
  expect(tn("bots.unread", 0)).toBe(hi["bots.unread_one"]!.replace("{n}", "0"));
  expect(tn("bots.unread", 2)).toBe(hi["bots.unread_other"]!.replace("{n}", "2"));
  setLocale("ar");
  expect(tn("bots.unread", 1)).toBe(ar["bots.unread_one"]!.replace("{n}", "1"));
  expect(errText({ serverMessage: "Wrong email or password." })).not.toBe("Wrong email or password.");
});

test("Arabic asks React Native to lay the app out right to left; the other languages left to right", () => {
  const force = jest.spyOn(I18nManager, "forceRTL");
  const allow = jest.spyOn(I18nManager, "allowRTL");
  setLocale("ar");
  expect(allow).toHaveBeenLastCalledWith(true);
  setLocale("ja");
  expect(allow).toHaveBeenLastCalledWith(false);
  expect(force.mock.calls.every(([rtl]) => typeof rtl === "boolean")).toBe(true);
  force.mockRestore();
  allow.mockRestore();
});
