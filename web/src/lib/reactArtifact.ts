import { askConfirm } from "./ask.ts";
/** Source projects stay in the editor; this module never evaluates generated code. */
export interface ReactArtifactProject {
  format: "sklubot-react-project";
  version: 1;
  entry: string;
  files: { path: string; content: string }[];
}
export interface ArtifactDiagnostic { file?: string; line?: number; column?: number; message: string }

export function isReactArtifactProject(value: unknown): value is ReactArtifactProject {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<ReactArtifactProject>;
  return p.format === "sklubot-react-project" && p.version === 1 && typeof p.entry === "string" &&
    Array.isArray(p.files) && p.files.length > 0 && p.files.every((f) => !!f && typeof f.path === "string" && typeof f.content === "string") &&
    p.files.some((f) => f.path === p.entry) && new Set(p.files.map((f) => f.path)).size === p.files.length;
}

export function sourceChanged(project: ReactArtifactProject, original: ReactArtifactProject): boolean {
  return project.entry !== original.entry || project.files.length !== original.files.length ||
    project.files.some((f, i) => f.path !== original.files[i]?.path || f.content !== original.files[i]?.content);
}

export function sourceDiagnostics(details: unknown): ArtifactDiagnostic[] {
  if (!details || typeof details !== "object" || !("diagnostics" in details) || !Array.isArray(details.diagnostics)) return [];
  return details.diagnostics.slice(0, 20).flatMap((d: unknown) => {
    if (!d || typeof d !== "object" || !("message" in d) || typeof d.message !== "string") return [];
    const item = d as Record<string, unknown>;
    return [{ message: item.message as string, ...(typeof item.file === "string" ? { file: item.file } : {}),
      ...(Number.isSafeInteger(item.line) && Number(item.line) > 0 ? { line: Number(item.line) } : {}),
      ...(Number.isSafeInteger(item.column) && Number(item.column) >= 0 ? { column: Number(item.column) } : {}) }];
  });
}

/**
 * The dock asks before closing an editor. A newer registration cannot be removed by an older cleanup.
 * Audit 8: the question is the app's own (AskDialog), which answers later, so leaving works in two steps: a guard says
 * which question to ask (null: nothing to lose), the action is refused for now and the question shown; on « yes » the
 * guard is released once and the action is run again by `retry`, which then goes through.
 */
export interface ArtifactChangeGuard { ask: () => string | null; release: () => void }
const guards = new Map<string, ArtifactChangeGuard>();
export function registerArtifactChangeGuard(token: string, guard: ArtifactChangeGuard): () => void {
  guards.set(token, guard);
  return () => { if (guards.get(token) === guard) guards.delete(token); };
}
function confirmThen(list: ArtifactChangeGuard[], retry?: () => void): boolean {
  const asking = list.map((g) => ({ g, question: g.ask() })).filter((x) => x.question !== null);
  if (!asking.length) return true;
  void askConfirm(asking[0].question!, { danger: true }).then((ok) => {
    if (!ok) return;
    for (const { g } of asking) g.release();
    retry?.();
  });
  return false;
}
/** True when the editor `token` can be left now; otherwise asks, and runs `retry` once the person agreed. */
export function mayLeaveArtifact(token: string, retry?: () => void): boolean { const g = guards.get(token); return g ? confirmThen([g], retry) : true; }
/** A file selection in Créations would unmount the source editor. Use the same confirmation as the dock. */
export function leaveArtifactFile(token: string | null | undefined, select: () => void): void {
  const change = () => { if (!token || mayLeaveArtifact(token, change)) select(); };
  change();
}
/** Changing bot/view unmounts the entire dock, including inactive source tabs. */
export function mayLeaveAllArtifacts(retry?: () => void): boolean { return confirmThen([...guards.values()], retry); }
