import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTrack, lineJobs, loadScenario, Race, type Scenario, solveLineJob } from '../src/core';
import { useLineStore } from '../src/core/track/linecache';
import { installLineStore } from '../src/cli/line-store';

/**
 * The viewer solves a scenario's lines in workers before the race starts, from `lineJobs`. A line
 * missing from that list is solved in the middle of a step, on the page's thread: a frozen page.
 */
describe('the lines a scenario needs', () => {
  const scenario = (name: string, change: Partial<Scenario> = {}): Scenario =>
    ({ ...JSON.parse(readFileSync(join(__dirname, `../scenarios/${name}.json`), 'utf8')), ...change });
  // Solving isn't what is tested: any smooth line does, so a stand-in keeps this quick.
  const asked = new Set<string>();
  const kinds = () => [...asked].map((k) => k.slice(0, 3));
  beforeAll(() => useLineStore({ get: (key, n) => { asked.add(key); return new Float64Array(n); }, set: () => {} }));
  afterAll(() => { useLineStore(null); installLineStore(import.meta.url, '../src/core'); });

  /** Line keys the race asks for that the scenario's list doesn't cover, running it for `until` s. */
  function missed(s: Scenario, until: number): string[] {
    asked.clear();
    const jobs = lineJobs(s), listed = buildTrack(s.track);
    asked.clear();
    for (const j of jobs) solveLineJob(listed, j, s.physics);
    const have = new Set(asked);
    asked.clear();
    // A track of its own, so nothing comes from the caches the list just filled.
    new Race(loadScenario(s).options).run(until);
    return [...asked].filter((k) => !have.has(k));
  }

  it('lists the dry line of every class', () => {
    const s = scenario('multiclass-nordschleife', { track: { type: 'generated', seed: 7 } });
    expect(missed(s, 1)).toEqual([]);
    expect(kinds().filter((k) => k === 'fas').length).toBe(lineJobs(s).length - 1);
  });

  it('lists each car\'s wet lines, as the road gets wetter', () => {
    const s = scenario('f1-constructors-silverstone-wet', { weather: { rain: [{ lap: 1, rain: 1 }], water: 0.1 } });
    expect(missed(s, 240)).toEqual([]);
    expect(kinds().filter((k) => k === 'wet').length).toBeGreaterThan(10);
  });

  it('lists wet lines at the grip a scripted change leaves', () => {
    const s = scenario('mx5-cup-laguna-seca-wet', { weather: { rain: [{ lap: 1, rain: 0.8 }], water: 1 }, events: [{ lap: 1, type: 'grip', value: 0.9 }] });
    expect(missed(s, 60)).toEqual([]);
    expect(lineJobs(s).filter((j) => j.grip === 0.9).length).toBeGreaterThan(0);
  });

  it('lists no wet lines without weather', () => {
    expect(lineJobs(scenario('f1-constructors-silverstone')).every((j) => j.level === 0)).toBe(true);
  });
});
