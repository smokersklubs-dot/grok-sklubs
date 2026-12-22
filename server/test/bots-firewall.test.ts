import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";

/**
 * deploy/bots-firewall.sh: which of the bots' packets its rules let through. The script runs as it is, but for the paths
 * it reads the host's DNS servers from, against a fake `iptables` that keeps its rules in a file and writes them the way
 * the real one does (-S). Each packet is then judged by those rules, first match first.
 */
const root = mkdtempSync(path.join(tmpdir(), "sklubot-firewall-"));
after(() => rmSync(root, { recursive: true, force: true }));
const bin = path.join(root, "bin"), rulesFile = path.join(root, "rules.json"), script = path.join(root, "bots-firewall.sh");
const resolv = path.join(root, "resolv.conf"), systemd = path.join(root, "systemd-resolv.conf"), daemon = path.join(root, "daemon.json");

type Rule = { chain: string; d?: string; i?: string; p?: string; dport?: string; ct?: string; j: string };
const rules = (): Rule[] => JSON.parse(readFileSync(rulesFile, "utf8")) as Rule[];
const num = (ip: string) => ip.split(".").reduce((n, x) => n * 256 + Number(x), 0);
const within = (ip: string, net: string) => { const [base, bits = "32"] = net.split("/"), size = 2 ** (32 - Number(bits)); return Math.floor(num(ip) / size) === Math.floor(num(base) / size); };
/** What becomes of a new connection from a bot's computer: to the host (INPUT) or through it (DOCKER-USER). */
const verdict = (to: string, port: number, p = "tcp", chain = "DOCKER-USER") =>
  rules().find((r) => r.chain === chain && r.i === "sklubot-bots" && !r.ct && (!r.d || within(to, r.d)) && (!r.p || r.p === p) && (!r.dport || r.dport === String(port)))?.j === "DROP" ? "blocked" : "passes";
const run = (what: string) => { const r = spawnSync("bash", [script, what], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } }); assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout; };

