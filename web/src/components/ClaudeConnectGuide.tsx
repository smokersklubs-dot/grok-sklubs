/**
 * « Piloter mes bots depuis Claude Code », the steps on the person's own computer, as plain as they can honestly be:
 *  1. open a terminal (how, for the detected system);
 *  2. paste ONE command, copied with one button (lib/teamClaudeSetup.ts: `claude mcp add --scope user --transport http
 *     sklubot-team <url> --header "Authorization: Bearer …"`, the form documented at https://code.claude.com/docs/en/mcp,
 *     docs/API-BOT.md);
 *  3. paste the token when the terminal asks for it. It is asked at a hidden prompt on purpose: put in the command
 *     itself, it would be saved in the shell's history file. Claude Code's documented `--header` option is the only way
 *     the repository documents to give it, so this step stays;
 *  4. ask Claude Code something, and « Tester la connexion »: the server notes the first call of this access
 *     (teammcp.ts last_used_at), which the page watches.
 * A troubleshooting card answers the usual failures. The token itself is shown only once, by the parent.
 */
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useT, type Key } from "../i18n";
import { visitorOs } from "../lib/platform";
import { teamClaudeSetup } from "../lib/teamClaudeSetup";
import { Icon, Spinner } from "./Icon";
import "../styles/relaylink.css";

type Shell = "windows" | "bash";
type Os = "windows" | "mac" | "linux";
const OPEN_TERMINAL: Record<Os, Key> = { windows: "claudeGuide.terminal.windows", mac: "claudeGuide.terminal.mac", linux: "claudeGuide.terminal.linux" };
const TEST_FOR_MS = 120_000;

/** "connected" once this access has been used by Claude Code after (or just before) the test started. */
export function usedSince(lastUsedAt: number | null, before: number | null, startedAt: number): boolean {
  if (!lastUsedAt) return false;
  if (before === null || lastUsedAt !== before) return true;
  // The server notes a use at most once a minute: a use in the last two minutes counts too.
  return lastUsedAt >= startedAt - TEST_FOR_MS;
}

export function ClaudeConnectGuide({ secret, onCopy, lastUsedAt }: { secret: string; onCopy: (v: string) => void; lastUsedAt: number | null }) {
  const t = useT();
  const detected = visitorOs();
  const [os, setOs] = useState<Os>(detected === "windows" || detected === "mac" || detected === "linux" ? detected : "windows");
  const shell: Shell = os === "windows" ? "windows" : "bash";
  let command = "";
  try { command = teamClaudeSetup(location.origin, shell); } catch { /* insecure origin: the parent says so */ }
  return (
    <div className="claude-guide">
      <h4>{t("claudeAccess.connectComputer")}</h4>
      <p className="muted small">
        {t("claudeGuide.detected", { os: t(`claudeGuide.os.${os}` as Key) })}{" "}
        <select className="input" aria-label={t("claudeAccess.shell")} value={os} onChange={(e) => setOs(e.target.value as Os)}>
          <option value="windows">Windows</option>
          <option value="mac">macOS</option>
          <option value="linux">Linux</option>
        </select>
      </p>
      <ol className="relay-steps claude-steps">
        <li>{t(OPEN_TERMINAL[os])}</li>
        <li>
          {t("claudeGuide.paste")}
          <pre className="claude-command">{command}</pre>
          <button type="button" className="btn btn-primary btn-small" disabled={!command} onClick={() => onCopy(command)}><Icon name="copy" size={13} /> {t("claudeAccess.copyCommand")}</button>
        </li>
        <li>
          {secret ? t("claudeGuide.token") : t("claudeGuide.tokenGone")}
          {secret && <div><button type="button" className="btn btn-small" onClick={() => onCopy(secret)}><Icon name="key" size={13} /> {t("claudeAccess.copySklubotToken")}</button></div>}
        </li>
        <li>{t("claudeGuide.ask")}</li>
      </ol>
      <ConnectionTest lastUsedAt={lastUsedAt} />
      <ClaudeTroubleshoot />
    </div>
  );
}

/** « Tester la connexion »: watches GET /team-mcp for the first call of this access, for two minutes. */
function ConnectionTest({ lastUsedAt }: { lastUsedAt: number | null }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "waiting" | "ok" | "none">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const start = () => {
    const startedAt = Date.now();
    const before = lastUsedAt;
    setState("waiting");
    const poll = async () => {
      try {
        const r = await api<{ grant: { lastUsedAt: number | null } | null }>("GET", "/team-mcp");
        if (r.grant && usedSince(r.grant.lastUsedAt, before, startedAt)) return setState("ok");
      } catch { /* keep trying until the end */ }
      if (Date.now() - startedAt > TEST_FOR_MS) return setState("none");
      timer.current = window.setTimeout(() => void poll(), 3000);
    };
    void poll();
  };
  return (
    <div className="claude-test">
      <button type="button" className="btn btn-small" disabled={state === "waiting"} onClick={start}>
        {state === "waiting" ? <><Spinner size={13} /> {t("claudeGuide.testing")}</> : t("claudeGuide.test")}
      </button>
      {state === "ok" && <p className="relay-linked" role="status"><Icon name="check" size={14} /> {t("claudeGuide.testOk")}</p>}
      {state === "none" && <div className="relay-outcome" role="alert"><Icon name="alert" size={16} /><span>{t("claudeGuide.testNone")}</span></div>}
    </div>
  );
}

const PROBLEMS: [Key, Key][] = [
  ["claudeGuide.p.notFound", "claudeGuide.f.notFound"],
  ["claudeGuide.p.badToken", "claudeGuide.f.badToken"],
  ["claudeGuide.p.exists", "claudeGuide.f.exists"],
  ["claudeGuide.p.lost", "claudeGuide.f.lost"],
  ["claudeGuide.p.silent", "claudeGuide.f.silent"],
];

/** `text between backticks` shown as code. */
const withCode = (s: string) => s.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));

/** The usual failures, each with what to do. */
export function ClaudeTroubleshoot() {
  const t = useT();
  return (
    <details className="relay-fallback claude-help">
      <summary>{t("claudeGuide.help")}</summary>
      <dl className="claude-problems">
        {PROBLEMS.map(([p, f]) => (
          <div key={p}><dt>{t(p)}</dt><dd>{withCode(t(f))}</dd></div>
        ))}
      </dl>
    </details>
  );
}
