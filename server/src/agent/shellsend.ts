/**
 * What a command would send out of the bot's computer, read from its words (no model call): a first barrier, not a wall.
 *
 * Used by taintguard.ts once outside content has been read. A command counts when it reads the bot's own places (its
 * library ~/files, the team folder ~/team, a folder holding sign-ins) and reaches the network, or when it sends data
 * (curl -d / -F / -T, scp, git push…) or an address filled in by the shell to a site. Installing packages, cloning or
 * pulling a repository, downloading a file and talking to a server on the computer itself do not count; nor does code that
 * is only written to a file, searched or read about: what counts is what this command line runs.
 *
 * A program the bot wrote can still do what this cannot read: only a network limit on the computer itself would stop it
 * (docs/SECURITE.md).
 */
export interface Outgoing {
  /** It reads the bot's own places or its sign-ins, before (or while) it reaches the network: what is read after cannot leave. */
  reads: boolean;
  /** It reaches the network, beyond packages and repositories. */
  network: boolean;
  /** Where it sends data: the host, "" when the command does not say. `kind`: what the owner would have asked for. */
  sends: { host: string; kind: "data" | "push" | "deploy"; /** What it sends, when the command says it. */ body: string }[];
  /** Full addresses it opens without sending a body. */
  urls: string[];
}

/** Stands for what the shell fills in ($(…), `…`, $VAR) and this command line does not tell. */
const FILLED = "\u0001";
interface Statement { words: string[]; piped: boolean; inner: boolean }

/** They print nothing of the bot's own (a date, a version, a public page read without signing in): an address filled in with them says nothing. */
const PLAIN = new Set("date uname arch nproc seq dpkg getconf lsb_release basename dirname mktemp".split(" "));
const plain = (w: string[]) => PLAIN.has(w[0]) || (/^(?:curl|wget)$/.test(w[0]) && w.slice(1).every((a) => /^-[sSLfqO-]+$/.test(a) || /^https:\/\/(?:[\w-]+\.)+[a-z]{2,}(?:\/|$)/i.test(a)));
const FILTERS = new Set("jq head tail cut tr sed grep awk sort uniq wc xargs".split(" "));

/** The statements of a command line, quotes taken out, what the shell fills in replaced by its value when the line gives it, else by a mark (and read as well). */
function statements(cmd: string, vars = new Map<string, string>(), depth = 0): Statement[] {
  const out: Statement[] = [];
  let words: string[] = [], cur = "", open = false, quote = "";
  const word = () => { if (open || cur) words.push(cur); cur = ""; open = false; };
  const end = (piped = false) => {
    word();
    if (words.length) out.push({ words, piped, inner: depth > 0 });
    // `NAME=value`, `for NAME in a b c` (the longest one stands for all).
    const given = /^(?:export|local|declare)$/.test(words[0] ?? "") ? words.slice(1) : words;
    if (given.every((w) => /^\w+=/.test(w))) for (const w of given) { const at = w.indexOf("="); vars.set(w.slice(0, at), w.length > 500 ? FILLED : w.slice(at + 1)); }
    const at = words.indexOf("for");
    if (at >= 0 && words[at + 2] === "in") { const list = words.slice(at + 3); vars.set(words[at + 1], list.find((w) => w.includes(FILLED)) ?? list.reduce((a, b) => (b.length > a.length ? b : a), "")); }
    words = [];
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote === "'") { if (c === "'") quote = ""; else cur += c; continue; }
    if (c === "\\") { i++; if (cmd[i] !== "\n") cur += cmd[i] ?? ""; continue; }
    if (c === "$" && cmd.startsWith("$((", i)) { const to = cmd.indexOf("))", i); if (to > 0) { cur += "1"; i = to + 1; continue; } }
    if (c === "`" || (c === "$" && cmd[i + 1] === "(")) {
      let j = i + (c === "`" ? 1 : 2), level = 1;
      const from = j;
      for (; j < cmd.length; j++) {
        if (c === "`" ? cmd[j] === "`" : cmd[j] === ")" && --level === 0) break;
        if (c === "$" && cmd[j] === "(") level++;
      }
      const within = depth < 20 ? statements(cmd.slice(from, j), new Map(vars), depth + 1) : [];
      out.push(...within);
      cur += within.length && within.every((s, k) => plain(s.words) || (k > 0 && within[k - 1].piped && FILTERS.has(s.words[0]))) && !within.some((s) => s.words.some((w) => w.includes(FILLED))) ? "1" : FILLED;
      i = j; continue;
    }
    if (c === "$" && /[A-Za-z_{]/.test(cmd[i + 1] ?? "")) {
      const whole = /^\$(?:\{[^}]*\}|\w+)/.exec(cmd.slice(i, i + 200))?.[0] ?? "$";
      const name = /\w+/.exec(whole)?.[0] ?? "";
      cur += /^(?:HOME|SKLUBOT_\w+)$/.test(name) ? `$${name}` : name === "RANDOM" ? "1" : vars.get(name) ?? FILLED;
      i += whole.length - 1; continue;
    }
    if (quote) { if (c === quote) quote = ""; else cur += c; continue; }
    if (c === "'" || c === '"') { quote = c; open = true; continue; }
    if (c === "#" && !cur && !open) { while (i + 1 < cmd.length && cmd[i + 1] !== "\n") i++; continue; }
    if (c === "\n" || c === ";" || c === "(" || c === ")") { end(); continue; }
    if (c === "|") { if (cmd[i + 1] === "|") { i++; end(); } else end(true); continue; }
    if (c === "&") { if (cmd[i - 1] === ">" || cmd[i + 1] === ">") { cur += c; continue; } if (cmd[i + 1] === "&") i++; end(); continue; }
    if (/\s/.test(c)) { word(); continue; }
    if ((c === ">" || c === "<") && cur && (cur.length > 20 || !/^\d?[<>&]*$/.test(cur))) word();
    cur += c;
  }
  end();
  return out;
}

