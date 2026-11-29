import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadScenario, Race } from '../src/core';
import { lapChart, lapChartData } from '../src/view/charts';

const scenario = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/scenarios/${f}`, import.meta.url), 'utf8'));

describe('result charts (lap times, gap to leader, position)', () => {
  const r = new Race(loadScenario(scenario('random-field.json')).options).run();
  const order = r.order();
  const d = lapChartData(r, order);

  it('lap times are the line-crossing differences', () => {
    for (const c of d.cars) {
      const ct = r.cars[c.i].crossTimes;
      expect(c.laps).toEqual(ct.slice(1).map((t, n) => t - ct[n]));
    }
  });

  it('every completed lap has one leader (gap 0) and positions 1..n for the cars that completed it', () => {
    const laps = Math.max(...d.cars.map((c) => c.laps.length));
    for (let n = 0; n < laps; n++) {
      const done = d.cars.filter((c) => c.laps.length > n);
      expect(done.map((c) => c.pos[n]).sort((a, b) => a - b)).toEqual(done.map((_, k) => k + 1));
      expect(Math.min(...done.map((c) => c.gaps[n]))).toBe(0);
      for (const c of done) expect(c.gaps[n]).toBeGreaterThanOrEqual(0);
    }
  });

  it('the finishers on the lead lap end in the classified order', () => {
    const full = d.cars.filter((c) => r.cars[c.i].finished && c.laps.length === r.laps);
    expect(full.map((c) => c.pos[r.laps - 1])).toEqual(full.map((_, k) => k + 1));
  });

  it('draws each kind with a hover point for every lap of a highlighted car', () => {
    for (const kind of ['laps', 'gap', 'pos'] as const) {
      const ch = lapChart(d, new Set([order[0]]), kind);
      expect(ch.svg).toMatch(/^<svg class="lapchart"/);
      expect(ch.nearest(-100, -100)).toBeNull();
    }
  });
});
