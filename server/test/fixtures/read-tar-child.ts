// Reads the archive on its standard input with tarstream.ts and prints how it ended, as one JSON line. Run apart from the
// test (archive-reading.test.ts) so that a reading that would never end is stopped by a time limit, not by the test runner.
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { tarReader } from "../../src/tarstream.js";

const names: string[] = [];
let bytes = 0;
const reader = tarReader({ entry(e) { names.push(e.name); return e.type === "file" ? { write(c: Buffer) { bytes += c.length; }, end() {} } : undefined; } });
let error = "";
try { await (process.argv[2] === "gz" ? pipeline(process.stdin, createGunzip(), reader) : pipeline(process.stdin, reader)); } catch (err) { error = (err as Error).message; }
process.stdout.write(JSON.stringify({ names, bytes, error, peakMb: Math.round(process.resourceUsage().maxRSS / 1024) }));
