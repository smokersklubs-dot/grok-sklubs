import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";

/**
 * Whether a program the server starts itself (git, ssh, op, bw…) is on this machine. The image of the hosted server
 * holds few of them: a function that needs a missing one is not offered, rather than promised and failing. Looked up
 * at each question (a few file checks), so a program installed later is seen without a restart.
 */
export function programAvailable(name: string): boolean {
  const names = process.platform === "win32" ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";").filter(Boolean).map((ext) => `${name}${ext}`) : [name];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    for (const n of names) {
      const file = path.join(dir, n);
      try { if (statSync(file).isFile()) { accessSync(file, constants.X_OK); return true; } } catch { /* not here */ }
    }
  }
  return false;
}
