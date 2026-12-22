/**
 * What a command would send out of the bot's computer, read from its words (no model call): a first barrier, not a wall.
 *
 * Used by taintguard.ts once outside content has been read. A command counts when it reads the bot's own places (its
 * library ~/files, the team folder ~/team, a folder holding sign-ins) and reaches the network, or when it sends data
 * (curl -d / -F / -T, scp, git push…) or an address filled in by the shell to a site. Installing packages, cloning or
 * pulling a repository, downloading a file and talking to a server on the computer itself do not count.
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

/** Stands for what the shell fills in ($(…), `…`, $VAR): never known in advance. */
const FILLED = "\u0001";
interface Statement { words: string[]; piped: boolean; inner: boolean }

/** The statements of a command line, quotes taken out, what the shell fills in replaced by a mark (and read as well). */
function statements(cmd: string, inner = false): Statement[] {
  const out: Statement[] = [];
  let words: string[] = [], cur = "", open = false, quote = "";
  const word = () => { if (open || cur) words.push(cur); cur = ""; open = false; };
  const end = (piped = false) => { word(); if (words.length) out.push({ words, piped, inner }); words = []; };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote === "'") { if (c === "'") quote = ""; else cur += c; continue; }
    if (c === "\\") { i++; if (cmd[i] !== "\n") cur += cmd[i] ?? ""; continue; }
    if (c === "`" || (c === "$" && cmd[i + 1] === "(")) {
      let j = i + (c === "`" ? 1 : 2), depth = 1;
      const from = j;
      for (; j < cmd.length; j++) {
        if (c === "`" ? cmd[j] === "`" : cmd[j] === ")" && --depth === 0) break;
        if (c === "$" && cmd[j] === "(") depth++;
      }
      out.push(...statements(cmd.slice(from, j), true));
      cur += FILLED; i = j; continue;
    }
    if (c === "$" && /[A-Za-z_{]/.test(cmd[i + 1] ?? "")) {
      const name = /^\$(?:\{[^}]*\}|\w+)/.exec(cmd.slice(i))?.[0] ?? "$";
      cur += /^\$\{?(?:HOME|SKLUBOT_\w+)\b/.test(name) ? name.replace(/[{}]/g, "") : FILLED;
      i += name.length - 1; continue;
    }
    if (quote) { if (c === quote) quote = ""; else cur += c; continue; }
    if (c === "'" || c === '"') { quote = c; open = true; continue; }
    if (c === "\n" || c === ";" || c === "(" || c === ")") { end(); continue; }
    if (c === "|") { if (cmd[i + 1] === "|") { i++; end(); } else end(true); continue; }
    if (c === "&") { if (cmd[i - 1] === ">" || cmd[i + 1] === ">") { cur += c; continue; } if (cmd[i + 1] === "&") i++; end(); continue; }
    if (/\s/.test(c)) { word(); continue; }
    if ((c === ">" || c === "<") && cur && !/^\d?[<>&]*$/.test(cur)) word();
    cur += c;
  }
  end();
  return out;
}

