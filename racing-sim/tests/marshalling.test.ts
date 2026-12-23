// Phase I: marshalling, flags and the stewards. Checks from the race log: red flag and restart,
// yellows for a crash, drive-throughs, the black flag, the classification with time penalties,
// determinism with flags on, and the schema.
//
// [slow]: several full races with flags on (about a minute in all).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FLAGS, loadScenario, Race, sectorTimes, type Scenario, validateScenario } from '../src/core';
import { RaceAt } from '../src/view/at';

const read = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../scenarios/${name}.json`, import.meta.url)), 'utf8')) as Scenario;
const YAS = read('f1-constructors-yas');
const LAGUNA = read('mx5-cup-laguna-seca');
const mk = (s: Scenario, seed: number, laps: number) => new Race(loadScenario({ ...s, seed, race: { ...s.race, laps } }).options);

/** The stewards' private calls, for scripting a verdict. */
type StewardsHack = { open: (ev: number, offence: string, car: number, cars: number[]) => unknown; decideNow: (c: unknown, p: number | 'drive', why: string) => void };

describe('phase I: marshalling and stewards [slow]', () => {
  it('three cars out at once: red flag, the field restarts in the order at the red, from a standing start', () => {
    const r = mk(YAS, 1, 6);
    let done = false, atRed: number[] = [], atRestart: number[] = [];
    while (!r.finished && r.t < 3600) {
      r.step();
      if (!done && r.t > 150) { done = true; for (const i of r.order().slice(5, 8)) r.crash(i); }
      if (r.marshals!.red && !atRed.length) atRed = r.order().filter((i) => !r.cars[i].dnf);
      if (r.restarts === 1 && !atRestart.length) atRestart = r.order().filter((i) => !r.cars[i].dnf);
    }
    expect(r.finished).toBe(true);
    const red = r.events.find((e) => e.type === 'flag' && e.text.startsWith('Red flag'));
    expect(red).toBeDefined();
    expect(atRestart.length).toBeGreaterThan(0);
    expect(atRestart).toEqual(atRed.filter((i) => atRestart.includes(i)));
    // The restart: lights out again after the red.
    expect(r.events.some((e) => e.type === 'start' && e.t > red!.t)).toBe(true);
    expect(r.marshals!.counts.red).toBe(1);
  }, 120_000);

  it('three cars out one after another: one call, the red flag, about 5 s after the first (tuning pass I-3, I-4, I-5)', () => {
    const r = mk(YAS, 1, 5);
    const T0 = 150, ids: number[] = [];
    let atRed: number[] = [], atRestart: number[] = [];
    while (!r.finished && r.t < 3600) {
      r.step();
      if (!ids.length && r.t > T0) ids.push(...r.order().slice(5, 8));
      if (ids.length && r.t < T0 + 5) ids.forEach((i, k) => { if (r.t > T0 + 1.5 * k && r.cars[i].status !== 'crash' && !r.cars[i].dnf) r.crash(i); });
      if (r.marshals!.red && !atRed.length) atRed = r.order();
      if (r.restarts === 1 && !atRestart.length) atRestart = r.order();
    }
    // I-3: no VSC or safety car on the way to the red.
    const calls = r.events.filter((e) => e.t > T0 && e.t < T0 + 30 && (/^(Red flag|Virtual safety car)/.test(e.text) || /^Safety car/.test(e.text)));
    expect(calls.map((e) => e.text.split(':')[0])).toEqual(['Red flag']);
    expect(calls[0].t - T0).toBeGreaterThan(FLAGS.decide);
    expect(calls[0].t - T0).toBeLessThan(15);
    // I-4: no passes in the crawl, and the restart takes the order at the red.
    const { from, to } = r.reds[0];
    expect(to).toBeGreaterThan(from);
    expect(r.events.filter((e) => e.type === 'pass' && e.t > from + 1.5 && e.t <= to)).toEqual([]);
    const alive = (o: number[]) => o.filter((i) => !r.cars[i].dnf);
    expect(alive(atRestart)).toEqual(alive(atRed));
    // I-5: the lap the red cut has no time, in the race, the viewer or the sectors; the others do.
    const end = new RaceAt(r, r.t);
    let cut = 0;
    r.cars.forEach((c, i) => {
      if (c.dnf) return;
      expect(c.lapTimes.length).toBe(c.finishLaps);
      c.lapTimes.forEach((t, n) => {
        const hit = c.crossTimes[n] < to && c.crossTimes[n + 1] > from;
        if (hit) { cut++; expect(t).toBe(Infinity); expect(sectorTimes(r, i)[n].some(Number.isNaN)).toBe(true); } else expect(t).toBeGreaterThan(60);
      });
      expect(end.lapTimes(i).map(Number.isFinite)).toEqual(c.lapTimes.map(Number.isFinite));
    });
    expect(cut).toBeGreaterThan(0);
  }, 120_000);

  it('a crash brings out a yellow in its sector', () => {
    const r = mk(YAS, 1, 3);
    let done = false, t0 = 0;
    while (!r.finished && r.t < 3600) {
      r.step();
      if (!done && r.t > 100) { done = true; t0 = r.t; r.crash(r.order()[3]); }
    }
    const M = r.marshals!;
    const flag = r.events.find((e) => e.type === 'flag' && /yellow/i.test(e.text) && e.t >= t0);
    expect(flag).toBeDefined();
    expect(flag!.t - t0).toBeLessThan(5);
    expect(M.counts.yellow + M.counts.double).toBeGreaterThan(0);
  }, 120_000);

  it('a drive-through is served without stopping; three penalties bring the black flag and a DSQ', () => {
    const r = mk(YAS, 1, 8);
    let k = 0, car = -1;
    while (!r.finished && r.t < 3600) {
      r.step();
      if (k < 3 && r.t > 100 + 60 * k) {
        const S = r.stewards as unknown as StewardsHack;
        if (car < 0) car = r.order()[2];
        S.decideNow(S.open(-1, 'collision', car, [car]), k === 0 ? 'drive' : 5, 'test');
        k++;
      }
    }
    const drive = r.pitStops.filter((p) => p.car === car && p.reason === 'drive-through');
    expect(drive.length).toBe(1);
    expect(drive[0].tGo - drive[0].tStop).toBe(0);
    const row = r.classification().find((x) => x.car === car)!;
    expect(row.status).toBe('dsq');
    expect(r.stewards!.black[car]).toBeTruthy();
    expect(r.events.some((e) => e.type === 'stewards' && e.cars[0] === car && e.text.startsWith('Black flag'))).toBe(true);
  }, 120_000);

  // Natural races: two dry MX-5 sprints and a Yas race.
  const natural = [mk(LAGUNA, 1, 6), mk(LAGUNA, 2, 6), mk(YAS, 2, 6)];
  for (const r of natural) while (!r.finished && r.t < 3600) r.step();

  it('the classification adds each car\'s time penalties, and orders finishers on the same lap by time', () => {
    for (const r of natural) {
      const cls = r.classification();
      for (const x of cls) {
        let sum = 0;
        for (const c of r.stewards!.cases) if (c.car === x.car && typeof c.penalty === 'number') sum += c.penalty;
        if (x.status !== 'dsq') expect(x.penalty).toBe(sum);
      }
      const fin = cls.filter((x) => x.status === 'finished');
      for (let k = 1; k < fin.length; k++) {
        if (fin[k].laps === fin[k - 1].laps) expect(fin[k].time).toBeGreaterThanOrEqual(fin[k - 1].time);
        else expect(fin[k].laps).toBeLessThan(fin[k - 1].laps);
      }
    }
  });

  it('every case is decided by the flag, and a penalty names the car and the reason', () => {
    for (const r of natural) {
      for (const c of r.stewards!.cases) {
        expect(Number.isNaN(c.decidedAt)).toBe(false);
        expect(c.verdict.length).toBeGreaterThan(0);
        if (typeof c.penalty === 'number' && c.penalty > 0) expect(c.car).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('is deterministic with flags on', () => {
    const again = mk(LAGUNA, 2, 6);
    while (!again.finished && again.t < 3600) again.step();
    const sig = (r: Race) => r.events.map((e) => `${e.t.toFixed(3)} ${e.type} ${e.text}`).join('\n');
    expect(sig(again)).toBe(sig(natural[1]));
  });
});

describe('phase I: scenario schema', () => {
  it('race.flags is on or off; rain above 1 needs flags on', () => {
    expect(validateScenario({ ...YAS, race: { ...YAS.race, flags: 'maybe' } }).length).toBeGreaterThan(0);
    expect(validateScenario({ ...YAS, race: { ...YAS.race, flags: 'off' } })).toEqual([]);
    const storm = read('f1-constructors-silverstone-storm');
    expect(validateScenario(storm)).toEqual([]);
    expect(validateScenario({ ...storm, race: { ...storm.race, flags: 'off' } }).some((e) => /flags on/.test(e.message))).toBe(true);
  });
});
