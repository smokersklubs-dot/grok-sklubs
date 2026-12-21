import { computerKind } from "./computer.js";
import type { BotsWall } from "./doctor.js";
import { allMachines, containerOfKey, docker } from "./linux.js";

/**
 * L189: is the host's firewall for the bots' computers (deploy/bots-firewall.sh) in place? This server cannot read the
 * host's rules: it runs in a container without privileges and its Docker proxy opens nothing of the host. So the Docteur
 * (doctorroutes.ts) looks at the effect, from a computer that is already awake: a short connection to its network's
 * gateway, which is the host. Any answer, a refusal included, means the host is reachable: « open ». Silence on every
 * port means « closed ». No computer awake, or an answer that cannot be read: « unchecked », never a success.
 *
 * Nothing is switched on for this, nothing is sent once connected, and nothing is blocked by the result: it is a line of
 * the Docteur. The limits: it asks computers whose bots are administrators there, so « closed » is an indication, not a
 * proof (docs/DEPLOIEMENT.md says how to read the rules on the host), and a host with a firewall of its own may be silent
 * too.
 */
/** bash -c WALL_PROBE <name> <route table> <host:port…> (« gateway » = the default gateway) → open, closed or unknown. */
export const WALL_PROBE = `
gw=; while read -r _ dest via _; do if [ "$dest" = 00000000 ] && [ "$via" != 00000000 ]; then gw=$via; break; fi; done < "$1"; shift
[ -n "$gw" ] || { echo unknown; exit 0; }
gw=$((16#\${gw:6:2})).$((16#\${gw:4:2})).$((16#\${gw:2:2})).$((16#\${gw:0:2}))
try() {
  said=$(LC_ALL=C timeout 3 bash -c 'exec 3<>"/dev/tcp/$0/$1"' "$1" "$2" 2>&1); code=$?
  case "$code:$said" in 0:*|*refused*) echo open;; 124:*|*"No route to host"*|*unreachable*) echo closed;; *) echo unknown;; esac
}
all=$(for t in "$@"; do host=\${t%:*}; [ "$host" = gateway ] && host=$gw; try "$host" "\${t##*:}" & done; wait)
case "$all" in *open*) echo open;; *unknown*|"") echo unknown;; *) echo closed;; esac
`.trim();
/** SSH and the web on the host, and the cloud provider's own address, which the firewall closes as well. */
const TARGETS = ["gateway:22", "gateway:80", "gateway:443", "169.254.169.254:80"];
/** At most this many computers are asked, the last used first. */
const ASKED = 3;

let seen: BotsWall = "unchecked";
let running: Promise<BotsWall> | null = null;
/** What the last look said (doctorroutes.ts doctorFacts). */
export const botsWall = (): BotsWall => (computerKind() === "linux" ? seen : "unused");

/** Looks now, from the computers that are awake; two callers at once share one look. */
export function lookAtBotsWall(): Promise<BotsWall> {
  if (computerKind() !== "linux") return Promise.resolve("unused");
  running ??= (async () => {
    const awake = allMachines().filter((m) => m.power === "running").sort((a, b) => b.lastUsedAt - a.lastUsedAt).slice(0, ASKED);
    const answers = await Promise.all(awake.map(async (m) => {
      const r = await docker(["exec", containerOfKey(m.key), "bash", "-c", WALL_PROBE, "sklubot-wall", "/proc/net/route", ...TARGETS], { timeoutMs: 10_000, maxBytes: 10_000 });
      return r.code === 0 ? r.stdout.toString("utf8").trim() : "";
    }));
    return (seen = answers.includes("open") ? "open" : answers.includes("closed") ? "closed" : "unchecked");
  })().finally(() => { running = null; });
  return running;
}
