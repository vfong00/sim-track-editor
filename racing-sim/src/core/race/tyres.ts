import { hypot } from '../fmath';
import { type CarModel, type DriverStyle, NO_EFFECTS } from '../physics/model';
import type { LanePlans } from './lanes';

/**
 * Tyres and fuel (phase E).
 *
 * One tyre state per car: a temperature and the share of the tread used. Grip is a temperature
 * window (cold or hot tyres grip less) times a wear curve that falls slowly and then, past
 * CLIFF, quickly: the default compound is about finished after an hour of racing (the user's
 * ruling: an hour is the longest race to spectate, so a 10-minute race fades only a little).
 *
 * Heat comes from tyre work: the share of the grip in use, cubed (driving near the limit costs
 * far more than driving under it), times speed, plus sliding, plus the downforce lost in dirty
 * air (a point-mass car doesn't slide its front tyres in a wake, so the lost downforce stands in
 * for it). It cools toward the track temperature, faster at speed. Wear follows the same work,
 * faster on overheated tyres, plus a flat spot for each lock-up.
 *
 * Both are calibrated per car class and track from the class's clean-air lap at a reference
 * race pace (`tyreCalibration`): that lap holds the tyres mid-window at the reference track
 * temperature and uses a tyre's life in LIFE seconds. So styles and traffic move tyres away
 * from the reference, not the track or the class.
 *
 * Fuel is minutes of running at the reference lap's engine work; an hour's fuel weighs FUEL.mass of
 * the empty car, and a car spec is the car with FUEL.specMinutes of fuel on board.
 */
export const TYRE = {
  /** The temperature window (°C) where the tyres give all their grip, and the reference lap's temperature. */
  lo: 85,
  hi: 105,
  mid: 95,
  /** Track temperature (°C) the calibration is for; hotter tracks run hotter tyres, colder ones cooler. */
  refTrack: 30,
  /** After the formation lap a standing start leaves the tyres this warm (°C). */
  formation: 60,
  /** Grip lost per °C under / over the window, and the most a cold tyre loses. */
  coldLoss: 0.0025,
  hotLoss: 0.003,
  coldFloor: 0.85,
  /**
   * Cooling toward the track temperature (1/s) at a standstill, and how much more at the reference
   * speed. Slow, so the temperature is the tyre's body, not its surface: about 50 s to settle (a
   * fast response swung 10 °C through every corner and had drivers re-planning all race).
   */
  cool: 0.004,
  coolSpeed: 0.016,
  /** Reference speed for heat and cooling (m/s). */
  vRef: 50,
  /**
   * The tyre body heats from the work of the last few seconds (s, a low-pass of the work): heat
   * straight from each tick's work swung F1 tyres 20 °C through Monza's braking zones.
   */
  workTau: 15,
  /**
   * Driving does more tyre work than the plan (steering, the gap rule's braking): the calibration
   * lap's work is scaled by this so a car alone at the reference pace sits at `mid`.
   */
  driven: 1.12,
  /**
   * Heat from sliding (per m/s² over the limit, relative to the load at the limit) and from dirty
   * air (per share of the car's grip lost with the downforce: an F1 car right behind another at
   * 200 km/h, about 10%, does 20% more tyre work).
   */
  slideHeat: 0.3,
  dirtyHeat: 2.0,
  /** A tyre's life at the reference pace (s): an hour. */
  life: 3600,
  /** Wear faster per °C over the window. */
  hotWear: 1 / 15,
  /** Tread used by a lock-up's flat spot. */
  flatSpot: 0.01,
  /** Wear curve: grip lost linearly to the cliff, then the cliff's extra loss by a worn-out tyre. */
  wearLoss: 0.05,
  cliff: 0.75,
  cliffLoss: 0.1,
  /**
   * Drivers re-plan once their tyres grip this much less than the plan (share), or planUp more
   * (warming up). Each re-plan costs ~0.14 s of run time: at 0.5% / 1.5% an F1 race at Monza
   * took 3.4× as long as without tyres, at 1% / 2.5% 1.7×, with no change in the racing that 8
   * seeds could see.
   */
  planStep: 0.01,
  planUp: 0.025,
  /**
   * Water cooling (phase H): cooling is (1 + wetCool · mm of water under the car, up to wetCoolMax)
   * times the dry rate. A slick on a damp road can't reach its window; a wet on a dry one overheats.
   */
  wetCool: 1.2,
  wetCoolMax: 1.5,
};

/**
 * Compounds (phase G): a stop is only worth making if a fresher, grippier tyre pays back the time
 * in the pits, so there are three. The hard is E's tyre (an hour at the reference pace, the
 * window 85–105 °C); the medium and the soft grip more, wear faster and work cooler: the soft sits
 * at the top of its window at the reference pace, so pushing overheats it sooner, and it comes in
 * sooner on an out-lap. Life is a share of TYRE.life.
 */
