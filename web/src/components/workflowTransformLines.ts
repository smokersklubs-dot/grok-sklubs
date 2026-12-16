/** « nom=fonction:/champ[:réglage] » ↔ the `fields` object of the `transform` block. One line per computed field. */
type Spec = Record<string, unknown>;
const NUM = new Set(["add", "sub", "mul", "div"]);
const operand = (s: string): Spec => (s.startsWith("/") ? { path: s } : { value: s });
const literal = (s: string): string | number => (s.trim() !== "" && String(Number(s)) === s ? Number(s) : s);

export function fromTransformLines(text: string): Record<string, Spec> {
  const out: Record<string, Spec> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim(); if (!line) continue;
    const eq = line.indexOf("="); if (eq < 1) continue;
    const name = line.slice(0, eq).trim(); const rest = line.slice(eq + 1);
    const c1 = rest.indexOf(":");
    const fn = (c1 < 0 ? rest : rest.slice(0, c1)).trim(); const tail = c1 < 0 ? "" : rest.slice(c1 + 1);
    if (fn === "concat") { out[name] = { fn, parts: tail.split("|").map((p) => (p.startsWith("/") ? { path: p.trim() } : p)) }; continue; }
    const c2 = tail.indexOf(":");
    const src = (c2 < 0 ? tail : tail.slice(0, c2)).trim(); const arg = c2 < 0 ? "" : tail.slice(c2 + 1);
    const spec: Spec = { fn, ...operand(src) };
    if (NUM.has(fn) && arg) { if (arg.startsWith("/")) spec.byPath = arg.trim(); else spec.by = literal(arg.trim()); }
    else if (fn === "addDays" && arg) spec.by = Number(arg);
    else if (fn === "round" && arg) spec.digits = Number(arg);
    else if (fn === "date" && arg) spec.format = arg.trim();
    else if (fn === "replace") { const [find = "", ...w] = arg.split("|"); spec.find = find; spec.with = w.join("|"); }
    else if (fn === "substring") { const [a = "0", b] = arg.split("|"); spec.start = Number(a); if (b !== undefined && b !== "") spec.end = Number(b); }
    out[name] = spec;
  }
  return out;
}

export function toTransformLines(fields: unknown): string {
  if (!fields || typeof fields !== "object") return "";
  return Object.entries(fields as Record<string, Spec>).map(([name, s]) => {
    const fn = String(s.fn ?? "");
    if (fn === "concat") return `${name}=concat:${((s.parts as unknown[]) ?? []).map((p) => (p && typeof p === "object" ? String((p as Spec).path) : String(p))).join("|")}`;
    const src = s.path !== undefined ? String(s.path) : String(s.value ?? "");
    let arg = "";
    if (s.byPath !== undefined) arg = String(s.byPath); else if (s.by !== undefined) arg = String(s.by);
    else if (s.digits !== undefined) arg = String(s.digits); else if (s.format !== undefined) arg = String(s.format);
    else if (fn === "replace") arg = `${s.find ?? ""}|${s.with ?? ""}`;
    else if (fn === "substring") arg = `${s.start ?? 0}${s.end !== undefined ? "|" + s.end : ""}`;
    return `${name}=${fn}:${src}${arg ? ":" + arg : ""}`;
  }).join("\n");
}
