import { buildSync } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lineCodeVersion } from '../src/cli/line-code';
import { storeVersion } from '../src/cli/line-store';
import { lineShape, STANDARD_CAR } from '../src/core';

const core = join(__dirname, '../src/core');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });

/** Stored racing lines last until the code that solves them changes, and no longer. */
describe('the line store\'s version', () => {
  let tmp = '', copy = '', before = '';
  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'line-code-'));
    copy = join(tmp, 'core');
    cpSync(core, copy, { recursive: true });
    before = lineCodeVersion(buildSync, copy);
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  /** The version with one edit made (and taken back after). */
  const edited = (file: string, from: string, to: string): string => {
    const p = join(copy, file), was = readFileSync(p, 'utf8');
    expect(was.split(from).length, `"${from}" once in ${file}`).toBe(2);
    writeFileSync(p, was.replace(from, to));
    try { return lineCodeVersion(buildSync, copy); } finally { writeFileSync(p, was); }
  };

  it('does not depend on where the code is', () => {
    expect(before).toBe(lineCodeVersion(buildSync, core));
  });

  it.each([
    ['the descent', 'track/fastline.ts', 'const EPS = 0.05;', 'const EPS = 0.06;'],
    ['the speed solver', 'physics/profile.ts', 'it < 3;', 'it < 4;'],
    ['the car', 'physics/model.ts', 'return this.spec.brake * this', 'return 0.99 * this.spec.brake * this'],
    ['the line\'s bounds', 'race/lanes.ts', 'export const EDGE_KEEP = 0.6;', 'export const EDGE_KEEP = 0.7;'],
    ['kerbs', 'track/surface.ts', 'export const KERB_GRIP = 0.9;', 'export const KERB_GRIP = 0.8;'],
    ['the road under a wet line', 'race/weather.ts', '? KIND.rubber : KIND.asphalt;', '? KIND.asphalt : KIND.asphalt;'],
    ['the wet line', 'race/wetline.ts', 'brakeUse: LINE_BRAKE_USE', 'brakeUse: 0.8'],
  ])('changes with %s', (_, file, from, to) => {
    expect(edited(file, from, to)).not.toBe(before);
  });

  it.each([
    ['racecraft', 'agents/racecraft.ts', 'export const PULL_GAP = 3;', 'export const PULL_GAP = 4;'],
    ['the race', 'race/race.ts', 'const GIVE_BACK = 0.88;', 'const GIVE_BACK = 0.8;'],
    ['other code in a file the solver uses', 'physics/model.ts', 'export const DIRTY_MECH = 0.1;', `export const DIRTY_MECH = 0.1;\nexport const unused = (q: number) => { ${'const zebra = q; '.replace('zebra', 'zzzzqqqqxxxx')}return [${'zzzzqqqqxxxx, '.repeat(400)}]; };`],
    ['a comment in the solver', 'track/fastline.ts', 'const EPS = 0.05;', '// a note\nconst EPS = 0.05;'],
  ])('stays with %s', (_, file, from, to) => {
    expect(edited(file, from, to)).toBe(before);
  });

  it('keeps a car\'s line when only its name or tyre wear changes', () => {
    const key = (c: object) => JSON.stringify(lineShape({ ...STANDARD_CAR, ...c }));
    expect(key({ id: 'other', tyreWear: 1.15 })).toBe(key({}));
    expect(key({ grip: 1.1 })).not.toBe(key({}));
  });

  it('covers every stored line in core', () => {
    const kinds = files(core).flatMap((f) => (f.endsWith('linecache.ts') ? [] : [...readFileSync(f, 'utf8').matchAll(/\bstoredOffsets\((?:'(\w+)')?/g)].map((m) => m[1])));
    expect(kinds.length).toBeGreaterThan(0);
    const out = buildSync({ entryPoints: [join(core, 'line-code.ts')], bundle: true, write: false, format: 'esm' }).outputFiles[0].text;
    const covered = [...out.matchAll(/storedOffsets\("(\w+)"/g)].map((m) => m[1]);
    expect([...covered].sort()).toEqual([...kinds].sort());
  });

  it('is the same in the CLI bundle as from source', () => {
    const file = join(tmp, 'sim.mjs');
    execFileSync(process.execPath, [join(__dirname, '../scripts/build-cli.mjs'), file]);
    expect(storeVersion(join(__dirname, 'setup.ts'), '../src/core')).toBe(before);
    expect(readFileSync(file, 'utf8')).toContain(`"${before}"`);
  });
});
