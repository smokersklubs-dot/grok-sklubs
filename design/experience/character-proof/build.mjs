/** Build the static proof with the repository's real Character component. No browser or server. */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const deps = resolve(process.argv[2] || join(root, 'node_modules'));
const requireFromDeps = createRequire(join(deps, '__character_proof_loader__.cjs'));
const { build } = requireFromDeps('esbuild');
const temporary = mkdtempSync(join(tmpdir(), 'sklubot-character-proof-'));
try {
  const bundle = join(temporary, 'generate.cjs');
  await build({
    entryPoints: [join(here, 'generate.tsx')],
    outfile: bundle,
    absWorkingDir: root,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    tsconfigRaw: { compilerOptions: { jsx: 'react-jsx' } },
    nodePaths: [deps],
    loader: { '.css': 'empty' },
    logLevel: 'warning',
  });
  execFileSync(process.execPath, [bundle, root, join(here, 'index.html')], { stdio: 'inherit' });
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
