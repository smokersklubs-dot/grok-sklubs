import { apiConnectors } from "../apiconnectors.js";
import { actionKind, normalize, QUOTE_ARG, type ActionKind, type UserWords } from "./grounding.js";

/**
 * What a call to an API connector (apiconnectors.ts, `api_send`) does, read from its method and its path, so that the
 * floor, the owner's words and the card treat it like the same action of a connected app:
 *
 *   DELETE                                  → a deletion
 *   POST  /payments, /customers/42/pay      → a payment ("Payments always ask."); /messages/send → a message;
 *         /media_publish → a publication; /events → an appointment; anything else creates something
 *   PUT, PATCH                              → a change, unless the path itself pays, deletes, publishes or sends
 *
 * The path is the one the server will call: nothing here is taken from what the model says about its own call. A connector
 * whose own address ends with a payment (…/v1/payments) only makes payments. When the path does not tell, it is a creation
 * or a change — which a Careful or Balanced bot asks for, unless the owner's words cover it (grounding.ts).
 */
const wordsOf = (path: string) =>
  path.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
const SAID_BY_PATH = new Set<ActionKind>(["pay", "delete", "draft", "send", "post", "calendar", "publish"]);
/** Moving money, as payment APIs name it, beyond the words of a payment (grounding.ts actionKind). */
const MONEY = /(^|_)(transfers?|withdraw(als?)?)(_|$)/;
const pays = (words: string) => MONEY.test(words) || actionKind(words) === "pay";
/** What the connector's address ends with, its version left out: https://bank.example/payments/v2 → payments. */
function addressWords(userId: string | undefined, input: Record<string, unknown>): string {
  const base = userId ? apiConnectors.byName(userId, String(input.connector ?? ""))?.baseUrl : "";
  return base ? wordsOf(new URL(base).pathname.split("/").filter((s) => s && !/^v?\d+(\.\d+)*$/i.test(s)).at(-1) ?? "") : "";
}

/** The name the grounding and the floor reason about (authorize.ts actionName). `userId`: whose connectors these are. */
export function apiAction(input: Record<string, unknown>, userId?: string): string {
  const method = String(input.method ?? "").toUpperCase();
  if (method === "DELETE") return "api_delete";
  const words = wordsOf(String(input.path ?? "").split("?")[0]), address = addressWords(userId, input);
  if (pays(address)) return `api_payment_${address}`;
  const kind = pays(words) ? "pay" : actionKind(words);
  const edit = method === "PUT" || method === "PATCH";
  if (kind === "pay") return `api_payment_${words}`;
  // PUT /messages/3 corrects a message that exists; POST /messages/3/send sends it.
  if (SAID_BY_PATH.has(kind) && (!edit || kind === "delete" || kind === "publish" || /(^|_)(send|resend|reply|forward)(_|$)/.test(words))) return `api_${words}`;
  return edit ? "api_update" : "api_create";
}

const snake = (k: string) => k.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^a-zA-Z0-9]+/g, "_").toLowerCase();
/** Keys that say an app's message answers another one: here they would only be the model's word for it. */
const NOT_OURS = new Set([QUOTE_ARG, "reply_to_id", "thread_ts"]);

/**
 * What the call carries, laid flat: the fields of its body and its query, nested ones included, and the ids in its path.
 * The same shape as an app action's arguments, so that recipients, amounts and names are found where they are. A number
 * or an id keeps the names of what it is in (beneficiary: { account_id } → beneficiary_account_id): alone, it says nothing.
 */
export function apiArgs(input: Record<string, unknown>): Record<string, unknown> {
  const found = new Map<string, unknown[]>();
  const add = (key: string, v: unknown, depth: number, within = ""): void => {
    if (v === undefined || v === null || depth > 5) return;
    if (Array.isArray(v)) for (const x of v) add(key, x, depth + 1, within);
    else if (typeof v === "object") for (const [k, x] of Object.entries(v)) add(snake(k), x, depth + 1, depth ? `${within}${key}_` : "");
    else if (!NOT_OURS.has(key)) {
      const name = /(?:^|_)(?:ids?|number|num|no)$/.test(key) ? within + key : key, list = found.get(name);
      if (list) list.push(v); else found.set(name, [v]);
    }
  };
  let body = input.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { /* plain text, or a form */ } }
  add("body", body, 0);
  add("query", input.query, 0);
  for (const [k, v] of new URLSearchParams(String(input.path ?? "").split("?")[1] ?? "")) add(snake(k), v, 0);
  add("path_ids", String(input.path ?? "").split("?")[0].split("/").filter((s) => /\d/.test(s) && !/^v\d+$/i.test(s)), 0);
  const out: Record<string, unknown> = {};
  for (const [k, list] of found) out[k] = list.length === 1 ? list[0] : list.every((x) => typeof x === "number") ? Math.max(...(list as number[])) : list;
  if (QUOTE_ARG in input) out[QUOTE_ARG] = input[QUOTE_ARG];
  return out;
}

/** Whether every value a call carries is in the owner's own words (the only change that passes after outside content). */
export function allSaid(args: Record<string, unknown>, words: UserWords[]): boolean {
  const all = ` ${normalize(words.map((w) => w.text).join(" \n "))} `;
  const values = Object.entries(args).filter(([k]) => k !== QUOTE_ARG).flatMap(([, v]) => (Array.isArray(v) ? v : [v]));
  return values.length > 0 && values.every((v) => { const n = typeof v === "string" || typeof v === "number" ? normalize(String(v)) : ""; return !!n && all.includes(` ${n} `); });
}

/** The body as the card and the reviewer show it. */
export function apiBody(input: Record<string, unknown>): string {
  const b = input.body, query = input.query;
  const text = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 1).replace(/\n\s*/g, " "));
  return [query && typeof query === "object" ? `query: ${text(query)}` : "", b === undefined || b === null || b === "" ? "" : `body: ${text(b)}`].filter(Boolean).join("\n");
}
