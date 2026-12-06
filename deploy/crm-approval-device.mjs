import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const hexKey = /^[a-f0-9]{64}$/;
const pairTtl = 5 * 60_000;
const sessionTtl = 30 * 24 * 60 * 60_000;
const limit = 32;

const browserScript = `
const status = document.querySelector("p");
const code = location.hash.slice(1);
history.replaceState(null, "", location.pathname + location.search);
if (/^[a-f0-9]{64}$/.test(code)) {
  fetch(location.pathname + "?mode=link", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: {"Content-Type": "application/json"}, body: JSON.stringify({code}),
  }).then(response => {
    status.textContent = response.ok
      ? "Session reliée. Retourne dans Sklubot pour consulter et valider les demandes."
      : response.status === 401
        ? "Ouvre ce lien dans le profil du navigateur où ta session CRM est déjà active."
        : "Le lien a expiré ou la session CRM ne correspond pas au compte propriétaire. Reviens dans Sklubot.";
  }).catch(() => { status.textContent = "Le CRM est indisponible. Réessaie depuis Sklubot."; });
} else { status.textContent = "Ouvre cette page depuis Sklubot pour associer ta session CRM."; }
`;

const scriptHash = createHash("sha256").update(browserScript).digest("base64");
const linkHtml = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Session CRM pour Sklubot</title></head><body><main><h1>Session CRM pour Sklubot</h1><p role="status">Vérification de la session existante…</p></main><script>${browserScript}</script></body></html>`;

const cookieShape = /^sklubs_local_session=[a-f0-9]{64}$/;

/** Paired sessions survive a restart only when a state file is given. The file is sealed with a key derived from the device secret. */
function sealedStore(secret, statePath) {
  if (!statePath) return { load: () => [], save: () => undefined };
  const key = Buffer.from(hkdfSync("sha256", Buffer.from(secret, "hex"), Buffer.alloc(0), "sklubot-crm-paired-sessions", 32));
  return {
    load() {
      try {
        const raw = readFileSync(statePath);
        const opened = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
        opened.setAuthTag(raw.subarray(12, 28));
        const entries = JSON.parse(Buffer.concat([opened.update(raw.subarray(28)), opened.final()]).toString("utf8"));
        const now = Date.now();
        return Array.isArray(entries) ? entries.filter(entry => Array.isArray(entry) && /^(?:owner|charley):[a-f0-9]{64}$/.test(entry[0]) &&
          cookieShape.test(entry[1]?.cookie ?? "") && Number.isSafeInteger(entry[1].expires) &&
          entry[1].expires > now && entry[1].expires <= now + sessionTtl).slice(0, limit) : [];
      } catch { return []; }
    },
    save(paired) {
      try {
        const iv = randomBytes(12);
        const sealed = createCipheriv("aes-256-gcm", key, iv);
        const body = Buffer.concat([sealed.update(JSON.stringify([...paired])), sealed.final()]);
        writeFileSync(statePath + ".tmp", Buffer.concat([iv, sealed.getAuthTag(), body]), { mode: 0o600 });
        renameSync(statePath + ".tmp", statePath);
      } catch { /* The pairing still works until the next restart. */ }
    },
  };
}

export function createDeviceSessions(secret, statePath) {
  if (!hexKey.test(secret ?? "")) return null;
  const store = sealedStore(secret, statePath);
  const pending = new Map();
  const paired = new Map(store.load());
  const prune = (entries, now) => {
    for (const [key, record] of entries) if (record.expires <= now) entries.delete(key);
  };
  return {
    authenticate(req) {
      const provided = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? "")?.[1];
      const binding = req.headers["x-sklubot-session-binding"];
      if (!hexKey.test(provided ?? "") || !timingSafeEqual(Buffer.from(provided), Buffer.from(secret)) ||
        typeof binding !== "string" || !hexKey.test(binding)) return null;
      const account = req.headers["x-sklubot-crm-account"] ?? "owner";
      if (account !== "owner" && account !== "charley") return null;
      return account + ":" + binding;
    },
    accountForCode(code) {
      prune(pending, Date.now());
      return pending.get(code)?.binding.split(":", 1)[0];
    },
    start(binding) {
      const now = Date.now();
      prune(pending, now);
      for (const [code, record] of pending) if (record.binding === binding) pending.delete(code);
      if (pending.size >= limit) return null;
      const code = randomBytes(32).toString("hex");
      pending.set(code, { binding, expires: now + pairTtl });
      return code;
    },
    link(code, cookie) {
      const now = Date.now();
      prune(pending, now);
      prune(paired, now);
      const record = pending.get(code);
      if (!record || (!paired.has(record.binding) && paired.size >= limit)) return false;
      pending.delete(code);
      paired.set(record.binding, { cookie, expires: now + sessionTtl });
      store.save(paired);
      return true;
    },
    get(binding) {
      prune(paired, Date.now());
      return paired.get(binding)?.cookie;
    },
    clear(binding) { if (paired.delete(binding)) store.save(paired); },
  };
}

export function showDeviceLink(res) {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; script-src 'sha256-" + scriptHash + "'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(linkHtml);
}
