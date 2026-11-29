/**
 * Node's line store (core's `useLineStore`): solved racing lines as raw doubles in files under
 * the OS temp dir, one folder per version of the code. The version is a hash of the code that
 * solves lines (the CLI bundle itself, or every file under src/core), so any code change starts a
 * fresh folder and a stored line is always the one the current code would solve. Folders for
 * other versions are removed once they are a day old. Set RACING_SIM_LINE_STORE=off to turn it off.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useLineStore, type LineStore } from '../core/track/linecache';

const ROOT = join(tmpdir(), 'racing-sim-lines');

/** Hash of every file under `dir` (paths and contents, in sorted order). */
export function treeHash(dir: string): string {
  const h = createHash('sha256');
  const walk = (d: string, rel: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name), r = `${rel}/${name}`;
      if (statSync(p).isDirectory()) walk(p, r);
      else h.update(r).update('\0').update(readFileSync(p)).update('\0');
    }
  };
  walk(dir, '');
  return h.digest('hex').slice(0, 16);
}

export function fileLineStore(version: string): LineStore {
  const dir = join(ROOT, version);
  mkdirSync(dir, { recursive: true });
  try {
    const old = Date.now() - 24 * 3600e3;
    for (const v of readdirSync(ROOT)) if (v !== version && statSync(join(ROOT, v)).mtimeMs < old) rmSync(join(ROOT, v), { recursive: true, force: true });
  } catch { /* another process got there first */ }
  return {
    get(key, n) {
      try {
        const b = readFileSync(join(dir, `${key}.bin`));
        if (b.byteLength !== n * 8) return undefined;
        const d = new Float64Array(n);
        new Uint8Array(d.buffer).set(b);
        return d;
      } catch { return undefined; }
    },
    set(key, d) {
      // Write then rename, so a reader in another process never sees half a file.
      const tmp = join(dir, `${key}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
      try {
        writeFileSync(tmp, new Uint8Array(d.buffer, d.byteOffset, d.byteLength));
        renameSync(tmp, join(dir, `${key}.bin`));
      } catch { rmSync(tmp, { force: true }); }
    },
  };
}

/**
 * Plug the file store into core for the module at `entryUrl`: a bundle (.mjs) is its own version;
 * otherwise the version is the hash of src/core found from it (`coreDir`, relative to the entry).
 */
export function installLineStore(entryUrl: string, coreDir = '../core'): void {
  if (process.env.RACING_SIM_LINE_STORE === 'off') return;
  try {
    const entry = fileURLToPath(entryUrl);
    const version = entry.endsWith('.mjs') ? createHash('sha256').update(readFileSync(entry)).digest('hex').slice(0, 16) : treeHash(join(dirname(entry), coreDir));
    useLineStore(fileLineStore(version));
  } catch { /* no store: lines are solved as before */ }
}
