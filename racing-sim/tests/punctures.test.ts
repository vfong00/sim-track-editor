import { describe, expect, it } from 'vitest';
import { CAR_WIDTH, FRAME_STRIDE, loadScenario, PUNCTURE, Race, type Scenario, STATUS, TYRE_LOG_EVERY } from '../src/core';
import { RUBBER_LIFE, sparksAt } from '../src/view/effects';

/**
 * Phase E2 rules (the user's, 2026-11-29), read from the race log over several seeds: punctures
 * come from deep wear (never below PUNCTURE.from worn) or from going off the road; before the last
 * lap the car retires, on it the driver pushes on to the flag; a retiring car parks off the road.
 * Short races on tyres worn 20× faster, so every race has worn-out tyres in it.
 */
const scenario = (seed: number): Scenario => ({
  version: 1, name: 'Worn out', seed,
  track: { type: 'generated', seed: 7, width: 14 },
  race: { laps: 8, tyreWear: 20 },
  cars: [{ id: 'standard' }],
  field: { count: 12, car: 'standard' },
});
const SEEDS = [1, 2, 3, 4, 5, 6];
const races = SEEDS.map((seed) => new Race(loadScenario(scenario(seed)).options).run());

describe('phase E2: punctures', () => {
  const all = races.flatMap((r) => r.events.filter((e) => e.type === 'puncture').map((e) => ({ r, e })));

  it('happen on worn-out tyres (and the races still finish)', () => {
    expect(all.length).toBeGreaterThanOrEqual(4);
    for (const r of races) expect(r.finished).toBe(true);
  });

  it('from wear: never below PUNCTURE.from worn', () => {
    for (const { r, e } of all.filter(({ e }) => / on worn tyres /.test(e.text))) {
      const k = Math.floor(e.t / r.dt / TYRE_LOG_EVERY) + 1;
      const log = r.tyreLog[Math.min(k, r.tyreLog.length - 1)];
      expect(log[e.cars[0] * 4 + 1], e.text).toBeGreaterThan(PUNCTURE.from);
    }
  });

  it('off the road: caused by the off', () => {
    for (const { r, e } of all.filter(({ e }) => / off the road /.test(e.text))) expect(r.events[e.cause!].type).toBe('off');
  });

  it('on the last lap the driver finishes; a lap earlier only if it still beats someone; else it retires', () => {
    let retired = 0, pushed = 0;
    for (const { r, e } of all) {
      const i = e.cars[0];
      // The lap the punctured car was on (its own, from its line crossings).
      const ownLap = r.cars[i].crossTimes.filter((t) => t <= e.t).length;
      if (/last lap, pushes on/.test(e.text)) {
        pushed++;
        // On a punctured tyre it may still crash on the way (phase G races: Reyes, seed 5).
        if (r.events.some((x) => x.type === 'crash' && x.cars[0] === i && x.t >= e.t)) continue;
        expect(r.cars[i].finished, e.text).toBe(true);
        expect(r.cars[i].dnf).toBe(false);
      } else if (/limps on, still ahead of /.test(e.text)) {
        expect(ownLap, e.text).toBe(r.laps - 1);
        expect(r.cars[i].finished, e.text).toBe(true);
      } else {
        expect(ownLap, e.text).toBeLessThan(r.laps);
        retired++;
        const ret = r.events.find((x) => x.type === 'retire' && x.cars[0] === i);
        expect(ret?.text, e.text).toMatch(/retires with a puncture at /);
        expect(r.events[ret!.cause!]).toBe(e);
      }
    }
    expect(retired).toBeGreaterThan(0);
    expect(pushed).toBeGreaterThan(0);
  });

  it('every retired car (not stuck) comes to rest off the road, clear of the edge', () => {
    let n = 0;
    for (const r of races) {
      for (const e of r.events.filter((x) => x.type === 'retire' && !/is stuck/.test(x.text))) {
        const i = e.cars[0];
        // The first frame the car is out (at rest).
        const k = r.frames.findIndex((f, j) => r.dt * j > e.t && f[i * FRAME_STRIDE + 4] === STATUS.out);
        expect(k, e.text).toBeGreaterThan(0);
        expect(Math.abs(r.frames[k][i * FRAME_STRIDE + 1]), e.text).toBeGreaterThan(r.track.width / 2 + CAR_WIDTH);
        n++;
      }
    }
    expect(n).toBeGreaterThan(0);
  });

  it('no punctures without tyres (qualifying runs, phase D cars)', () => {
    const r = new Race({ ...loadScenario(scenario(1)).options, tyres: false }).run();
    expect(r.events.filter((e) => e.type === 'puncture')).toEqual([]);
  });

  it('the viewer shows it: rubber thrown at the moment, then rim sparks while the car still rolls', () => {
    const { r, e } = all[0];
    const mine = (t: number) => sparksAt(r, t).filter((s) => !r.events.some((x) => x.type === 'contact' && Math.abs(x.t - t) < 1));
    expect(sparksAt(r, e.t - 0.05).some((s) => s.rubber)).toBe(false);
    expect(mine(e.t + 0.2).some((s) => s.rubber)).toBe(true);
    expect(mine(e.t + 0.2).some((s) => !s.rubber)).toBe(true);
    expect(sparksAt(r, e.t + RUBBER_LIFE + 0.05).some((s) => s.rubber)).toBe(false);
    // A car that retired with its puncture goes quiet once parked (limpers keep sparking past the flag).
    const ret = all.find(({ r, e }) => r.events.some((x) => x.type === 'retire' && x.cause === r.events.indexOf(e)));
    expect(ret).toBeDefined();
    const i = ret!.e.cars[0], fr = ret!.r.frames;
    const k = fr.findIndex((f, n) => n * ret!.r.dt > ret!.e.t && f[i * FRAME_STRIDE + 4] >= STATUS.out);
    expect(k).toBeGreaterThan(0);
    const near = (s: { p: { x: number; y: number } }) => {
      const o = i * FRAME_STRIDE, c = ret!.r.track.toXY(fr[k][o], fr[k][o + 1]);
      return Math.hypot(s.p.x - c.x, s.p.y - c.y) < 6;
    };
    expect(sparksAt(ret!.r, k * ret!.r.dt + 1).filter(near)).toEqual([]);
  });
});
