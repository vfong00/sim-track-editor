import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aquaplane, AQUA, isRainTyre, LEVELS, loadScenario, parseScenario, Race, type Scenario, settled, SPRAY, sprayFrom, Water, WATER, wetGrip } from '../src/core';

/**
 * Phase H rules (the user's rulings, 2026-12), read from the race log where they are about races:
 * heavy rain soaks the track in about five minutes; once it stops a line dries in 10–15 minutes of
 * racing while off the line stays wet longer; teams stop for slicks once the line is drying, not
 * all on the same lap; heavy rain at the start means a rolling start behind the safety car for two
 * laps; spray costs the follower and blinds an attack. Dry races are unchanged (the fingerprint
 * script, `baselines/phase-g`).
 */
const load = (name: string): Scenario => JSON.parse(readFileSync(`scenarios/${name}.json`, 'utf8'));

describe('phase H: tyres in the wet', () => {
  it('grip falls with water on every tyre; slicks best dry, inters in between, wets best deep', () => {
    for (const f of ['slick', 'inter', 'wet'] as const) for (let h = 0; h < 5; h += 0.25) expect(wetGrip(f, h + 0.25)).toBeLessThanOrEqual(wetGrip(f, h));
    expect(wetGrip('slick', 0)).toBeGreaterThan(wetGrip('inter', 0));
    expect(wetGrip('inter', 0.4)).toBeGreaterThan(Math.max(wetGrip('slick', 0.4), wetGrip('wet', 0.4)));
    expect(wetGrip('wet', 2)).toBeGreaterThan(wetGrip('inter', 2));
    expect(isRainTyre('inter') && isRainTyre('wet') && !isRainTyre('soft')).toBe(true);
  });

  it('aquaplaning: only fast through deep water, and treaded tyres clear more', () => {
    expect(aquaplane('slick', 3, AQUA.speed - 1)).toBe(1);
    expect(aquaplane('wet', AQUA.depth.wet - 0.1, 90)).toBe(1);
    expect(aquaplane('slick', 3, 80)).toBeLessThan(aquaplane('inter', 3, 80));
    expect(aquaplane('inter', 4, 80)).toBeLessThan(aquaplane('wet', 4, 80));
    expect(aquaplane('slick', 10, 200)).toBeGreaterThanOrEqual(AQUA.floor - 1e-9);
  });

  it('spray: only off a wet road, thinner further back and to the side, none past its reach', () => {
    expect(sprayFrom(0, 60, 20, 0)).toBe(0);
    expect(sprayFrom(2, 60, 20, 0)).toBeGreaterThan(sprayFrom(2, 60, 50, 0));
    expect(sprayFrom(2, 60, SPRAY.range + 1, 0)).toBe(0);
    expect(sprayFrom(2, 60, 20, 2 * SPRAY.side + 0.1)).toBe(0);
    expect(sprayFrom(2, 20, 20, 0)).toBeLessThan(sprayFrom(2, 60, 20, 0));
  });
});

describe('phase H: water on the road', () => {
  const o = loadScenario(load('gt3-laguna-seca')).options;
  it('heavy rain soaks the track in about five minutes (standing water on the line), not at once', () => {
    const w = new Water(o.track, o.lanes!.line, 0);
    let at2 = 0;
    for (let t = WATER.step; t <= 300; t += WATER.step) { w.step(0.9, WATER.step); if (Math.abs(t - 120) < 1e-9) at2 = w.lineMean(); }
    expect(at2).toBeLessThan(LEVELS.up[3]);
    expect(w.lineMean()).toBeGreaterThanOrEqual(LEVELS.up[3]);
    expect(w.lineMean()).toBeLessThan(settled(0.9));
  });
});

