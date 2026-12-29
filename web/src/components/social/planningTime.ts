/** Scheduling uses instants on the server. An IANA wall-clock value is accepted only if it maps to exactly one
 * instant: a skipped DST time, or a repeated hour without a choice of offset, is not silently shifted. */
const pad = (n: number) => String(n).padStart(2, "0");
const known = ["UTC", "Europe/Paris", "Asia/Shanghai", "America/Toronto", "America/New_York", "Europe/London", "Asia/Tokyo", "Asia/Kolkata"];
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export function planningZones(current = deviceZone()): string[] {
  const all = (Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return [...new Set([current, ...known, ...all])];
}
function formatter(zone: string) {
  return new Intl.DateTimeFormat("en-US-u-nu-latn", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
}
function wallParts(format: Intl.DateTimeFormat, at: number) {
  const v = Object.fromEntries(format.formatToParts(new Date(at)).map(p => [p.type, Number(p.value)]));
  return { y: v.year, m: v.month, d: v.day, h: v.hour, min: v.minute, sec: v.second };
}
function stamp(v: ReturnType<typeof wallParts>) { return `${String(v.y).padStart(4, "0")}-${pad(v.m)}-${pad(v.d)}T${pad(v.h)}:${pad(v.min)}`; }
export function isoToZonedTime(iso: string | null, zone: string): string {
  if (!iso) return "";
  try { return stamp(wallParts(formatter(zone), Date.parse(iso))); } catch { return ""; }
}
export function zonedTimeToIso(value: string, zone: string): { kind: "ok"; iso: string | null } | { kind: "invalid" | "ambiguous" } {
  if (!value) return { kind: "ok", iso: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return { kind: "invalid" };
  const [y, month, day, h, min] = m.slice(1).map(Number);
  if (y < 1970 || y > 9999) return { kind: "invalid" };
  const wanted = Date.UTC(y, month - 1, day, h, min);
  if (!Number.isFinite(wanted) || new Date(wanted).toISOString().slice(0, 16) !== value) return { kind: "invalid" };
  try {
    const fmt = formatter(zone), offsets = new Set<number>();
    // Every offset in force around the requested date, including before and after a discontinuity.
    for (let delta = -36; delta <= 36; delta += 6) {
      const sample = wanted + delta * 3600000, w = wallParts(fmt, sample);
      offsets.add(Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.sec) - sample);
    }
    const candidates = [...offsets].map(offset => wanted - offset).filter(at => stamp(wallParts(fmt, at)) === value);
    if (candidates.length > 1) return { kind: "ambiguous" };
    if (!candidates.length) return { kind: "invalid" };
    return { kind: "ok", iso: new Date(candidates[0]).toISOString() };
  } catch { return { kind: "invalid" }; }
}
