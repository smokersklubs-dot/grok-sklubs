import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Erreurs en français (28/12/2026): a refusal reads in the language of the screen it appears on.
// The app sends X-Sklubot-Locale on every request; it wins over the account language and the
// browser's, so inscription/connexion errors are French on a French screen even in an English
// browser. No refusal may bypass translation as a literal c.json({ error: "…" }) answer again,
// and every refusal wording (fail(), refusalText(), refusalVars()) has a French translation.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-erreurs-fr-"));
process.env.SESSION_SECRET = "erreurs-fr-test-secret-0123456789abcdef";
process.env.NO_SCHEDULER = "1";
process.env.PUBLIC_URL = "https://sklubot.example";
process.env.TRUST_PROXY = "1";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "SMTP_HOST", "OPEN_SIGNUP"]) delete process.env[k];

const { callerLocale, refusalText, refusalVars, LOCALE_HEADER } = await import("../src/apierrors.js");
const { trPlain } = await import("../src/i18n.js");

/** A Hono context reduced to what callerLocale reads: headers and the signed-in user. */
const ctx = (headers: Record<string, string> = {}, user?: { locale: string }) =>
  ({
    req: { header: (name: string) => headers[name.toLowerCase()] },
    get: (key: string) => (key === "user" ? user : undefined),
  }) as never;

test("the screen's language wins: header, then account, then browser", () => {
  assert.equal(LOCALE_HEADER, "x-sklubot-locale");
  // French screen, English browser, no account yet (inscription/connexion).
  assert.equal(callerLocale(ctx({ "x-sklubot-locale": "fr", "accept-language": "en-US,en;q=0.9" })), "fr");
  // The screen also wins over a stale account language.
  assert.equal(callerLocale(ctx({ "x-sklubot-locale": "zh" }, { locale: "fr" })), "zh");
  // No header (an API client): account, then Accept-Language, then English.
  assert.equal(callerLocale(ctx({ "accept-language": "en" }, { locale: "fr" })), "fr");
  assert.equal(callerLocale(ctx({ "accept-language": "fr-CA,fr;q=0.9,en;q=0.8" })), "fr");
  assert.equal(callerLocale(ctx({})), "en");
  // A bogus header is ignored, never trusted.
  assert.equal(callerLocale(ctx({ "x-sklubot-locale": "klingon", "accept-language": "fr" })), "fr");
});

test("inscription/connexion refusals are French on a French screen", () => {
  const fr = ctx({ "x-sklubot-locale": "fr", "accept-language": "en-US" });
  assert.equal(refusalText(fr, "Enter a valid email address."), "Saisis une adresse e-mail valide.");
  assert.equal(refusalText(fr, "Choose a password of at least 12 characters."), "Choisis un mot de passe d’au moins 12 caractères.");
  assert.equal(refusalText(fr, "Wrong email or password."), "E-mail ou mot de passe incorrect.");
  assert.equal(refusalText(fr, "An account with this email already exists."), "Un compte existe déjà avec cet e-mail.");
  const en = ctx({ "x-sklubot-locale": "en", "accept-language": "fr" });
  assert.equal(refusalText(en, "Wrong email or password."), "Wrong email or password.");
  // Placeholders are filled in the reader's language too.
  assert.equal(
    refusalVars(fr, "Request too large ({max} MB at most).", { max: 8 }),
    "Demande trop volumineuse (8 Mo au maximum).",
  );
});

const SRC = path.join(import.meta.dirname, "..", "src");
function sources(dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(path.join(dir, e.name)) : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [path.join(dir, e.name)] : [],
  );
}

test("no refusal bypasses translation as a literal error answer", () => {
  // One-word codes stay: the client translates those by status (web/src/lib/errtext.ts).
  const codes = new Set(["Paddle", "design.err.confirm", "invalid", "unavailable"]);
  const offenders: string[] = [];
  for (const file of sources()) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/c\.json\(\{\s*error:\s*"((?:[^"\\]|\\.)*)"/g)) {
      const literal = JSON.parse(`"${m[1]}"`) as string;
      if (!codes.has(literal)) offenders.push(`${path.relative(SRC, file)}: ${literal}`);
    }
    for (const m of src.matchAll(/c\.json\(\{\s*error:\s*`/g)) offenders.push(`${path.relative(SRC, file)}: template literal`);
  }
  assert.deepEqual(offenders, []);
});

test("every refusal wording has a French translation", () => {
  const missing = new Set<string>();
  for (const file of sources()) {
    const src = readFileSync(file, "utf8");
    const patterns = [
      /\bfail\(\s*\d+\s*,\s*"((?:[^"\\]|\\.)*)"/g,
      /\brefusalText\(\s*c\s*,\s*"((?:[^"\\]|\\.)*)"/g,
      /\brefusalVars\(\s*c\s*,\s*"((?:[^"\\]|\\.)*)"/g,
    ];
    for (const re of patterns)
      for (const m of src.matchAll(re)) {
        const english = JSON.parse(`"${m[1]}"`) as string;
        if (english === "…") continue; // a placeholder wording, never shown alone
        if (trPlain("fr", english) === english) missing.add(english);
      }
  }
  assert.deepEqual([...missing].sort(), []);
});

const { api } = await import("../src/routes.js");
let ip = 0;
async function call(method: string, url: string, headers: Record<string, string>, body?: unknown) {
  const res = await api.request(url, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${++ip}`, origin: "https://sklubot.example", host: "sklubot.example", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as { error?: string } | null };
}

test("real parcours: inscription/connexion errors in French on a French screen, English browser", async () => {
  const screen = { "x-sklubot-locale": "fr", "accept-language": "en-US,en;q=0.9" };
  const badEmail = await call("POST", "/auth/signup", screen, { email: "pas-une-adresse", password: "motdepasse-1" });
  assert.equal(badEmail.status, 400);
  assert.equal(badEmail.json?.error, "Saisis une adresse e-mail valide.");
  const shortPw = await call("POST", "/auth/signup", screen, { email: "bernard@example.test", password: "court" });
  assert.equal(shortPw.json?.error, "Choisis un mot de passe d’au moins 12 caractères.");
  const wrongLogin = await call("POST", "/auth/login", screen, { email: "bernard@example.test", password: "mauvais-mot-de-passe" });
  assert.equal(wrongLogin.status, 401);
  assert.equal(wrongLogin.json?.error, "E-mail ou mot de passe incorrect.");
  // Same screen in English: English, even with a French browser.
  const enScreen = { "x-sklubot-locale": "en", "accept-language": "fr-FR,fr;q=0.9" };
  const enLogin = await call("POST", "/auth/login", enScreen, { email: "bernard@example.test", password: "mauvais-mot-de-passe" });
  assert.equal(enLogin.json?.error, "Wrong email or password.");
  // A converted literal refusal (invitation) follows the screen too.
  const invite = await call("GET", "/invites/jeton-inconnu", screen);
  assert.equal(invite.status, 404);
  assert.match(invite.json?.error ?? "", /invitation/i);
  assert.notEqual(invite.json?.error, "This invitation has expired or was already used. Ask for a new one.");
});