describe('phase H: a drying race (GT3 at Laguna Seca, light rain for six minutes)', () => {
  // Flags off (phase I): these check the rain and the lap times it makes, not yellows or the VSC.
  const scn = (seed: number): Scenario => { const s = load('gt3-laguna-seca-drying'); return { ...s, seed, race: { ...s.race, flags: 'off' } }; };
  const races = [1, 2].map((seed) => new Race(loadScenario(scn(seed)).options).run());

  it('the line dries in 10–15 minutes of racing after the rain stops; off the line stays wet longer', () => {
    for (const r of races) {
      const stop = r.rainLog.find((x) => x.rain === 0)!.t;
      const dry = r.rainLog.find((x) => x.t > stop && x.line < LEVELS.down[1])!;
      const mins = (dry.t - stop) / 60;
      expect(mins).toBeGreaterThan(7);
      expect(mins).toBeLessThan(17);
      // When the line is dry enough for slicks, off it is still wet.
      const slick = r.rainLog.find((x) => x.t > stop && x.line < 0.15)!;
      expect(slick.road).toBeGreaterThan(2 * slick.line);
      expect(r.events.some((e) => e.type === 'weather' && /Dry line/.test(e.text))).toBe(true);
    }
  });

  it('wet laps are slower than dry ones', () => {
    for (const r of races) for (const c of r.cars) {
      if (c.lapTimes.length < 20) continue;
      expect(c.lapTimes[2]).toBeGreaterThan(1.08 * c.lapTimes[19]);
    }
  });

  it('everyone starts on rain tyres and stops for slicks once the rain has stopped, not all on one lap', () => {
    for (const r of races) {
      const stop = r.rainLog.find((x) => x.rain === 0)!.t;
      const starts = r.stratLog.filter((x) => x.why === 'start');
      expect(starts.every((x) => isRainTyre(x.stints[0].compound))).toBe(true);
      const toSlicks = r.pitStops.filter((p) => /slicks/.test(p.reason));
      // With most of the race still to go once the line is dry, nearly all stop.
      expect(toSlicks.length).toBeGreaterThanOrEqual(r.cars.length - 2);
      for (const p of toSlicks) expect(p.tIn).toBeGreaterThan(stop);
      expect(new Set(toSlicks.map((p) => p.lap)).size).toBeGreaterThanOrEqual(2);
    }
  });

  it('the line the cars drive moves off the dry line in the wet (the race logs a line level)', () => {
    for (const r of races) expect(r.events.filter((e) => e.type === 'weather').length).toBeGreaterThanOrEqual(3);
  });

  it('the same seed gives the same wet race', () => {
    const again = new Race(loadScenario(scn(1)).options).run();
    expect(JSON.stringify(again.rainLog)).toBe(JSON.stringify(races[0].rainLog));
    expect(JSON.stringify(again.events)).toBe(JSON.stringify(races[0].events));
  });
});

describe('phase H: heavy rain at the start', () => {
  it('a rolling start behind the safety car for two laps, and nobody slides off forming up', () => {
    const r = new Race(loadScenario(load('mx5-cup-laguna-seca-wet')).options);
    while (r.t < 60) r.step();
    expect(r.events.some((e) => e.type === 'start' && /Rolling/.test(e.text))).toBe(true);
    expect(r.events.some((e) => e.type === 'safety-car' && /heavy rain/.test(e.text))).toBe(true);
    expect(r.events.filter((e) => e.type === 'spin' || e.type === 'off' || e.type === 'slide')).toEqual([]);
  });
});

describe('phase H: the scenario schema', () => {
  const base = load('gt3-laguna-seca');
  const errs = (weather: unknown) => { const r = parseScenario({ ...base, weather }); return r.ok ? [] : r.errors; };
  it('accepts rain by lap or minute and rejects what it can not run', () => {
    expect(errs({ rain: [{ lap: 1, rain: 0.5 }, { minute: 6, rain: 0 }], water: 1 })).toEqual([]);
    expect(errs({ rain: [{ lap: 1, rain: 1.6 }] }).length).toBeGreaterThan(0); // above 1 only with flags on (phase I): marshalling.test.ts
    expect(errs({ rain: [{ lap: 1, minute: 2, rain: 0.5 }] }).length).toBeGreaterThan(0);
    expect(errs({ rain: [{ rain: 0.5 }] }).length).toBeGreaterThan(0);
    expect(errs({ rain: [{ lap: 99, rain: 0.5 }] }).length).toBeGreaterThan(0);
    expect(errs({ rain: [{ lap: 1, rain: 0.5 }], water: 7 }).length).toBeGreaterThan(0);
    expect(errs({ rain: Array.from({ length: 51 }, () => ({ minute: 1, rain: 0.1 })) }).length).toBeGreaterThan(0);
  });
});
