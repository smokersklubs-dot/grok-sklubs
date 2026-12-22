/**
 * The first screens of the app against a pretend server (the real store and API client; only the network is replaced):
 * creating an account on a hosted server, where the server asks for the terms to be accepted (server/src/hosted.ts
 * signupChoice, server/test/hosted.test.ts), and the way back to a forgotten password.
 */
import { act, createElement } from "react";
import { createRoot } from "test-renderer";
import { openBrowserAsync } from "expo-web-browser";
import { SignInScreen } from "../src/screens/Welcome";
import { LANGUAGES, setLocale, t } from "../src/i18n";
import { useStore } from "../src/state/store";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(async () => ({ type: "opened" })) }));
jest.mock("../src/components/ui", () => ({ Button: "Button", ErrorNote: "ErrorNote", Field: "Field", Segmented: "Segmented", tap: () => undefined }));
jest.mock("../src/components/Character", () => ({ Logo: "Logo" }));
jest.mock("../src/notify", () => ({ clearBot: jest.fn(async () => undefined), clearNativeAlerts: jest.fn(async () => undefined), notifyBot: jest.fn(), rememberSeen: jest.fn() }));
jest.mock("../src/api/sse", () => ({ EventStream: class { start() {} stop() {} resetBackoff() {} } }));

const ORIGIN = "https://bots.example.test";
const HOSTED = { operator: false, links: { pricing: "/tarifs", terms: "/cgu", legal: "/mentions-legales", privacy: "/confidentialite" } };
const USER = { id: "u1", email: "nouvelle@example.test", name: "Nouvelle", locale: "fr" };
let hosted: typeof HOSTED | undefined;
let signups: Record<string, unknown>[] = [];

const answer = (status: number, body: unknown) => ({ ok: status < 300, status, headers: { get: () => null }, text: async () => JSON.stringify(body) });
const realFetch = globalThis.fetch;
beforeEach(async () => {
  setLocale("fr");
  signups = [];
  hosted = HOSTED;
  jest.mocked(openBrowserAsync).mockClear();
  globalThis.fetch = (async (url: string, init: { body?: string }) => {
    const path = new URL(url).pathname;
    if (path === "/api/health") return answer(200, { ok: true });
    if (path === "/api/me") return answer(200, { user: null, signupOpen: true, setupCodeRequired: false, firstBot: { name: "Nova", label: "Assistante" }, ...(hosted ? { hosted } : {}) });
    if (path === "/api/auth/signup") {
      const body = JSON.parse(init.body ?? "{}") as Record<string, unknown>;
      signups.push(body);
      return hosted && body.acceptTerms !== true ? answer(400, { error: "You must accept the terms of service (CGU) to create an account.", code: "terms" }) : answer(200, { user: USER });
    }
    if (path === "/api/bots") return answer(200, { bots: [], live: {} });
    return answer(200, {});
  }) as never;
  await useStore.getState().forgetServer();
  await useStore.getState().setServer(ORIGIN);
});
afterAll(() => { globalThis.fetch = realFetch; });

async function screen() {
  const root = createRoot();
  await act(async () => { root.render(createElement(SignInScreen)); });
  const all = (match: (p: Record<string, unknown>, type: string) => boolean) => root.container.queryAll((n) => match(n.props as Record<string, unknown>, n.type as string)).map((n) => n.props as Record<string, never>);
  const field = (label: string) => all((p, type) => type === "Field" && p.label === label)[0] as unknown as { onChangeText(v: string): void };
  const box = () => all((p) => p.accessibilityRole === "checkbox")[0] as unknown as { accessibilityLabel: string; accessibilityState: { checked: boolean }; onClick(e: unknown): void } | undefined;
  return {
    root, box,
    error: () => all((_p, type) => type === "ErrorNote")[0]?.children as unknown as string | null,
    links: () => all((p) => p.accessibilityRole === "link") as unknown as { accessibilityLabel: string; onClick(e: unknown): void }[],
    press: async (p: { onClick(e: unknown): void } | undefined) => { await act(async () => { p!.onClick({ stopPropagation() {} }); }); },
    fill: async () => { await act(async () => { field(t("signin.email")).onChangeText(USER.email); field(t("signin.password")).onChangeText("un-mot-de-passe-fictif"); }); },
    submit: async (label: string) => { await act(async () => { (all((p, type) => type === "Button" && p.label === label)[0] as unknown as { onPress(): void }).onPress(); }); },
  };
}

