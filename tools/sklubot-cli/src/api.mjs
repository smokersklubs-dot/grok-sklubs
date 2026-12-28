// Client de l'API officielle de Sklubot (/api/v1, clé par bot sk_bot_).
// Mêmes endpoints que scripts/sklubot.mjs du dépôt et docs/API-BOT.md.
export class ApiError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}

const MESSAGES = {
  unauthorized: "Clé refusée. Vérifie la clé du bot (Réglages du bot → Accès API) : elle a peut-être été révoquée.",
  scope: "Cette clé n'a pas la permission nécessaire. Crée une clé avec Lire + Écrire (+ Tâches si besoin).",
  paused: "Le bot est en pause. Relance-le dans l'application, ou avec : sklubot reprendre",
  usage_cap: "Plafond d'usage atteint côté Sklubot. Attends la remise à zéro ou relève le plafond dans l'application.",
  rate_limited: "Trop de demandes d'un coup. Attends une minute et réessaie.",
  too_long: "Message trop long pour l'API (20 000 caractères maximum). Joins le reste en fichier.",
  needs_approval: "Le bot attend ton accord dans l'application Sklubot. Personne d'autre ne peut répondre à ta place.",
};

export function frenchError(err) {
  if (err instanceof ApiError) return MESSAGES[err.code] || err.message;
  if (err?.cause?.code === "ECONNREFUSED" || /fetch failed/i.test(err?.message || ""))
    return "Impossible de joindre ton Sklubot. Vérifie l'adresse (sklubot etat) et que le serveur tourne.";
  return err?.message || String(err);
}

export function makeClient(profile) {
  const base = `${profile.url}/api`;
  async function call(method, path, body, extraHeaders = {}) {
    let res;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${profile.key}`, "content-type": "application/json", accept: "application/json", "accept-language": "fr", ...extraHeaders },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) { throw new ApiError(frenchError(e), "network", 0); }
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* pas du JSON */ }
    if (!res.ok) throw new ApiError(json?.error?.message ?? json?.error ?? `HTTP ${res.status}`, json?.code ?? json?.error?.code, res.status);
    return json;
  }
  return {
    whoami: () => call("GET", "/v1/bot"),
    send: (text, thread) => call("POST", "/v1/bot/messages", { text, thread }, { "idempotency-key": `cli-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` }),
    wait: (seq, timeout = 55) => call("GET", `/v1/bot/messages/${encodeURIComponent(seq)}/wait?timeout=${timeout}`),
    messages: (after = 0, limit = 50) => call("GET", `/v1/bot/messages?after=${after}&limit=${limit}`),
    task: (objective, maxRounds) => call("POST", "/v1/bot/tasks", { objective, maxRounds }),
    boardTasks: () => call("GET", "/v1/bot/board-tasks"),
    missions: () => call("GET", "/v1/bot/missions"),
    pause: () => call("POST", "/v1/bot/pause", {}),
    resume: () => call("POST", "/v1/bot/resume", {}),
  };
}

/** Envoie un message et attend la réponse en affichant la progression (l'API n'a pas de flux SSE :
 *  on attend par tranches et on montre le temps écoulé, comme un streaming honnête). */
export async function askAndWait(client, text, { thread, onTick, maxSeconds = 600 } = {}) {
  const sent = await client.send(text, thread);
  const start = Date.now();
  while ((Date.now() - start) / 1000 < maxSeconds) {
    const state = await client.wait(sent.seq, 55);
    if (state.status === "done" || state.status === "no_reply") return { ...state, seq: sent.seq, seconds: (Date.now() - start) / 1000 };
    if (state.status === "needs_approval") throw new ApiError(MESSAGES.needs_approval, "needs_approval", 409);
    if (state.status === "paused") throw new ApiError(MESSAGES.paused, "paused", 409);
    onTick?.(Math.round((Date.now() - start) / 1000));
  }
  throw new ApiError("Le bot travaille encore après 10 minutes. Retrouve sa réponse dans l'application ou avec : sklubot messages", "timeout", 0);
}
