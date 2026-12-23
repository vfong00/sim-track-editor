import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { lineCodeVersion } from './src/cli/line-code';

/** The build's version for the viewer: last commit, its date, and whether the tree had changes. */
function version(): string {
  const git = (cmd: string) => { try { return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
  const hash = git('rev-parse --short HEAD');
  if (!hash) return `built ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  const date = git('log -1 --format=%cd --date=format:%Y-%m-%d\\ %H:%M');
  const dirty = git('status --porcelain -- .') ? ' +changes' : '';
  return `${hash} · ${date}${dirty}`;
}

/**
 * `virtual:line-code`: the version of the code that solves racing lines, for the viewer's line store
 * (src/view/lines.ts). A module, not a `define`: the dev server works it out again when core changes,
 * so a page never reads lines that older code solved.
 */
function lineCode(): Plugin {
  const id = '\0virtual:line-code', core = fileURLToPath(new URL('./src/core', import.meta.url));
  return {
    name: 'line-code',
    resolveId: (s) => (s === 'virtual:line-code' ? id : undefined),
    load: (s) => (s === id ? `export default ${JSON.stringify(lineCodeVersion(buildSync, core))};` : undefined),
    handleHotUpdate({ file, server }) {
      const m = server.moduleGraph.getModuleById(id);
      if (m && file.includes('/src/core/')) server.moduleGraph.invalidateModule(m);
    },
  };
}

export default defineConfig({
  plugins: [lineCode()],
  worker: { format: 'es' },
  server: { port: 5173 },
  define: { __VERSION__: JSON.stringify(version()) },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    reporters: ['dot'],
  },
});
