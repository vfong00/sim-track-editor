import { describe, expect, it } from 'vitest';
import { type DriverSpec, makeField, makeRng, Race } from '../src/core';
import { ownIncidentCount } from './incident-helpers';
import { lanes7, track7 } from './racing-helpers';

// Split from incidents.test.ts, one check per file so vitest runs them side by side (each is 32
// races, about 50 s: in one file they ran one after another and made it the longest file).
const field = (seed: number, n = 12, ratings: Partial<DriverSpec> = {}) =>
  makeField(n, makeRng(seed)).map((e) => ({ ...e, driver: { ...e.driver, ...ratings } }));
const race = (seed: number, laps = 10, ratings: Partial<DriverSpec> = {}) =>
  new Race({ track: track7, lanes: lanes7, entrants: field(seed, 12, ratings), laps, seed }).run();

describe('Phase 5: incident rates follow the driver', () => {
  // Incidents drivers bring on themselves (rooted in their own slide or mistake), summed over a
  // spread of fields: contact-caused ones depend as much on the other car and only add noise.
  // 16 seeds: on 6, one lucky draw (steady drivers bunching half their 30-seed incidents into
  // seeds 1–6) failed it while 30 seeds gave sloppy 2.8× steady.
  const SEEDS = Array.from({ length: 16 }, (_, k) => k + 1);
  const rate = (ratings: Partial<DriverSpec>) => SEEDS.reduce((sum, seed) => sum + ownIncidentCount(race(seed, 6, ratings)), 0);

  it('rise with risk-taking', () => {
    const careful = rate({ aggression: 0.15, bravery: 0.15 });
    const risky = rate({ aggression: 0.9, bravery: 0.9 });
    expect(risky).toBeGreaterThanOrEqual(1.3 * Math.max(1, careful));
  });
});
