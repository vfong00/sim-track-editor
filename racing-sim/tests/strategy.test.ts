import { describe, expect, it } from 'vitest';
import { COMPOUNDS, lapAt, pickPlan, plans, PUSH, STRAT, type StrategyModel } from '../src/core';

/**
 * Phase G's team planner, on a made-up car: an F1-like lap, a set of hards lasting about 40 laps.
 * Plans are best first, keep every set under the stint cap (the last one may run STRAT.flagLaps
 * past it), honour the stop limit and the two-compound rule, and saving costs time but tyre.
 */
const m: StrategyModel = {
  lap: 80,
  sens: 2.5,
  wear: { soft: 0.0225 / COMPOUNDS.soft.life, medium: 0.0225 / COMPOUNDS.medium.life, hard: 0.0225, inter: 0.0225 / COMPOUNDS.inter.life, wet: 0.0225 / COMPOUNDS.wet.life },
  pitLoss: 21,
  outLap: { soft: 0.5, medium: 0.8, hard: 1.2, inter: 0.8, wet: 0.8 },
};
const wearOf = (s: { compound: keyof typeof m.wear; laps: number; push: number }) => s.laps * m.wear[s.compound] * PUSH.wear[s.push + 2];

describe('phase G: strategy', () => {
  it('softer compounds are quicker new and wear faster', () => {
    expect(lapAt(m, 'soft', 0)).toBeLessThan(lapAt(m, 'medium', 0));
    expect(lapAt(m, 'medium', 0)).toBeLessThan(lapAt(m, 'hard', 0));
    expect(m.wear.soft).toBeGreaterThan(m.wear.medium);
  });

  it('pushing is quicker and wears the tyres more; saving the other way', () => {
    for (let k = 1; k < 5; k++) {
      expect(PUSH.lap[k]).toBeLessThan(PUSH.lap[k - 1]);
      expect(PUSH.wear[k]).toBeGreaterThan(PUSH.wear[k - 1]);
    }
    expect(lapAt(m, 'hard', 0.3, 1)).toBeLessThan(lapAt(m, 'hard', 0.3, -1));
  });

  it('plans are best first, cover the race, keep sets under the cap and the stops under the limit', () => {
    const laps = 40, all = plans(m, laps);
    expect(all.length).toBeGreaterThan(5);
    for (let k = 1; k < all.length; k++) expect(all[k].time).toBeGreaterThanOrEqual(all[k - 1].time);
    for (const p of all) {
      expect(p.stints.reduce((a, s) => a + s.laps, 0)).toBe(laps);
      expect(p.stints.length - 1).toBeLessThanOrEqual(STRAT.maxStops);
      p.stints.forEach((s, k) => {
        const extra = k === p.stints.length - 1 ? STRAT.flagLaps * m.wear[s.compound] * PUSH.wear[s.push + 2] : 0;
        expect(wearOf(s)).toBeLessThanOrEqual(STRAT.stintCap + extra + 1e-9);
      });
    }
  });

  it('the two-compound rule: every plan uses two compounds', () => {
    for (const p of plans(m, 40, { twoCompounds: true })) expect(new Set(p.stints.map((s) => s.compound)).size).toBeGreaterThanOrEqual(2);
    // A no-stop race is allowed without the rule, on a set that lasts.
    expect(plans(m, 30).some((p) => p.stints.length === 1)).toBe(true);
  });

  it('a short race needs no stop: the best plan is one set (strategy is then the push level)', () => {
    const best = plans(m, 10)[0];
    expect(best.stints.length).toBe(1);
  });

  it('the start pick stays within STRAT.spread of the best, and teams can differ', () => {
    const all = plans(m, 40, { twoCompounds: true });
    const picks = new Set<string>();
    for (let u = 0; u < 1; u += 0.1) {
      const p = pickPlan(all, u)!;
      expect(p.time).toBeLessThanOrEqual(all[0].time + STRAT.spread);
      picks.add(p.stints.map((s) => s.compound).join());
    }
    expect(picks.size).toBeGreaterThan(1);
  });
});
