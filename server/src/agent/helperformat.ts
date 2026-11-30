import { q } from "../db.js";

/**
 * HERMES sweep, line 161 « Résultat d'une aide au format imposé » (our own code): helper_start may impose the shape of the
 * helper's report — a list of field names ("Prix", "Lien", "Délai"). The helper is told to end with one line per field
 * ("Prix: …"); when it reports, the report is checked: every field must be there with a value, else a note
 * "[Incomplete report: missing …]" is added for the bot that started it (the report itself is never thrown away or
 * rewritten). The fields are kept per helper (table at module load, the house pattern); a queued request keeps them by
 * its queue row until the helper starts (askrules.ts startQueuedHelpers).
 */
q.run("CREATE TABLE IF NOT EXISTS helper_formats (helper_id TEXT PRIMARY KEY, fields TEXT NOT NULL, created_at INTEGER NOT NULL)");
q.run("CREATE TABLE IF NOT EXISTS helper_queue_formats (queue_id INTEGER PRIMARY KEY, fields TEXT NOT NULL)");

export const FORMAT_MAX_FIELDS = 12;
export const FORMAT_FIELD_CHARS = 40;

/** The tool's `format` property (helper_start). */
export const HELPER_FORMAT_PROP = {
  type: "array", items: { type: "string" },
  description: `Optional: the fields the helper's report must contain (1 to ${FORMAT_MAX_FIELDS} short names, e.g. ["Price", "Link", "Delivery time"]). The report is checked: a missing field is flagged as incomplete.`,
};

const clean = (v: string) => v.replace(/[\u0000-\u001f:]+/g, " ").replace(/\s+/g, " ").trim();
const fold = (v: string) => v.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** null: no format asked; an error the bot can fix; or the clean field names. */
export function parseHelperFormat(raw: unknown): { fields: string[] } | { error: string } | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || !raw.length) return { error: `format must be a list of 1 to ${FORMAT_MAX_FIELDS} field names.` };
  if (raw.length > FORMAT_MAX_FIELDS) return { error: `format has ${FORMAT_MAX_FIELDS} fields at most.` };
  const fields: string[] = [];
  for (const v of raw) {
    const f = typeof v === "string" ? clean(v) : "";
    if (!f) return { error: "Each format field needs a name." };
    if (f.length > FORMAT_FIELD_CHARS) return { error: `A format field name has ${FORMAT_FIELD_CHARS} characters at most: “${f.slice(0, 50)}”.` };
    if (fields.some((x) => fold(x) === fold(f))) return { error: `The format field “${f}” is given twice.` };
    fields.push(f);
  }
  return { fields };
}

/** The lines added to the helper's goal. */
export const formatInstruction = (fields: string[]) =>
  `[Imposed report format: end your report with exactly these lines, each with its value (write "unknown" when you could not find it):\n${fields.map((f) => `${f}: …`).join("\n")}]`;

export function rememberHelperFormat(helperId: string, fields: string[]) {
  q.run("INSERT INTO helper_formats (helper_id, fields, created_at) VALUES (?, ?, ?) ON CONFLICT(helper_id) DO UPDATE SET fields = excluded.fields", helperId, JSON.stringify(fields), Date.now());
}
/** A request that waits in the helper queue: its format stays with its queue row (the newest one of this parent). */
export function rememberQueuedFormat(parentId: string, fields: string[]) {
  const id = q.get<{ id: number }>("SELECT MAX(id) AS id FROM helper_queue WHERE parent_id = ?", parentId)?.id;
  if (id) q.run("INSERT OR REPLACE INTO helper_queue_formats (queue_id, fields) VALUES (?, ?)", id, JSON.stringify(fields));
}
/** The queued request started as this helper (askrules.ts). */
export function moveQueuedFormat(queueId: number, helperId: string) {
  const r = q.get<{ fields: string }>("SELECT fields FROM helper_queue_formats WHERE queue_id = ?", queueId);
  if (!r) return;
  q.run("DELETE FROM helper_queue_formats WHERE queue_id = ?", queueId);
  rememberHelperFormat(helperId, JSON.parse(r.fields));
}

function fieldsOf(helperId: string): string[] {
  const r = q.get<{ fields: string }>("SELECT fields FROM helper_formats WHERE helper_id = ?", helperId);
  try { return r ? (JSON.parse(r.fields) as string[]) : []; } catch { return []; }
}

/** The fields of the format that the report lacks (no "Field:" line, or one with nothing after it). */
export function missingFields(fields: string[], report: string): string[] {
  const lines = report.split(/\r?\n/).map((l) => l.replace(/^[\s>*•-]+/, "").replace(/\*\*/g, ""));
  return fields.filter((f) => {
    const key = fold(f);
    const line = lines.find((l) => { const i = l.indexOf(":"); return i > 0 && fold(l.slice(0, i).trim()) === key; });
    return !line || !line.slice(line.indexOf(":") + 1).trim().replace(/^…$/, "");
  });
}

/** The helper's report as it goes to the bot that started it: as is, plus a note when the imposed format is not met. */
export function checkHelperReport(helperId: string, report: string): string {
  const fields = fieldsOf(helperId);
  if (!fields.length) return report;
  const missing = missingFields(fields, report);
  return missing.length ? `${report}\n\n[Incomplete report: missing ${missing.join(", ")}]` : report;
}
