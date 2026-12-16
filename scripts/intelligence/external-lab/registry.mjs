import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export function validateRegistry(registry) {
  if (registry.schemaVersion !== 1 || !Array.isArray(registry.entries)) throw Error('Invalid registry');
  const seen = new Set();
  for (const e of registry.entries) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(e.repo) || seen.has(e.repo)) throw Error('Invalid or duplicate repo');
    if (!/^[a-f0-9]{40}$/.test(e.revision)) throw Error('Unpinned revision');
    if (!['MIT','Apache-2.0','CC0-1.0','NOASSERTION'].includes(e.declaredCodeLicense)) throw Error('Unknown license declaration');
    if (e.status !== 'reference-only' || e.dataLicenseReviewed !== false) throw Error('Approval not established');
    seen.add(e.repo);
  }
  return registry.entries;
}
export function readRegistry() { return validateRegistry(JSON.parse(readFileSync(new URL('./registry.json', import.meta.url), 'utf8'))); }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(readRegistry(), null, 2));
}
