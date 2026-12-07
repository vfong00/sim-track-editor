import { describe, expect, it } from 'vitest';
import { COMPOUNDS, FRAME_STRIDE as F, laneOfS, loadScenario, pitGeometry, pitLimit, Race, type Scenario, STOP } from '../src/core';

/**
 * Phase G rules (the user's, 2026-12), read from the race log: stops go down the track's real pit
 * lane; the speed limit holds in the limit zone; nobody touches a car in the pit lane; a car out of
 * the pits keeps to its side of the exit line; with the two-compound rule every finisher uses two
 * compounds; a puncture sends the car to the pits. Short F1 races at Monza on tyres worn 5× faster,
 * so every race has stops in it.
 */
const scenario = (seed: number, extra: Partial<Scenario['race']> = {}): Scenario => ({
  version: 1, name: 'Pit stops', seed,
  track: { type: 'map', name: 'monza' },
  race: { laps: 8, tyreWear: 5, twoCompounds: true, ...extra },
  cars: [{ id: 'f1', preset: 'f1' }],
  field: { count: 10, car: 'f1' },
});
const SEEDS = [1, 2, 3];
const races = SEEDS.map((seed) => new Race(loadScenario(scenario(seed)).options).run());
const g = pitGeometry(races[0].track)!;

describe('phase G: pit stops', () => {
  it('Monza has a pit lane, and every race has stops and finishes', () => {
    expect(g).not.toBeNull();
    for (const r of races) {
      expect(r.finished).toBe(true);
      expect(r.pitStops.length).toBeGreaterThanOrEqual(r.cars.length / 2);
    }
  });

  it('a stop runs in order: in, stationary, go, out; the car leaves on the new compound', () => {
    for (const r of races) {
      for (const p of r.pitStops) {
        if (!(p.tOut > 0)) continue; // still in the lane at the flag
        expect(p.tIn).toBeLessThan(p.tStop);
        expect(p.tStop).toBeLessThan(p.tGo);
        expect(p.tGo).toBeLessThan(p.tOut);
        const still = p.tGo - p.tStop;
        expect(still).toBeGreaterThan(STOP.f1.mean - 4 * STOP.f1.sd);
        expect(still).toBeLessThan(STOP.f1.mean + 4 * STOP.f1.sd + STOP.slowF1[1]);
        expect(COMPOUNDS[p.to]).toBeDefined();
      }
    }
  });

  it('pit cars are logged in the lane (s < 0) and hold the speed limit in the limit zone', () => {
    const lim = pitLimit('f1');
    let inZone = 0;
    for (const r of races) {
      for (const f of r.frames) {
        for (let i = 0; i < r.cars.length; i++) {
          const s = f[i * F];
          if (s >= 0) continue;
          const p = laneOfS(s);
          expect(p).toBeGreaterThanOrEqual(g.pIn - 1);
          expect(p).toBeLessThanOrEqual(g.pOut + 1);
          if (p >= g.limitFrom && p <= g.limitTo) {
            inZone++;
            expect(f[i * F + 2]).toBeLessThanOrEqual(lim + 0.1); // a limiter's tolerance (and the log's float32)
          }
        }
      }
    }
    expect(inZone).toBeGreaterThan(0);
  });

  it('no contact with a car in the pit lane', () => {
    for (const r of races) {
      for (const e of r.events.filter((x) => x.type === 'contact')) {
        const k = Math.round(e.t / r.dt);
        for (const i of e.cars) expect(r.frames[k][i * F], e.text).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('out of the pits, the car keeps to its side of the exit line for 100 m', () => {
    let checked = 0;
    for (const r of races) {
      const L = r.track.length;
      for (const p of r.pitStops) {
        if (!(p.tOut > 0)) continue;
        const o = p.car * F;
        for (let k = Math.ceil(p.tOut / r.dt); k < r.frames.length; k++) {
          const s = r.frames[k][o];
          if (s < 0) continue;
          if (((s - g.sOut + L) % L) > 100) break;
          expect(r.frames[k][o + 1] * g.sideOut, `${r.name(p.car)} at ${k * r.dt}`).toBeGreaterThan(0);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('with the two-compound rule, every finisher has used two compounds', () => {
    for (const r of races) {
      for (const c of r.cars) {
        if (c.dnf) continue;
        const start = r.stratLog.find((e) => e.car === c.idx && e.why === 'start')!;
        const used = new Set([start.stints[0].compound, ...r.pitStops.filter((p) => p.car === c.idx && p.tStop > 0).map((p) => p.to)]);
        expect(used.size, r.name(c.idx)).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('a punctured car with laps to go limps to its box and changes tyres', () => {
    // Worn-tyre punctures are rare now teams stop first: give cars one, mid-race (Race.puncture is
    // the same call the race makes from wear or an off).
    let n = 0;
    for (const seed of [4, 5]) {
      const r = new Race(loadScenario(scenario(seed, { twoCompounds: false })).options);
      while (r.t < 150) r.step();
      for (const c of r.cars.slice(0, 3)) if (!r.cars[c.idx].inPit) (r as unknown as { puncture(c: unknown, where: string, how: string): void }).puncture(c, 'in a test', 'from a test');
      r.run();
      for (const e of r.events.filter((x) => x.type === 'puncture')) {
        expect(e.text).toMatch(/limps to the pits/);
        n++;
        const i = e.cars[0];
        if (r.cars[i].dnf) continue; // crashed on the way
        const stop = r.pitStops.find((p) => p.car === i && p.tIn > e.t - 1);
        expect(stop, e.text).toBeDefined();
        expect(stop!.reason, e.text).toBe('puncture');
        expect(stop!.tStop, e.text).toBeGreaterThan(0);
        expect(r.cars[i].finished, e.text).toBe(true);
      }
    }
    expect(n).toBeGreaterThanOrEqual(4);
  });

  it('the same seed gives the same race, stops included', () => {
    const b = new Race(loadScenario(scenario(1)).options).run();
    const a = races[0];
    expect(b.frames.length).toBe(a.frames.length);
    for (let k = 0; k < a.frames.length; k += 5) expect(Buffer.from(b.frames[k].buffer).equals(Buffer.from(a.frames[k].buffer))).toBe(true);
    expect(JSON.stringify(b.pitStops)).toBe(JSON.stringify(a.pitStops));
  });

  it('strategy off: no stops and no plans', () => {
    const r = new Race(loadScenario(scenario(1, { strategy: false, laps: 3 })).options).run();
    expect(r.pitStops.length).toBe(0);
    expect(r.stratLog.length).toBe(0);
  });
});
