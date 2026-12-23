import { describe, expect, it } from 'vitest';
import { AVERAGE_DRIVER, CAR_PRESETS, type CarSpec, type DriverStyle, FUEL, fuelMass, identicalField, NEUTRAL_STYLE, Race, type RaceOptions, TYRE, TYRE_LOG_EVERY, tempGrip, wearGrip } from '../src/core';
import { lanes7, mean, track7 } from './racing-helpers';

/**
 * Phase E: tyres and fuel. Rule checks, all read from the race log (`tyreLog`, lap times), with
 * F1 cars on the generated track the Phase 4 checks use. The design agreed with the user:
 * a set of tyres is about finished after an hour of racing; cold tyres off a standing start;
 * styles' long-run cost is the tyres; fuel makes the car lighter through the race.
 */
const { label: _label, ...f1Preset } = CAR_PRESETS.f1;
const F1: CarSpec = { id: 'f1', ...f1Preset, preset: 'f1' };

function solo(style: DriverStyle, laps: number, tyres: RaceOptions['tyres'] = {}, seed = 1): Race {
  const [e] = identicalField(1, { ...AVERAGE_DRIVER, consistency: 1 });
  e.car = F1;
  e.driver = { ...e.driver, style };
  return new Race({ track: track7, lanes: lanes7, entrants: [e], laps, seed, incidentRate: 0, tyres }).run();
}
/** Car i's [temperature, wear, fuel, grip] in each tyre log sample. */
const samples = (r: Race, i = 0) => r.tyreLog.map((g) => [g[i * 4], g[i * 4 + 1], g[i * 4 + 2], g[i * 4 + 3]]);
const lastOf = (r: Race, i = 0) => samples(r, i)[r.tyreLog.length - 1];