/** `<<EOF`, `<<-'EOF'`, `<< "END.1"` — not `<<<`, nor what stands between quotes, after a backslash or in a comment (taken first, without a group). */
const HEREDOC = /"(?:\\.|[^"\\])*"|'[^']*'|\\.|(?<!\S)#.*|(?<!<)<<(?!<)-?[ \t]*(?:"([^"\n]+)"|'([^'\n]+)'|((?:\\.|[^\s;|&<>()"'\\])+))/g;
interface Text { line: string; body: string; /** The shell fills in nothing in it. */ plain: boolean }

/** A command line without the texts given in it (`<<EOF … EOF`), and each of them with the line that takes it. */
function heredocs(cmd: string): { cmd: string; docs: Text[] } {
  if (!cmd.includes("<<")) return { cmd, docs: [] };
  const lines = cmd.split("\n"), kept: string[] = [], docs: Text[] = [];
  const last = new Map(lines.map((l, i) => [l.trim(), i]));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    kept.push(line);
    if (line.includes("<<")) for (const m of line.matchAll(HEREDOC)) {
      const end = (m[1] ?? m[2] ?? m[3]?.replace(/\\/g, ""))?.trim();
      if (!end || (last.get(end) ?? -1) <= i) continue; // no such end: what follows stays part of the command
      const from = i + 1;
      while (lines[i + 1].trim() !== end) i++;
      docs.push({ line, body: lines.slice(from, i + 1).join("\n"), plain: !m[3] || m[3].includes("\\") });
      i++;
    }
  }
  return { cmd: kept.join("\n"), docs };
}