const HOME = "(?:~|\\$HOME|/root)";
/** The bot's library, the team folder, the folders and files that hold sign-ins; the relay's own settings hold no key. */
const PRIVATE = new RegExp(`(?:^|[\\s=@:,<"'(])(?:${HOME}/|\\./)?(?:files|team)(?:/|$|[\\s"')])|(?:^|[\\s=@:,<"'(])${HOME}/?(?:$|[\\s"'*)])|(?:^|/)\\.(?:ssh|aws|gnupg|azure|kube|docker|claude|codex|mozilla|config|netrc|git-credentials|npmrc|pypirc|pgpass|sklubot(?!/relay\\.env))(?:/|$|[\\s"')])|/proc/[^/\\s]+/environ`);
/** They read nothing worth sending by themselves (names at most), unless what they print goes on to another command. */
const QUIET = new Set("cd pushd ls du df stat test [ file chmod chown rm rmdir mkdir touch unzip echo printf npm pnpm yarn bun npx pip pip3 pipx uv poetry apt apt-get cargo go make sklubot-api sklubot-install".split(" "));
const RUNNERS = new Set("python python3 node deno bash sh zsh ruby perl php tsx".split(" "));
const GIT_QUIET = new Set("clone pull fetch add commit status log diff checkout switch branch init config remote merge rebase restore reset submodule tag stash lfs".split(" "));
/** Reaching the network from code written on the command line or in a script. */
const CODE_NETWORK = /\b(?:requests\s*\.\s*(?:get|post|put|patch|request|Session)|urllib|urlopen|http\.client|httpx|aiohttp|smtplib|ftplib|paramiko|socket\s*\.|websockets?|axios|XMLHttpRequest)\b|\bfetch\s*\(|\bhttps?\.(?:request|get)\s*\(|\/dev\/(?:tcp|udp)\//;
const CODE_SENDS = /\b(?:requests|httpx|session|client|axios)\s*\.\s*(?:post|put|patch)\s*\(|\bmethod\s*[:=]\s*["'](?:POST|PUT|PATCH)["']|\burlopen\s*\([^)]*data\s*=|\bfiles\s*=\s*[{[]|\bsendmail\s*\(|\.sendall?\s*\(/i;
/** A file a script writes, not one it reads. */
const WRITTEN = /\bopen\s*\(\s*(["'])[^"']*\1\s*,\s*(["'])[wax]b?\+?\2|\bPath\s*\([^)]*\)\s*\.\s*write_\w+|\.(?:to_\w+|save\w*|write_\w+)\s*\(\s*(["'])[^"']*\3|\b(?:os\.makedirs|urlretrieve)\s*\([^)]*\)/g;
const DEPLOY = /^(?:(?:npm|pnpm|yarn|cargo|poetry|uv) publish|docker push|gem push|twine upload|vercel|netlify|surge|gh-pages|(?:npx )?(?:wrangler|firebase|vercel|netlify|surge|gh-pages)\b.*(?:deploy|publish|--prod)|gh (?:gist create|release (?:create|upload)|pr create|issue create|repo create))/;

const LOCAL = /^(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?|\$SKLUBOT_\w*)$/i;
function hostIn(word: string): string | null {
  if (word.startsWith("$SKLUBOT_")) return "localhost"; // the credential relay asks by itself (egress.ts)
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/@\s]*@)?(\[[^\]]+\]|[^/:?#\s]+)/i.exec(word);
  const h = m?.[1]?.toLowerCase() ?? "";
  return h && !h.includes(FILLED) && (/\.[a-z]{2,}$|^\d+(?:\.\d+){3}$|^\[/.test(h) || h === "localhost") ? h.replace(/^www\./, "") : null;
}
const isUrl = (w: string) => /^(?:https?|ftp|wss?):\/\//i.test(w);

/** curl's options that take a value, and those that send a body. */
const CURL_VALUE = "oHXAbcemuwxrKUyYzECDQPt";
const VALUE_NEXT = new RegExp(`^(?:-[A-Za-z]*[${CURL_VALUE}dFT]|--(?:data(?:-\\w+)*|form(?:-string)?|json|upload-file|header|output|user|request|max-time|connect-timeout|retry|cookie|cookie-jar|referer|user-agent|write-out|proxy|range|config|post-data|post-file|body-data|body-file|method))$`);
function curlSends(words: string[]): boolean {
  return words.some((w) => {
    if (/^--(?:data(?:-\w+)*|form(?:-string)?|json|upload-file)(?:=|$)/.test(w)) return true;
    if (!/^-[A-Za-z]/.test(w)) return false;
    for (const l of w.slice(1)) { if ("dFT".includes(l)) return true; if (CURL_VALUE.includes(l)) return false; }
    return false;
  });
}

/** What this command line (or script, `code`) would read and send. */
export function outgoing(command: string, code = false): Outgoing {
  const o: Outgoing = { reads: false, network: false, sends: [], urls: [] };
  let at = 0, firstRead = Infinity, lastNet = -1;
  const read = () => { firstRead = Math.min(firstRead, at); };
  const net = () => { o.network = true; lastNet = Math.max(lastNet, at); };
  const send = (host: string | null, kind: Outgoing["sends"][number]["kind"] = "data", body = "") => { if (host && LOCAL.test(host)) return; net(); o.sends.push({ host: host ?? "", kind, body }); };
  const inCode = (text: string) => {
    if (!CODE_NETWORK.test(text)) return;
    if (PRIVATE.test(text.replace(WRITTEN, " "))) read();
    const urls = [...text.matchAll(/https?:\/\/[^\s"'`<>)\\]+/gi)].map((m) => m[0]);
    if (urls.length && urls.every((u) => LOCAL.test(hostIn(u) ?? ""))) return;
    lastNet = Infinity; o.network = true; // the order inside a script is not followed
    const away = urls.filter((u) => !LOCAL.test(hostIn(u) ?? ""));
    if (CODE_SENDS.test(text)) { if (away.length) for (const u of away) send(hostIn(u)); else send(null); } else o.urls.push(...away);
  };
  inCode(command);
  if (code) { o.reads = firstRead < Infinity && o.network; return o; }
  let here = false; // inside one of the private places
  let fed = false; // the statement before pipes into this one
  const loops = /(?:^|[\s;&|(])(?:for|while|until|function)\s|\(\)\s*\{/.test(command);
  for (const s of statements(command)) {
    at++;
    const from = fed; fed = s.piped;
    let w = [...s.words];
    while (w.length && (/^\w+=/.test(w[0]) || /^(?:sudo|time|nohup|env|exec|command|xargs|then|do|else|if|while|!|\{)$/.test(w[0]) || (w[0] === "timeout" && w.splice(0, 1).length > 0))) w = w.slice(1);
    // Where it writes is not what it reads.
    const reading: string[] = [];
    for (let i = 0; i < w.length; i++) {
      if (/^\d?>{1,2}$/.test(w[i]) || /^(?:-o|--output|-P|--directory-prefix|--output-dir|-C)$/.test(w[i])) { i++; continue; }
      if (/^\d?>{1,2}./.test(w[i]) || /^--output(?:-dir)?=/.test(w[i])) continue;
      reading.push(w[i]);
    }
    const prog = (reading[0] ?? "").split("/").pop() ?? "", args = reading.slice(1);
    if (!prog) { if (s.words.some((x) => /^\w+=/.test(x)) && PRIVATE.test(s.words.join(" "))) read(); continue; }
    const line = `${prog} ${args.join(" ")}`;
    if (prog === "cd" || prog === "pushd") { here = PRIVATE.test(` ${args[0] ?? "~"}`) && !/^(?:~|\$HOME|\/root)\/?$/.test(args[0] ?? "~"); continue; }
    const hands = s.piped || s.inner;
    const quiet = QUIET.has(prog) || (prog === "git" && GIT_QUIET.has(args.find((a) => !a.startsWith("-") && !/[/~]/.test(a)) ?? ""));
    const looked = RUNNERS.has(prog) && !args[0]?.startsWith("-") ? args.slice(1) : prog === "cp" || prog === "mv" ? args.slice(0, -1) : args;
    if ((!quiet || hands) && (PRIVATE.test(` ${looked.join(" ").replace(WRITTEN, " ")}`) || (here && (hands || /@|<|\u0001/.test(looked.join(" ")))))) read();
    if ((prog === "printenv" || (prog === "env" && !args.length)) || (s.words.length === 1 && /^(?:env|set|export)$/.test(s.words[0]))) read();

    if (DEPLOY.test(line)) { send(null, prog === "gh" ? "push" : "deploy"); continue; }
    if (prog === "git") {
      const where = args.map((a) => (isUrl(a) || /^[\w.-]+@[\w.-]+:/.test(a) ? hostIn(a.replace(/:(?!\/\/).*/, "")) : null)).find(Boolean) ?? null;
      // Saying where a repository will be pushed is looked at like the push itself.
      if (args.includes("push") || (where && args.includes("remote"))) send(where, "push");
      continue;
    }
    if (quiet) continue;
    if (/^(?:curl|wget|http|https|xh|aria2c)$/.test(prog)) {
      const targets = args.filter((a, i) => !VALUE_NEXT.test(args[i - 1] ?? "")).filter((a) => isUrl(a) || (!a.startsWith("-") && (hostIn(a) !== null || a.startsWith(FILLED)) && !a.startsWith("@") && !/[\s{}]/.test(a)));
      const away = targets.filter((t) => !LOCAL.test(hostIn(t) ?? ""));
      if (targets.length && !away.length) continue;
      net();
      const body = prog === "curl" ? curlSends(args) : prog === "wget" ? args.some((a) => /^--(?:post|body)-(?:data|file)/.test(a)) : /^(?:http|https|xh)$/.test(prog) && (from || args.some((a) => /^[\w.-]+(?::?=|==|@|:=@)/.test(a) && !isUrl(a)));
      if (here && body && args.some((a) => /@|^</.test(a) || !a.startsWith("-"))) read();
      const sent = args.filter((a) => !targets.includes(a) && !/^--?[\w-]+$/.test(a)).join(" ");
      // A header, a cookie or an address the shell fills in may hold anything.
      if (body || reading.some((a) => a.includes(FILLED))) { for (const t of away) send(hostIn(t), "data", sent); if (!away.length) send(null, "data", sent); } else o.urls.push(...away.filter(isUrl));
      continue;
    }
    if (/^(?:scp|rsync|sftp)$/.test(prog)) {
      const last = args.at(-1) ?? "", remote = (a: string) => /^(?:[\w.-]+@)?[\w.-]+:(?!\/\/)|^(?:rsync|sftp|scp):\/\//.test(a);
      if (!args.some(remote)) continue;
      net();
      if (here) read();
      if (remote(last) || prog === "sftp") send(hostIn(last.replace(/^([^:]+):(?!\/\/).*/, "$1")));
      continue;
    }
    if (/^(?:nc|ncat|netcat|telnet|socat|lftp|ftp|mail|mailx|mutt|sendmail|msmtp|swaks)$/.test(prog)) { send(args.map(hostIn).find(Boolean) ?? null); if (here) read(); continue; }
    if (prog === "ssh") { const h = args.map((a) => hostIn(a)).find(Boolean) ?? null; if (from || args.some((a) => a.startsWith("<"))) send(h); else net(); continue; }
    if (/^(?:aws|gsutil|gcloud|rclone|s3cmd|az)$/.test(prog)) { if (/\b(?:cp|sync|mv|copy|put|rsync|upload)\b/.test(line)) send(null); else net(); continue; }
    if (/^(?:dig|nslookup|host|ping|yt-dlp)$/.test(prog)) { if (args.some((a) => a.includes(FILLED))) send(null); else net(); }
  }
  o.reads = firstRead < Infinity && o.network && (firstRead <= lastNet || loops);
  return o;
}
