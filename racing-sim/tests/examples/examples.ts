import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatError, loadScenario, parseScenario, Race, type Scenario, FRAME_STRIDE, STATUS } from '../../src/core';
import { decodeDataUrl } from '../../src/cli/png-node';

/**
 * The example scenarios shipped with the viewer (each must validate and run). Split over several
 * test files (`examples-<k>.test.ts`, each a share of the list) so vitest runs them side by side:
 * in one file they ran one after another and were the longest file by far.
 */
const DIR = fileURLToPath(new URL('../../scenarios/', import.meta.url));
const FIXTURES = fileURLToPath(new URL('../fixtures/scenarios/', import.meta.url));
/**
 * Examples taken out of the viewer's list (the user's cleanup, F2, 2026-11-30), kept as fixtures
 * so they still run here and the coverage below still holds: the drawn and generated tracks and
 * the spin, retire and grip events live only in these now.
 */
const RETIRED = ['drawn-circuit-failures.json', 'drying-silverstone.json', 'f1-constructors-monza-long.json', 'f1-spec-silverstone.json',
  'gt3-laguna-seca-rolling.json', 'lab-equal-field.json', 'multiclass-silverstone.json'];
export const exampleFiles = [...readdirSync(DIR).filter((f) => f.endsWith('.json')).sort(), ...RETIRED.map((f) => `retired/${f}`)];
const pathOf = (f: string) => (f.startsWith('retired/') ? FIXTURES + f.slice(8) : DIR + f);
const readExample = (f: string) => JSON.parse(readFileSync(pathOf(f), 'utf8')) as Scenario;
const imageOf = (s: Scenario) => (s.track.type === 'png' ? decodeDataUrl(s.track.image) : undefined);
const run = (s: Scenario) => new Race(loadScenario(s, imageOf(s)).options).run();

/**
 * Contacts with a car that was already out and at rest (a wreck or a retired car): drivers
 * must steer round those. A regression check for the Phase 5 avoidance, which judged a wreck
 * by where the car was then, not where its line would be at the wreck (in the rain example the
 * line sweeps across the road into T2 and the field piled into a wreck at the edge).
 */
function wreckHits(r: Race): string[] {
  // Only wrecks that were already at rest a reaction time earlier: in a pile-up, a car that
  // came to rest half a second ago can't be avoided by the one right behind it. And only cars
  // still being driven: one spinning or crashing has no control left to steer round anything.
  const react = Math.round(1.5 / r.dt);
  const status = (k: number, x: number) => r.frames[k][x * FRAME_STRIDE + 4];
  const helpless = (k: number, x: number) => status(k, x) === STATUS.spin || status(k, x) === STATUS.crash;
  return r.events.filter((e) => {
    if (e.type !== 'contact') return false;
    const k = Math.max(0, Math.round(e.t / r.dt) - 2);
    const wreck = e.cars.find((x) => status(k, x) === STATUS.out && status(Math.max(0, k - react), x) === STATUS.out);
    return wreck !== undefined && !e.cars.some((x) => x !== wreck && helpless(k, x));
  }).map((e) => `${e.t.toFixed(1)} ${e.text}`);
}

/** Share `part` of `parts` (round robin over the sorted list); part 0 also checks the list's coverage. */
export function exampleTests(part: number, parts: number): void {
  describe('Phase 6: example scenarios', () => {
    if (part === 0) it('there are examples, covering every track type and event type', () => {
      const all = exampleFiles.map(readExample);
      expect(exampleFiles.length).toBeGreaterThanOrEqual(5);
      expect(new Set(all.map((s) => s.track.type))).toEqual(new Set(['generated', 'drawn', 'png', 'map']));
      expect(new Set(all.flatMap((s) => (s.events ?? []).map((e) => e.type)))).toEqual(new Set(['grip', 'spin', 'retire', 'safety-car']));
    });

    it.each(exampleFiles.filter((_, k) => k % parts === part))('%s validates and runs to completion', (f) => {
      const s = readExample(f);
      const res = parseScenario(readFileSync(pathOf(f), 'utf8'));
      expect(res.ok ? [] : res.errors.map(formatError)).toEqual([]);
      const r = run(s);
      expect(r.finished).toBe(true);
      // Somebody takes the flag, and the winner covered the full distance, unless the race ended
      // under a red flag (phase I: classified at the red, short of the distance).
      const winner = r.cars[r.order()[0]];
      expect(winner.finished).toBe(true);
      const atRed = r.events.some((e) => e.type === 'finish' && e.text.startsWith('The race ends under the red flag'));
      if (atRed) expect(winner.finishLaps).toBeLessThanOrEqual(s.race.laps);
      else expect(winner.finishLaps).toBe(s.race.laps);
      expect(wreckHits(r)).toEqual([]);
      // Every scripted event happened, on the lap it was set for.
      for (const e of s.events ?? []) {
        const logged = r.events.find((x) => x.type === e.type &&
          (e.type === 'grip' ? x.text.endsWith(`grip ${(e.value * 100).toFixed(0)}%`)
            : e.type === 'safety-car' ? x.text.startsWith('Safety car:') && x.lap === e.lap
            : r.name(x.cars[0]) === e.driver));
        expect(logged, `${e.type} on lap ${e.lap}`).toBeDefined();
        expect(logged!.lap).toBe(e.lap);
      }
    });
  });
}
