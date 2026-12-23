/**
 * Bundle the CLI: node scripts/build-cli.mjs [outfile]. The bundle carries the version of the
 * code that solves racing lines (`__LINE_CODE__`), so its line store survives other edits.
 */
import { buildSync } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lineCodeVersion } from '../src/cli/line-code.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
buildSync({
  entryPoints: [join(root, 'src/cli/sim.ts')],
  outfile: process.argv[2] ?? join(root, 'node_modules/.cache/racing-sim/sim.mjs'),
  bundle: true, platform: 'node', format: 'esm', sourcemap: true, logLevel: 'warning',
  define: { __LINE_CODE__: JSON.stringify(lineCodeVersion(buildSync, join(root, 'src/core'))) },
});