export type Compound = 'soft' | 'medium' | 'hard' | 'inter' | 'wet';
/** The slicks: what a dry race plans with. */
export const COMPOUND_NAMES: Compound[] = ['soft', 'medium', 'hard'];
/**
 * Every compound, the rain tyres too (phase H). The inter and the wet carry their grip in the water
 * table (`WET_GRIP` in weather.ts), so their `grip` here is 1; their windows are low (water cools a
 * tyre: on a dry road they overheat, lose grip and wear fast, which is what brings them in).
 */
export const ALL_COMPOUNDS: Compound[] = ['soft', 'medium', 'hard', 'inter', 'wet'];
export const isRainTyre = (c: Compound | undefined) => c === 'inter' || c === 'wet';
export const COMPOUNDS: Record<Compound, { grip: number; life: number; lo: number; hi: number; letter: string }> = {
  soft: { grip: 1.03, life: 0.3, lo: 75, hi: 95, letter: 'S' },
  medium: { grip: 1.015, life: 0.58, lo: 80, hi: 100, letter: 'M' },
  hard: { grip: 1, life: 1, lo: TYRE.lo, hi: TYRE.hi, letter: 'H' },
  inter: { grip: 1, life: 0.5, lo: 55, hi: 85, letter: 'I' },
  wet: { grip: 1, life: 0.45, lo: 40, hi: 72, letter: 'W' },
};
/**
 * Tyre blankets by class (°C a new set goes on at): F1 has them at 70; GT3 and the MX-5 don't, so
 * their new sets start at the track temperature and the out-lap is slow (what makes an overcut work).
 */
export const BLANKETS: Partial<Record<string, number>> = { f1: 70 };

export const FUEL = {
  /** Mass of an hour's fuel, as a share of the empty car. */
  mass: 0.1,
  /** Most a car carries (minutes). */
  maxMinutes: 60,
  /**
   * The car specs (and presets) are the car carrying this much fuel (minutes): a default
   * 10-minute race starts near the spec, so the car presets keep their lap times.
   */
  specMinutes: 10,
  /** Drivers re-plan when the car's mass has moved this much from the plan (share). */
  planStep: 0.01,
};

/** Heat and wear per unit of tyre work, and fuel per unit of engine work, for one class on one track. */
export interface TyreCalibration {
  /** Mean tyre work per second on the reference lap. */
  work: number;
  /** Mean engine work per second on the reference lap. */
  engine: number;
  /** Mean cooling rate (1/s) on the reference lap. */
  cool: number;
  /** Reference lap time (s). */
  lap: number;
}

/**
 * Styles' extra tyre work (phase E: their long-run cost), by what the car is doing: a late, hard
 * braker under braking, an aggressive throttle on the way out, a U driver (carrying speed,
 * sliding the car) through the corner. A point-mass car has no slip, so this stands in for the
 * slip each style puts into its tyres: ±STYLE_WORK at a dial's extremes.
 */
export const STYLE_WORK = 0.15;
export function styleWork(style: DriverStyle | undefined, aLong: number, cornering: boolean): number {
  if (!style) return 1;
  if (aLong < -3) return 1 + 2 * STYLE_WORK * (style.braking - 0.5);
  if (aLong > 0.5) return 1 + 2 * STYLE_WORK * (style.throttle - 0.5);
  return cornering ? 1 + 2 * STYLE_WORK * (0.5 - style.line) : 1;
}

/** Tyre work per second: grip share cubed times speed, plus sliding, plus dirty air. */
export function tyreWork(usage: number, v: number, slide: number, mu: number, aeroLost: number): number {
  const u = Math.min(usage, 1);
  return (u * u * u + (mu > 0 ? TYRE.slideHeat * slide / mu : 0)) * (1 + TYRE.dirtyHeat * aeroLost) * (v / TYRE.vRef);
}

/** Cooling toward the track temperature (1/s) at speed v. */
export const coolRate = (v: number) => TYRE.cool + TYRE.coolSpeed * (v / TYRE.vRef);

/** Engine work per second: forward tyre force per unit mass times speed (none braking or coasting). */
export const engineWork = (drive: number, v: number) => (drive > 0 ? drive * v / TYRE.vRef : 0);

/**
 * The reference lap's tyre and engine work, from the racing-line plan (clean air, full tyres,
 * the spec's fuel): at each node the cornering and the change of speed it plans, and the drag the
 * engine works against.
 */
export function tyreCalibration(plans: LanePlans): TyreCalibration {
  const lanes = plans.lanes, model: CarModel = plans.model;
  const k0 = lanes.zero, path = lanes.paths[k0], prof = plans.profile(k0), grip0 = lanes.grip(k0);
  const n = path.n, v = prof.v;
  let work = 0, engine = 0, cool = 0, time = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, seg = path.segLen[i];
    const vm = Math.max(1, (v[i] + v[j]) / 2), dt = seg / vm;
    const aLong = (v[j] * v[j] - v[i] * v[i]) / (2 * seg);
    const aLat = vm * vm * path.kappa[i];
    const mu = model.gripLimit(NO_EFFECTS, vm) * grip0[i];
    const tire = aLong + model.cd * vm * vm;
    const usage = hypot(Math.min(Math.abs(aLat), mu), tire >= 0 ? tire : tire / model.spec.brake) / mu;
    work += tyreWork(usage, vm, 0, mu, 0) * dt;
    engine += engineWork(tire, vm) * dt;
    cool += coolRate(vm) * dt;
    time += dt;
  }
  return { work: work / time, engine: engine / time, cool: cool / time, lap: time };
}