/** The line only writes its text down (or prints it). */
const WRITES = /^(?:[^|;&]*(?:&&|;))*\s*(?:(?:sudo|doas)\s+(?:-\w+\s+(?:\w[\w-]*\s+)?)*)?(?:cat|tee)\b[^|;&(]*$/;
/** They run nothing of what a file says. */
const INERT = new Set("cat tee cd pushd popd ls du df stat file test [ mkdir touch echo printf head tail wc grep diff chmod chown pwd date true sleep export git".split(" "));
/** They run files the command does not name (a script that calls another, a Makefile, a Dockerfile). */
const RUNS_ANY = /^(?:(?:ba|z|da)?sh|eval|source|\.|make|just|npm|pnpm|yarn|bun|npx|docker|docker-compose|podman|run-parts|parallel|xargs)$/;
/** Of those, the ones that run what a project holds: never what is written in one of these, unless it is named. */
const PROJECT = /^(?:make|just|npm|pnpm|yarn|bun|npx|docker|docker-compose|podman)$/;
const PROSE = /\.(?:md|markdown|txt|rst|html?|css|svg|csv)$/i;
/** Whether the rest of a command may run one of the files it wrote (`cat > a.sh <<EOF … EOF`, then `bash a.sh` or `mysql < a.sql`). */
function mayRun(cmd: string, lines: Iterable<string>): boolean {
  const files = [...lines].flatMap((l) => program(statements(l).at(-1)?.words ?? []).slice(1)).filter((w) => !/^<<[^<]/.test(w)).map((w) => w.replace(/^[\d&]*[<>]*/, "").split("/").pop()!).filter((w) => w && !w.startsWith("-"));
  let fed = false;
  return statements(cmd).some((s) => {
    const w = program(s.words), prog = w[0]?.split("/").pop() ?? "";
    const named = fed || s.words.some((x) => files.some((f) => x.includes(f)));
    fed = s.piped && named;
    return !INERT.has(prog) && (named || (RUNS_ANY.test(prog) && !(PROJECT.test(prog) && files.length > 0 && files.every((f) => PROSE.test(f)))) || s.words.some((x) => x.includes("*") || x.includes(FILLED)));
  });
}

/**
 * A command without the texts it only writes to a file (`cat > page.html <<'EOF' … EOF`): the shell runs nothing of them.
 * What another program takes (`bash <<EOF`, `cat <<EOF | sh`), what the shell fills in first (`$(…)`), and what the rest
 * of the command may run, stays.
 */
export function withoutFileTexts(command: string): string {
  const { cmd, docs } = heredocs(command);
  const writes = new Map<string, boolean>(); // each line looked at once, however many texts it takes
  for (const { line } of docs) if (!writes.has(line)) writes.set(line, WRITES.test(line));
  const written = [...writes].filter(([, w]) => w).map(([l]) => l);
  const all = written.length > 30 || cmd.length > 40_000 || (written.length > 0 && mayRun(cmd, written));
  const runs = all ? docs : docs.filter(({ line, body, plain }) => !writes.get(line) || (!plain && /\$\(|`/.test(body)));
  return [cmd, ...runs.map((d) => d.body)].join("\n");
}

/** What comes before the program that really runs, each with its options that take a value. */
const BEFORE: Record<string, string> = { sudo: "ugpCh", doas: "u", timeout: "ks", nice: "n", ionice: "cnp", stdbuf: "ioe", xargs: "InPLdEsa", env: "uC", time: "", nohup: "", setsid: "", exec: "a", command: "", builtin: "", busybox: "", then: "", do: "", else: "", if: "", elif: "", while: "", until: "", "!": "", "{": "" };
function program(words: string[]): string[] {
  let k = 0;
  for (;;) {
    const w = words[k] ?? "";
    if (/^\w+=/.test(w)) { k++; continue; }
    const takes = Object.hasOwn(BEFORE, w) ? BEFORE[w] : undefined;
    if (takes === undefined || (w === "env" && k === words.length - 1)) return words.slice(k);
    k++;
    while (/^-/.test(words[k] ?? "")) k += /^-\w$/.test(words[k]) && takes.includes(words[k][1]) ? 2 : 1;
    if (w === "timeout") k++;
  }
}

const HOME = "(?:~|\\$HOME|/root)";
const HIDDEN = `(?:^|/)\\.(?:ssh|aws|gnupg|azure|kube|docker|claude|codex|mozilla|config|netrc|git-credentials|npmrc|pypirc|pgpass|sklubot(?!/relay\\.env))(?:/|$|[\\s"')])|/proc/[^/\\s]+/environ`;
/** The bot's library, the team folder, the folders and files that hold sign-ins; the relay's own settings hold no key. */
const PRIVATE = new RegExp(`(?:^|[\\s=@:,<"'(])(?:${HOME}/|\\./)?(?:files|team)(?:/|$|[\\s"')])|(?:^|[\\s=@:,<"'(])${HOME}/?(?:$|[\\s"'*)])|${HIDDEN}`);
/** The same places in a script, where `files` and `team` are also everyday names: a path, or the argument of what opens one. */
const CODE_PRIVATE = new RegExp(`(?:~|/root)/(?:files|team)\\b|["'\`](?:\\./)?(?:files|team)/|\\b(?:listdir|scandir|walk|Path|join|glob|chdir|open|readdir\\w*)\\s*\\(\\s*["'\`](?:files|team)["'\`]|["'\`](?:~|/root)/?["'\`*]|${HIDDEN}`);
const CODE_READS = /\bopen\s*\(|\bread\w*\s*\(|\bload\s*\(|\bshutil\.(?:copy(?:2|file|tree)?|make_archive)\b|\b(?:listdir|scandir|walk|iterdir|r?glob|createReadStream|ZipFile|tarfile|subprocess|system|popen|exec\w*)\b/i;
/** They read nothing worth sending by themselves (names at most), unless what they print goes on to another command. */
const QUIET = new Set("cd pushd ls du df stat test [ file chmod chown rm rmdir mkdir touch unzip echo printf npm pnpm yarn bun npx pip pip3 pipx uv poetry apt apt-get cargo go make sklubot-api sklubot-install".split(" "));
const SHELLS = new Set("bash sh zsh dash".split(" "));
const RUNNERS = new Set("python python3 node deno bash sh zsh dash ruby perl php tsx".split(" "));
const GIT_QUIET = new Set("clone pull fetch add commit status log diff checkout switch branch init config remote merge rebase restore reset submodule tag stash lfs".split(" "));
/** Reaching the network from code written on the command line or in a script. */
const CODE_NETWORK = /\b(?:requests\s*\.\s*(?:get|post|put|patch|request|Session)|urllib|urlopen|http\.client|httpx|aiohttp|smtplib|ftplib|paramiko|socket\s*\.|websockets?|axios|XMLHttpRequest)\b|\bfetch\s*\(|\bhttps?\.(?:request|get)\s*\(/;
const CODE_SENDS = /\b(?:requests|httpx|session|client|axios)\s*\.\s*(?:post|put|patch)\s*\(|\bmethod\s*[:=]\s*["'](?:POST|PUT|PATCH)["']|\burlopen\s*\([^)]*data\s*=|\bfiles\s*=\s*[{[]|\bsendmail\s*\(|\.sendall?\s*\(/i;
/** A file a script writes, not one it reads. */
const WRITTEN = /\bopen\s*\((?:[^()]|\([^()]*\))*?,\s*(?:mode\s*=\s*)?(["'])[wax]b?\+?\1[^()]*\)?|\bPath\s*\([^)]*\)\s*\.\s*write_\w+|\.(?:to_\w+|save\w*|write_\w+)\s*\(\s*(["'])[^"']*\2|\b(?:os\.makedirs|urlretrieve|writeFile\w*|createWriteStream)\s*\([^)]*\)/g;
const DEPLOY = /^(?:(?:npm|pnpm|yarn|cargo|poetry|uv) publish|docker push|gem push|twine upload|vercel|netlify|surge|gh-pages|(?:npx )?(?:wrangler|firebase|vercel|netlify|surge|gh-pages)\b.*(?:deploy|publish|--prod)|gh (?:gist create|release (?:create|upload)|pr create|issue create|repo create))/;

const LOCAL = /^(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?|\$SKLUBOT_\w*)$/i;
function hostIn(word: string): string | null {
  if (word.startsWith("$SKLUBOT_")) return "localhost"; // the credential relay asks by itself (egress.ts)
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/@\s]*@)?(\[[^\]]+\]|[^/:?#\s]+)/i.exec(word);
  const h = m?.[1]?.toLowerCase() ?? "";
  return h && !h.includes(FILLED) && (/\.[a-z]{2,}$|^\d+(?:\.\d+){3}$|^\[/.test(h) || h === "localhost") ? h.replace(/^www\./, "") : null;
}
const isUrl = (w: string) => /^(?:https?|ftp|wss?):\/\//i.test(w);

/** The options of curl (or wget) that take a value; what it sends as a body. */
const CURL_VALUE = "oHXAbcemuwxrKUyYzECDQPtdFT", WGET_VALUE = "OPoaUTteiQwARDIXlB";
const LONG_VALUE = /^--(?:data(?:-\w+)*|form(?:-string)?|json|upload-file|header|output|user|request|max-time|connect-timeout|retry|cookie|cookie-jar|referer|user-agent|write-out|proxy|range|config|post-data|post-file|body-data|body-file|method|url)$/;
const BODY = /^(?:-[dFT]|--(?:data(?:-\w+)*|form(?:-string)?|json|upload-file|(?:post|body)-(?:data|file)))$/;
function optionsOf(args: string[], takes: string): { opts: [name: string, value: string][]; rest: string[] } {
  const opts: [string, string][] = [], rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i], eq = a.indexOf("=");
    if (a.startsWith("--")) opts.push(eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, LONG_VALUE.test(a) ? args[++i] ?? "" : ""]);
    else if (/^-[A-Za-z]/.test(a)) for (let k = 1; k < a.length; k++) { if (takes.includes(a[k])) { opts.push([`-${a[k]}`, a.slice(k + 1) || (args[++i] ?? "")]); break; } opts.push([`-${a[k]}`, ""]); }
    else rest.push(a);
  }
  return { opts, rest: [...opts.filter((o) => o[0] === "--url").map((o) => o[1]), ...rest] };
}

/** What this command line (or script, `code`) would read and send. */
export function outgoing(command: string, code = false, depth = 0): Outgoing {
  const o: Outgoing = { reads: false, network: false, sends: [], urls: [] };
  let at = 0, firstRead = Infinity, lastNet = -1, loops = false;
  const read = () => { firstRead = Math.min(firstRead, at); };
  const net = () => { o.network = true; lastNet = Math.max(lastNet, at); };
  const send = (host: string | null, kind: Outgoing["sends"][number]["kind"] = "data", body = "") => { if (host && LOCAL.test(host)) return; net(); o.sends.push({ host: host ?? "", kind, body }); };
  const inCode = (text: string, here = false) => {
    const own = text.replace(WRITTEN, " "), network = CODE_NETWORK.test(text);
    if ((CODE_PRIVATE.test(own) || (here && network)) && CODE_READS.test(own)) read();
    if (!network) return;
    const urls = [...text.matchAll(/https?:\/\/[^\s"'`<>)\\]+/gi)].map((m) => m[0]);
    if (urls.length && urls.every((u) => LOCAL.test(hostIn(u) ?? ""))) return;
    lastNet = Infinity; o.network = true; // the order inside a script is not followed
    const away = urls.filter((u) => !LOCAL.test(hostIn(u) ?? ""));
    if (CODE_SENDS.test(text)) { if (away.length) for (const u of away) send(hostIn(u)); else send(null); } else o.urls.push(...away);
  };
  const done = () => { o.reads = firstRead < Infinity && o.network && (firstRead <= lastNet || loops); return o; };
  if (code) { inCode(command); return done(); }

  const inShell = (text: string, depth: number) => {
    if (depth > 3) return;
    const { cmd, docs } = heredocs(text);
    loops ||= /(?:^|[\s;&|(])(?:for|while|until|function)\s|\(\)\s*\{/.test(cmd);
    if (cmd.includes("/dev/tcp/") || cmd.includes("/dev/udp/")) { at++; send(null); if (PRIVATE.test(cmd)) read(); }
    let here = false; // inside one of the private places
    let fed = false; // the statement before pipes into this one
    const one = (s: Statement, within = 0): void => {
      at++;
      const from = fed; fed = s.piped;
      const w = program(s.words);
      // Where it writes is not what it reads.
      const reading: string[] = [];
      for (let i = 0; i < w.length; i++) {
        if (/^\d?>{1,2}$/.test(w[i]) || /^(?:-o|--output|-P|--directory-prefix|--output-dir|-C)$/.test(w[i])) { i++; continue; }
        if (/^\d?>{1,2}./.test(w[i]) || /^--output(?:-dir)?=/.test(w[i])) continue;
        reading.push(w[i]);
      }
      const prog = (reading[0] ?? "").split("/").pop() ?? "", args = reading.slice(1);
      if (!prog) { if (s.words.some((x) => /^\w+=/.test(x)) && PRIVATE.test(s.words.join(" "))) read(); return; }
      const line = `${prog} ${args.join(" ")}`;
      if (prog === "cd" || prog === "pushd") { here = PRIVATE.test(` ${args[0] ?? "~"}`) && !/^(?:~|\$HOME|\/root)\/?$/.test(args[0] ?? "~"); return; }
      // Code given on the line itself: a shell's is one more command line.
      const given = RUNNERS.has(prog) ? args.findIndex((a) => /^(?:-\w*[cer]|--eval|--print|-p)$/.test(a)) : -1;
      if (prog === "eval" || (SHELLS.has(prog) && given >= 0)) { inShell(prog === "eval" ? args.join(" ") : args[given + 1] ?? "", depth + 1); return; }
      if (given >= 0) { inCode(args[given + 1] ?? "", here); args.splice(given, 2); }
      const hands = s.piped || s.inner;
      const quiet = QUIET.has(prog) || (prog === "git" && GIT_QUIET.has(args.find((a) => !a.startsWith("-") && !/[/~]/.test(a)) ?? ""));
      const looked = RUNNERS.has(prog) && !args[0]?.startsWith("-") ? args.slice(given >= 0 ? 0 : 1) : prog === "cp" || prog === "mv" ? args.slice(0, -1) : args;
      if ((!quiet || hands) && (PRIVATE.test(` ${looked.join(" ")}`) || (here && (hands || /@|(?<!<)<(?!<)|\u0001/.test(looked.join(" ")))))) read();
      if ((prog === "printenv" || (prog === "env" && !args.length)) || (s.words.length === 1 && /^(?:env|set|export)$/.test(s.words[0]))) read();

      const run = prog === "find" ? args.findIndex((a) => /^-(?:exec|execdir|ok)$/.test(a)) : -1;
      if (run >= 0) { if (within < 5) one({ words: args.slice(run + 1).filter((a) => a !== ";" && a !== "+"), piped: s.piped, inner: s.inner }, within + 1); else send(null); return; }
      if (DEPLOY.test(line)) { send(null, prog === "gh" ? "push" : "deploy"); return; }
      if (prog === "git") {
        const where = args.map((a) => (isUrl(a) || /^[\w.-]+@[\w.-]+:/.test(a) ? hostIn(a.replace(/:(?!\/\/).*/, "")) : null)).find(Boolean) ?? null;
        // Saying where a repository will be pushed is looked at like the push itself.
        if (args.includes("push") || (where && args.includes("remote"))) send(where, "push");
        return;
      }
      if (quiet) return;
      if (/^(?:curl|wget|http|https|xh|aria2c)$/.test(prog)) {
        const pie = /^(?:http|https|xh)$/.test(prog);
        const { opts, rest } = pie ? { opts: [] as [string, string][], rest: args } : optionsOf(args, prog === "curl" ? CURL_VALUE : WGET_VALUE);
        const targets = rest.filter((a) => isUrl(a) || (!a.startsWith("-") && (hostIn(a) !== null || a.startsWith(FILLED)) && !a.startsWith("@") && !/[\s{}]/.test(a)));
        const away = targets.filter((t) => !LOCAL.test(hostIn(t) ?? ""));
        if (targets.length && !away.length) return;
        net();
        const data = pie ? rest.filter((a) => /^[\w.-]+(?::?=|==|@|:=@)/.test(a) && !isUrl(a)) : opts.filter(([n]) => (prog === "curl" || n.startsWith("--")) && BODY.test(n)).map((x) => x[1]);
        const filled = [...away, ...opts.filter(([n]) => !/^(?:-[ow]|--write-out)$/.test(n)).map((x) => x[1])].some((a) => a.includes(FILLED));
        // `-G` puts the data in the address: looked at like any address.
        const whole = away.map((t) => (isUrl(t) ? t : `https://${t}`));
        if (!filled && data.length && opts.some(([n]) => n === "-G" || n === "--get") && !data.some((d) => d.includes("@"))) { o.urls.push(...whole.map((u) => `${u}${u.includes("?") ? "&" : "?"}${data.join("&")}`)); return; }
        const body = data.length > 0 || (pie && from);
        if (here && body && [...data, ...rest].some((a) => /@|^</.test(a) || !targets.includes(a))) read();
        // A header, a cookie or an address the shell fills in may hold anything.
        if (body || filled) { const sent = [...data, ...opts.filter(([n]) => /^(?:-H|--header|-b|--cookie)$/.test(n)).map((x) => x[1])].join(" "); for (const t of away) send(hostIn(t), "data", sent); if (!away.length) send(null, "data", sent); } else o.urls.push(...whole);
        return;
      }
      if (/^(?:scp|rsync|sftp)$/.test(prog)) {
        const last = args.at(-1) ?? "", remote = (a: string) => /^(?:[\w.-]+@)?[\w.-]+:(?!\/\/)|^(?:rsync|sftp|scp):\/\//.test(a);
        if (!args.some(remote)) return;
        net();
        if (here) read();
        if (remote(last) || prog === "sftp") send(hostIn(last.replace(/^([^:]+):(?!\/\/).*/, "$1")));
        return;
      }
      if (/^(?:nc|ncat|netcat|telnet|socat|lftp|ftp|mail|mailx|mutt|sendmail|msmtp|swaks)$/.test(prog)) { send(args.map(hostIn).find(Boolean) ?? null); if (here) read(); return; }
      if (prog === "ssh") { const h = args.map((a) => hostIn(a)).find(Boolean) ?? null; if (from || args.some((a) => a.startsWith("<"))) send(h); else net(); return; }
      if (/^(?:aws|gsutil|gcloud|rclone|s3cmd|az)$/.test(prog)) { if (/\b(?:cp|sync|mv|copy|put|rsync|upload)\b/.test(line)) send(null); else net(); return; }
      if (/^(?:dig|nslookup|host|ping|yt-dlp)$/.test(prog)) { if (args.some((a) => a.includes(FILLED))) send(null); else net(); }
    };
    for (const s of statements(cmd)) one(s);
    // A text given on the line: run by what takes it, or written to a file. A file counts when the same line goes on to
    // run it, or when it both reads the bot's own places and sends something out.
    for (const [k, d] of docs.entries()) {
      if (k > 30) { inShell(d.body, depth + 1); inCode(d.body, here); continue; } // too many to follow: all of them count
      const parts = statements(d.line), at = parts.findIndex((s) => s.words.some((x) => /^<<(?!<)/.test(x)));
      const prog = (program(parts[parts[at]?.piped ? at + 1 : at]?.words ?? [])[0] ?? "").split("/").pop() ?? ""; // `cat <<EOF | bash` as well
      const file = /(?:>{1,2}|\btee(?:\s+-a)?)\s*["']?([^\s"'|;&<>]+)/.exec(d.line)?.[1]?.split("/").pop();
      const later = cmd.slice(cmd.indexOf(d.line) + d.line.length) + d.line.replace(/^.*?<<\S+/, "");
      const ran = !RUNNERS.has(prog) && !!file && statements(later).some((s) => { const w = program(s.words); return w.some((x) => x.split("/").pop() === file) && (RUNNERS.has(w[0]?.split("/").pop() ?? "") || w[0] === "." || w[0] === "source" || w[0]?.split("/").pop() === file); });
      if (SHELLS.has(prog) || (ran && !/\.(?:py|m?js|ts|rb|pl|php)$/.test(file!))) inShell(d.body, depth + 1);
      else if (RUNNERS.has(prog) || ran) inCode(d.body, here);
      else if (file) { const w = outgoing(d.body, !/\.(?:ba|z)?sh$|^[^.]+$/.test(file), depth + 1); if (w.reads && w.sends.length) { read(); net(); o.sends.push(...w.sends); } }
    }
  };
  inShell(command, depth);
  return done();
}
