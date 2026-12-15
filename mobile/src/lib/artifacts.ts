/** Keep the app's credentials in ApiClient. The browser only needs an expiring version link. */
export type Artifact = { token: string; title: string };
export type Page = Artifact & { botId: string; artifact?: boolean };
export type Version = { id: number; n: number; current: boolean; createdAt: number; preview: string };
export type History = { token?: string; title: string; botId: string; artifact: boolean; files: string[]; versions: Version[] };
export type Project = { format: "sklubot-react-project"; version: 1; entry: string; files: { path: string; content: string }[] };

export function validToken(token: string): boolean {
  return typeof token === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(token);
}

export function artifactsForBot(pages: Page[], botId: string): Artifact[] {
  return pages.filter(p => p.artifact === true && p.botId === botId && validToken(p.token) && typeof p.title === "string")
    .map(({ token, title }) => ({ token, title }));
}

const positive = (id: number) => Number.isSafeInteger(id) && id > 0;

/** An owner can reopen a conversation dating from before a link rotation. Use only the server's new token. */
export function artifactHistory(data: History, botId: string, original: string) {
  const token = data.token ?? original;
  if (!validToken(token) || data.botId !== botId || data.artifact !== true || typeof data.title !== "string"
    || !Array.isArray(data.files) || !Array.isArray(data.versions) || !data.versions.length
    || data.versions.some((v, i) => !positive(v.id) || !positive(v.n) || v.current !== (i === 0)
      || !Number.isFinite(v.createdAt) || (i > 0 && data.versions[i - 1].id <= v.id))) throw new Error("Invalid history");
  return { token, title: data.title, react: data.files.includes("artifact-project.json"), versions: data.versions };
}

/** Start at the configured origin. Only the server may redirect to its isolated pages host. */
export function previewUrl(origin: string, token: string, version: Version) {
  const path = /^(?:https?:\/\/[A-Za-z0-9.\[\]:-]+)?(\/p\/([A-Za-z0-9_-]{16,64})\/v\/([1-9]\d*)\/\d{9,11}\.[A-Za-z0-9_-]{32}\/)$/.exec(version.preview);
  if (!path || path[2] !== token || path[3] !== String(version.id)) throw new Error("Invalid preview");
  return origin + path[1];
}

export function readProject(response: { versionId: number; project: Project }, expected: number): Project {
  const p = response.project;
  if (response.versionId !== expected || p.format !== "sklubot-react-project" || p.version !== 1
    || !Array.isArray(p.files) || p.files.length > 20 || !p.files.some(f => f.path === p.entry)
    || new Set(p.files.map(f => f.path)).size !== p.files.length
    || p.files.some(f => typeof f.path !== "string" || typeof f.content !== "string" || f.content.length > 100_000)) {
    throw new Error("Invalid React project");
  }
  return p;
}

export function editSource(project: Project, path: string, content: string): Project {
  return { ...project, files: project.files.map(f => f.path === path ? { ...f, content } : f) };
}

export type DataScope = "personal" | "shared";
export type DataRecord = { revision: number; value: unknown };

export function dataDraft(scope: DataScope, record: DataRecord, expected?: number) {
  if (!Number.isSafeInteger(record.revision) || record.revision < 0 || record.value === undefined
    || (expected !== undefined && record.revision !== expected)) throw new Error("Invalid data revision");
  const source = record.value === null ? "" : JSON.stringify(record.value);
  return { scope, revision: record.revision, source, text: source };
}

/** A null value means deletion on the server. Never generate one from a blank or invalid edit. */
export function replacement(text: string): { value: unknown } | null {
  if (text.length > 65536) return null;
  try {
    const value = JSON.parse(text, (_key, v: unknown) => {
      if (typeof v === "number" && (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)))) throw new Error();
      return v;
    });
    if (value === null || encodeURIComponent(JSON.stringify(value)).replace(/%../g, "x").length > 65536) return null;
    return { value };
  } catch { return null; }
}