/** A car's tyres and fuel. */
export interface TyreState {
  /** °C. */
  temp: number;
  /** Tyre work, low-passed over TYRE.workTau (what heats the tyre body). */
  load: number;
  /** Share of the tread used (0 new, 1 worn out). */
  wear: number;
  /** Minutes of fuel left (at the reference lap's engine work). */
  fuel: number;
  /** A puncture (phase E2): the car drives on to the flag on PUNCTURE.grip, or pits (phase G). */
  punctured?: boolean;
  /** The compound (phase G; absent = the hard, E's tyre). */
  compound?: Compound;
}

export const compoundOf = (t: TyreState) => COMPOUNDS[t.compound ?? 'hard'];

/**
 * Punctures (phase E2, the user's rules, 2026-11-29): a chance each time a car runs off the road
 * at speed, and from deep wear (none below `from`, rising with the square of the wear past it,
 * times more on a tyre over the window). On its last lap the driver pushes on to the flag on what
 * grip is left; earlier, they retire (until pit stops give them a limp back to the box).
 */
export const PUNCTURE = {
  /** Chance per off at over `offSpeed` m/s (gravel, kerb edges, debris in the run-off). */
  off: 0.02,
  offSpeed: 15,
  /** Wear where the risk starts, and the risk per second on a worn-out tyre in the window (~5% a lap of 80 s). */
  from: 0.9,
  rate: 0.0006,
  /** Over the window the risk is (1 + (temp − TYRE.hi) / hot) times higher: 3× at 125 °C. */
  hot: 10,
  /** Grip a punctured tyre leaves the car (a share, on top of wear and temperature). */
  grip: 0.6,
};

/** Puncture risk per second from wear and heat (0 below PUNCTURE.from). */
export function punctureRisk(t: TyreState): number {
  if (t.punctured || t.wear <= PUNCTURE.from) return 0;
  const w = (Math.min(1, t.wear) - PUNCTURE.from) / (1 - PUNCTURE.from);
  return PUNCTURE.rate * w * w * (1 + Math.max(0, t.temp - compoundOf(t).hi) / PUNCTURE.hot);
}

/** Grip share from the temperature window (of the compound; default the hard, E's window). */
export function tempGrip(temp: number, compound: Compound = 'hard'): number {
  const { lo, hi } = COMPOUNDS[compound];
  if (temp < lo) return Math.max(TYRE.coldFloor, 1 - TYRE.coldLoss * (lo - temp));
  if (temp > hi) return Math.max(TYRE.coldFloor, 1 - TYRE.hotLoss * (temp - hi));
  return 1;
}

/** Grip share from wear. */
export function wearGrip(wear: number): number {
  const w = Math.min(Math.max(wear, 0), 1);
  const c = w > TYRE.cliff ? (w - TYRE.cliff) / (1 - TYRE.cliff) : 0;
  return 1 - TYRE.wearLoss * w - TYRE.cliffLoss * c * c;
}

export const tyreGrip = (t: TyreState) => compoundOf(t).grip * tempGrip(t.temp, t.compound) * wearGrip(t.wear) * (t.punctured ? PUNCTURE.grip : 1);

/** The car's mass relative to the spec (the car with FUEL.specMinutes of fuel). */
export const fuelMass = (fuel: number) => (1 + (FUEL.mass * fuel) / 60) / (1 + (FUEL.mass * FUEL.specMinutes) / 60);

/**
 * Advance a car's tyres and fuel by dt. `work` and `engine` are this tick's tyre and engine work
 * (`tyreWork`, `engineWork`); `wearRate` scales the wear (scenario `race.tyreWear`).
 */
export function stepTyres(t: TyreState, cal: TyreCalibration, trackTemp: number, wearRate: number, work: number, engine: number, v: number, dt: number, water = 0): void {
  // Heat per unit work so the reference lap settles near `mid` on the reference track: its mean
  // cooling balances its mean work there. Water under the tyres cools them more (phase H).
  const cool = coolRate(v) * (water > 0 ? 1 + TYRE.wetCool * Math.min(water, TYRE.wetCoolMax) : 1);
  const ref = cal.work * TYRE.driven;
  const heat = (cal.cool * (TYRE.mid - TYRE.refTrack)) / ref;
  const c = compoundOf(t);
  t.load += ((work - t.load) * dt) / TYRE.workTau;
  // A punctured tyre is a flat (phase G): its temperature means nothing (limping on, it ran away to 225 °C).
  if (!t.punctured) t.temp += (heat * t.load - cool * (t.temp - trackTemp)) * dt;
  const hot = t.temp > c.hi ? 1 + TYRE.hotWear * (t.temp - c.hi) : 1;
  t.wear = Math.min(1, t.wear + (wearRate * work * hot * dt) / (ref * TYRE.life * c.life));
  if (cal.engine > 0) t.fuel = Math.max(0, t.fuel - (engine * dt) / (cal.engine * 60));
}