if (process.platform === "win32") test("bots-firewall.sh (needs a POSIX host)", { skip: "Windows host: no bash script to run" }, () => {});
else {
  mkdirSync(bin);
  writeFileSync(path.join(bin, "id"), "#!/bin/sh\necho 0\n");
  writeFileSync(path.join(bin, "iptables"), `#!/usr/bin/env node
const fs = require("fs"), file = ${JSON.stringify(rulesFile)}, [op, chain, ...rest] = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(file, "utf8")), save = () => fs.writeFileSync(file, JSON.stringify(all));
if (op === "-L") process.exit(0);
if (op === "-S") { for (const r of all.filter((r) => r.chain === chain)) console.log("-A " + chain + (r.d ? " -d " + r.d : "") + " -i " + r.i + (r.p ? " -p " + r.p + " -m " + r.p + " --dport " + r.dport : "") + (r.ct ? " -m conntrack --ctstate " + r.ct : "") + " -j " + r.j); process.exit(0); }
const r = { chain };
for (let n = 0; n < rest.length; n += 2) { const v = rest[n + 1]; switch (rest[n]) { case "-d": r.d = v.includes("/") ? v : v + "/32"; break; case "-i": r.i = v; break; case "-p": r.p = v; break; case "--dport": r.dport = v; break; case "--ctstate": r.ct = v.split(",").sort().join(","); break; case "-m": break; case "-j": r.j = v; break; default: console.error("unknown option " + rest[n]); process.exit(2); } }
const key = (x) => JSON.stringify([x.chain, x.d, x.i, x.p, x.dport, x.ct, x.j]), at = all.findIndex((x) => key(x) === key(r));
if (op === "-C") process.exit(at < 0 ? 1 : 0);
if (op === "-I") { all.unshift(r); save(); process.exit(0); }
if (op === "-D") { if (at < 0) process.exit(1); all.splice(at, 1); save(); process.exit(0); }
process.exit(2);
`);
  for (const f of ["id", "iptables"]) chmodSync(path.join(bin, f), 0o755);
  const source = readFileSync(path.resolve(import.meta.dirname, "..", "..", "deploy", "bots-firewall.sh"), "utf8").replace(/\r\n/g, "\n");
  writeFileSync(script, source.replaceAll("/run/systemd/resolve/resolv.conf", systemd).replaceAll("/etc/resolv.conf", resolv).replaceAll("/etc/docker/daemon.json", daemon));
  beforeEach(() => { writeFileSync(rulesFile, "[]"); for (const f of [systemd, daemon]) rmSync(f, { force: true }); writeFileSync(resolv, "nameserver 1.1.1.1\n"); });

  test("port 53 is no way into the private networks: only the host's own DNS servers answer there", () => {
    writeFileSync(resolv, "# DHCP\nnameserver 10.20.0.2\nnameserver 1.1.1.1\nnameserver fe80::1%eth0\noptions timeout:2\n");
    run("on");
    for (const p of ["tcp", "udp"]) {
      assert.equal(verdict("10.20.0.2", 53, p), "passes", `${p}: the resolver the bots' names go through`);
      for (const other of ["10.77.0.10", "172.17.0.5", "192.168.1.1", "100.100.100.100", "169.254.169.254"]) assert.equal(verdict(other, 53, p), "blocked", `${p} ${other}:53`);
      assert.equal(verdict("1.1.1.1", 53, p), "passes", "a DNS server of the Internet, like the rest of the Internet");
    }
    assert.equal(verdict("10.20.0.2", 80), "blocked", "the resolver's other ports stay shut");
    assert.equal(verdict("93.184.216.34", 443), "passes");
    // The host: as before (the Docteur's probe reads this very difference, server/src/botswall.ts).
    assert.deepEqual([verdict("172.30.0.1", 53, "udp", "INPUT"), verdict("172.30.0.1", 22, "tcp", "INPUT")], ["passes", "blocked"]);
  });

  test("the resolver behind systemd-resolved, and the one given to Docker itself, keep answering", () => {
    writeFileSync(resolv, "nameserver 127.0.0.53\n");
    writeFileSync(systemd, "nameserver 192.168.1.1\n");
    writeFileSync(daemon, '{\n  "log-driver": "local",\n  "dns": [\n    "10.9.9.9"\n  ],\n  "default-address-pools": [{ "base": "10.200.0.0/16", "size": 24 }]\n}\n');
    run("on");
    assert.deepEqual(["192.168.1.1", "10.9.9.9", "10.200.0.0", "10.0.0.1"].map((ip) => verdict(ip, 53, "udp")), ["passes", "passes", "blocked", "blocked"]);
    assert.ok(!rules().some((r) => r.d?.startsWith("127.") && r.j !== "DROP"), "the host's own loopback is never opened");
  });

  test("a server that has the former rules: on puts the new ones in their place, twice changes nothing, off removes all", () => {
    const R = { i: "sklubot-bots" };
    writeFileSync(rulesFile, JSON.stringify([
      { chain: "DOCKER-USER", ...R, ct: "ESTABLISHED,RELATED", j: "RETURN" }, { chain: "DOCKER-USER", ...R, p: "udp", dport: "53", j: "RETURN" }, { chain: "DOCKER-USER", ...R, p: "tcp", dport: "53", j: "RETURN" },
      ...["127.0.0.0/8", "100.64.0.0/10", "192.168.0.0/16", "172.16.0.0/12", "10.0.0.0/8", "169.254.0.0/16"].map((d) => ({ chain: "DOCKER-USER", ...R, d, j: "DROP" })),
      { chain: "DOCKER-USER", i: "autre-reseau", p: "udp", dport: "53", j: "RETURN" },
    ]));
    writeFileSync(resolv, "nameserver 10.20.0.2\n");
    assert.equal(verdict("10.77.0.10", 53), "passes", "the former rules");
    run("on");
    assert.deepEqual([verdict("10.77.0.10", 53), verdict("10.20.0.2", 53, "udp")], ["blocked", "passes"]);
    const once = rules();
    run("on");
    assert.deepEqual(rules(), once);
    writeFileSync(resolv, "nameserver 10.30.0.2\n"); // the host's DNS server changed since
    run("on");
    assert.deepEqual([verdict("10.30.0.2", 53, "udp"), verdict("10.20.0.2", 53, "udp"), verdict("10.20.0.2", 53)], ["passes", "blocked", "blocked"], "the former server is a machine like any other");
    writeFileSync(resolv, "nameserver 1.1.1.1\n");
    run("off");
    assert.deepEqual(rules(), [{ chain: "DOCKER-USER", i: "autre-reseau", p: "udp", dport: "53", j: "RETURN" }], "another network's rule is not ours");
  });
}
