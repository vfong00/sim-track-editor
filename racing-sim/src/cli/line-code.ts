/**
 * The line store's version: a hash of the code that solves racing lines, bundled from
 * `src/core/line-code.ts`, tree-shaken and minified. Edits elsewhere in core, and to comments,
 * leave it as it was. (Names are kept: esbuild shortens them by how often each letter comes up in the
 * whole files, so an edit to code that isn't in the bundle changed them.) No imports from the project: scripts/build-cli.mjs loads this file as it is.
 */
import { createHash } from 'node:crypto';
import { join } from 'node:path';

type BuildSync = (o: { entryPoints: string[]; bundle: true; write: false; minifyWhitespace: true; minifySyntax: true; format: 'esm'; logLevel: 'silent' }) => { outputFiles: { contents: Uint8Array }[] };

export function lineCodeVersion(buildSync: BuildSync, coreDir: string): string {
  const out = buildSync({ entryPoints: [join(coreDir, 'line-code.ts')], bundle: true, write: false, minifyWhitespace: true, minifySyntax: true, format: 'esm', logLevel: 'silent' });
  return createHash('sha256').update(out.outputFiles[0].contents).digest('hex').slice(0, 16);
}