test("a hosted server: the terms are shown, asked for, and sent once ticked — the account is created", async () => {
  const s = await screen();
  await s.fill();
  // Never ticked in advance.
  expect(s.box()?.accessibilityState).toEqual({ checked: false });
  await s.submit(t("signin.createBtn"));
  expect(signups).toHaveLength(0);
  expect(s.error()).toBe(t("signin.errTerms"));
  expect(useStore.getState().boot).toBe("signedOut");

  await s.press(s.box());
  expect(s.box()?.accessibilityState).toEqual({ checked: true });
  await s.submit(t("signin.createBtn"));
  expect(signups).toHaveLength(1);
  expect(signups[0]).toMatchObject({ email: USER.email, acceptTerms: true });
  expect(useStore.getState().boot).toBe("ready");
  await act(async () => { s.root.unmount(); });
});

test("the terms and the privacy policy open on the server's own pages", async () => {
  const s = await screen();
  const opened = async (label: string) => { await s.press(s.links().find((l) => l.accessibilityLabel === label)); return jest.mocked(openBrowserAsync).mock.calls.at(-1)?.[0]; };
  expect(await opened(t("signin.readTerms"))).toMatch(new RegExp(`^${ORIGIN}/cgu(\\?|$)`));
  expect(await opened(t("signin.readPrivacy"))).toMatch(new RegExp(`^${ORIGIN}/confidentialite(\\?|$)`));
  await act(async () => { s.root.unmount(); });
});

test("another server while the form is open (the QR code of « Connecter mon téléphone »): its terms are not ticked in advance", async () => {
  const s = await screen();
  await s.press(s.box());
  expect(s.box()?.accessibilityState).toEqual({ checked: true });
  await act(async () => { await useStore.getState().setServer("https://autre.example.test"); });
  // The form went back to signing in when the first server went away: « Créer un compte » again.
  if (!s.box()) await act(async () => { (s.root.container.queryAll((n) => n.props.accessibilityRole === "button")[0].props as unknown as { onClick(e: unknown): void }).onClick({ stopPropagation() {} }); });
  expect(s.box()?.accessibilityState).toEqual({ checked: false });
  await s.fill();
  await s.submit(t("signin.createBtn"));
  expect(signups).toHaveLength(0);
  await act(async () => { s.root.unmount(); });
});

test("a server of one's own (not hosted) has no terms to accept, and nothing is sent about them", async () => {
  hosted = undefined;
  await useStore.getState().refreshMe();
  const s = await screen();
  await s.fill();
  expect(s.box()).toBeUndefined();
  await s.submit(t("signin.createBtn"));
  expect(signups).toHaveLength(1);
  expect(signups[0]).not.toHaveProperty("acceptTerms");
  expect(useStore.getState().boot).toBe("ready");
  await act(async () => { s.root.unmount(); });
});

test("a forgotten password: the sign-in form opens the server's website, where a new one is set", async () => {
  const s = await screen();
  await act(async () => { (s.root.container.queryAll((n) => n.props.accessibilityRole === "button")[0].props as unknown as { onClick(e: unknown): void }).onClick({ stopPropagation() {} }); });
  await s.press(s.links().find((l) => l.accessibilityLabel === t("signin.forgot")));
  expect(jest.mocked(openBrowserAsync).mock.calls.at(-1)?.[0]).toMatch(new RegExp(`^${ORIGIN}/\\?auth=login(&|$)`));
  await act(async () => { s.root.unmount(); });
});

test("the sentence, the links and the reminder exist in every language", () => {
  for (const { id } of LANGUAGES) {
    setLocale(id);
    const texts = (["signin.acceptTerms", "signin.readTerms", "signin.readPrivacy", "signin.errTerms"] as const).map((k) => t(k));
    expect([id, new Set(texts).size]).toEqual([id, 4]);
    for (const x of texts) expect(x).not.toMatch(/[{}]|^signin\./);
  }
});