describe('tyres and fuel (phase E)', () => {
  it('the log holds together: wear only grows, fuel only falls, grip is the temperature window times the wear curve', () => {
    const r = solo(NEUTRAL_STYLE, 4);
    const s = samples(r);
    expect(s.length).toBeGreaterThan(10);
    for (let k = 1; k < s.length; k++) {
      expect(s[k][1]).toBeGreaterThanOrEqual(s[k - 1][1]);
      expect(s[k][2]).toBeLessThanOrEqual(s[k - 1][2]);
      expect(s[k][3]).toBeCloseTo(tempGrip(s[k][0]) * wearGrip(s[k][1]), 5);
    }
    // One sample every TYRE_LOG_EVERY ticks from the start.
    expect(r.tyreLog.length).toBe(Math.floor((r.frames.length - 1) / TYRE_LOG_EVERY) + 1);
  });

  it("a car's own tyre wear scales its wear, and its team plans with it (tuning pass, G-5)", () => {
    const run = (tyreWear?: number) => {
      const [e] = identicalField(1, { ...AVERAGE_DRIVER, consistency: 1 });
      e.car = tyreWear === undefined ? F1 : { ...F1, tyreWear };
      return new Race({ track: track7, lanes: lanes7, entrants: [e], laps: 4, seed: 1, incidentRate: 0, tyres: {}, strategy: {} });
    };
    const base = run(), kind = run(0.85), hard = run(1.15);
    // The plan's wear per lap, before the start.
    const planned = (r: Race) => r.cars[0].strat!.model.wear.hard;
    expect(planned(kind) / planned(base)).toBeCloseTo(0.85, 6);
    expect(planned(hard) / planned(base)).toBeCloseTo(1.15, 6);
    // The wear driven: the pace and push may differ a little, so only roughly in proportion.
    const wear = [kind, base, hard].map((r) => lastOf(r.run())[1]);
    expect(wear[0] / wear[1]).toBeGreaterThan(0.78);
    expect(wear[0] / wear[1]).toBeLessThan(0.92);
    expect(wear[2] / wear[1]).toBeGreaterThan(1.08);
    expect(wear[2] / wear[1]).toBeLessThan(1.22);
  });

  it('cold off a standing start, in the window within two and a half minutes', () => {
    const r = solo(NEUTRAL_STYLE, 6);
    const s = samples(r);
    expect(s[0][0]).toBe(TYRE.formation);
    expect(s[0][3]).toBeLessThan(0.97);
    const k = Math.floor(150 / r.dt / TYRE_LOG_EVERY);
    expect(s[k][0]).toBeGreaterThanOrEqual(TYRE.lo);
  });

  it('a set is about finished after an hour, and the car is lighter for the fuel it burns', () => {
    // At four times the wear a set lasts a quarter of an hour: the share used by the flag against
    // the share of that quarter hour raced (within the spread styles and traffic give it).
    const r = solo(NEUTRAL_STYLE, 8, { wear: 4 });
    const s = samples(r);
    const expected = r.t / (15 * 60);
    expect(expected).toBeLessThan(0.9);
    expect(s[s.length - 1][1]).toBeGreaterThan(0.7 * expected);
    expect(s[s.length - 1][1]).toBeLessThan(1.4 * expected);
    expect(s[0][2]).toBeGreaterThan(s[s.length - 1][2]);
    expect(fuelMass(s[0][2])).toBeGreaterThan(fuelMass(s[s.length - 1][2]));
    expect(fuelMass(FUEL.specMinutes)).toBeCloseTo(1, 12);
  }, 120000);

  it('a lone car\'s laps get slower as the tyres wear and quicker as the fuel burns', () => {
    // Laps 6–8 (tyres warm) against the last three, with only wear (no fuel to burn) and only
    // fuel (no wear).
    const wearOnly = solo(NEUTRAL_STYLE, 16, { fuel: 0, wear: 6 }).cars[0].lapTimes;
    const fuelOnly = solo(NEUTRAL_STYLE, 16, { fuel: 30, wear: 0 }).cars[0].lapTimes;
    const trend = (l: number[]) => mean(l.slice(-3)) - mean(l.slice(5, 8));
    expect(trend(wearOnly)).toBeGreaterThan(0.05);
    expect(trend(fuelOnly)).toBeLessThan(-0.05);
  }, 120000);

  it('styles\' long-run cost: a late braker and an aggressive throttle wear the tyres more than an early, smooth driver', () => {
    const wear = (style: DriverStyle) => lastOf(solo(style, 6))[1];
    const late = wear({ ...NEUTRAL_STYLE, braking: 1 }), early = wear({ ...NEUTRAL_STYLE, braking: 0 });
    const aggr = wear({ ...NEUTRAL_STYLE, throttle: 1 }), smooth = wear({ ...NEUTRAL_STYLE, throttle: 0 });
    expect(late).toBeGreaterThan(early * 1.03);
    expect(aggr).toBeGreaterThan(smooth * 1.03);
  }, 120000);

  it('a hotter track runs hotter tyres', () => {
    const temp = (trackTemp: number) => mean(samples(solo(NEUTRAL_STYLE, 4, { trackTemp })).slice(-40).map((x) => x[0]));
    expect(temp(45)).toBeGreaterThan(temp(15) + 10);
  }, 120000);

  it('following in dirty air runs the tyres hotter and wears them more than running alone [slow]', () => {
    // A quicker car held up behind one 4% slower (passing made hard: no tow, no aggression),
    // against a car alone at the slower car's pace (the same speeds in clean air: held up, the
    // quicker car works its tyres less than at its own pace, which hides the dirty air). Its tyres
    // at the flag.
    const field = (n: number) => {
      const e = identicalField(n, { ...AVERAGE_DRIVER, consistency: 1, aggression: 0 });
      for (const x of e) x.car = F1;
      e[0].driver = { ...e[0].driver, pace: e[0].driver.pace * 0.96 };
      return e;
    };
    let hotter = 0, races = 0;
    for (const seed of [1, 2, 3, 4]) {
      const two = new Race({ track: track7, lanes: lanes7, entrants: field(2), laps: 8, seed, incidentRate: 0, physics: { slipstream: 0 } }).run();
      const alone = new Race({ track: track7, lanes: lanes7, entrants: [field(1)[0]], laps: 8, seed, incidentRate: 0, physics: { slipstream: 0 } }).run();
      const a = lastOf(two, 1), b = lastOf(alone, 0);
      console.log(`seed ${seed}: following ${a[0].toFixed(1)} °C, wear ${(a[1] * 100).toFixed(2)}%, stuck ${two.stats().stuckTime.toFixed(0)} s; alone ${b[0].toFixed(1)} °C, ${(b[1] * 100).toFixed(2)}%`);
      races++;
      if (a[1] > b[1] && a[0] > b[0]) hotter++;
    }
    expect(hotter).toBe(races);
  }, 300000);

  it('off (tyres: false) is the phase D car: fresh tyres all race, no fuel, nothing logged', () => {
    const r = solo(NEUTRAL_STYLE, 2, false);
    expect(r.tyreLog.length).toBe(0);
    expect(r.replans).toBe(0);
  });
});
