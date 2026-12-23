import { AVERAGE_DRIVER, type DriverSpec, type Entrant, racePace } from '../agents/driver';
import { avoidSlowCar, QUEUE_SHARE, RACING_SHARE, trafficControls, type Near, useCarSize } from '../agents/controller';
import { CLASS_GAP, type Craft, type CraftCar, type CraftChoice, newCraft, raceCraft, type CraftContext, ROOM_LEVEL } from '../agents/racecraft';
import { CarModel, carSize, type CarSpec, DEFAULT_PHYSICS, dirtyEffects, type DriverStyle, gripUse, NEUTRAL_STYLE, NO_EFFECTS, type PhysicsParams, STANDARD_CAR } from '../physics/model';
import { type Corner, findCorners, nameCorners, nextCornerTable } from '../track/corners';
import { makeRng, type Rng } from '../rng';
import type { Track } from '../track/track';
import { type CarState, type Controls, newCarState, stepCar } from './car';
import { type Contact, resolveCollisions } from './collide';
import { brakeUseFor, CAR_WIDTH, geometricLine, HIT_LEN, isOffRoad, LanePlans, LaneSet, lineShape, RUNOFF, surfaceFor } from './lanes';
import { pathFromOffsets } from '../track/line';
import type { Surface } from '../track/surface';
import { AQUA, aquaplane, FAMILIES, familyOf, LEVELS, lineForecast, Rain, roadKinds, settled, type TyreFamily, Water, WATER, type WeatherOptions, weatherCost, wetSurface } from './weather';
import { DT } from './lap';
import { ALL_COMPOUNDS, BLANKETS, isRainTyre, type Compound, COMPOUND_NAMES, COMPOUNDS, compoundOf, engineWork, FUEL, fuelMass, PUNCTURE, punctureRisk, STYLE_WORK, stepTyres, styleWork, TYRE, tyreCalibration, type TyreCalibration, tyreGrip, type TyreState, tyreWork } from './tyres';
import { boxAt, capAt, laneCaps, PIT, pitGeometry, type PitGeometry, pitLimit, pitS } from './pit';
import { wetOffsets } from './wetline';
import { Marshals, RED, VSC } from './marshal';
import { Stewards } from './stewards';
import { gripSensitivity, lapAt, laneTime, outLapLoss, pickPlan, type Plan, type PlanOptions, plans as allPlans, type Push, PUSH, pushIndex, pushMax, pushPace, STOP, stopFor, STRAT, type StrategyModel, trackTime } from './strategy';

export interface RaceOptions {
  track: Track;
  entrants: Entrant[];
  laps: number;
  seed: number;
  physics?: Partial<PhysicsParams>;
  dt?: number;
  /** Reuse a precomputed lane set for this track. */
  lanes?: LaneSet;
  /** 'race' (default): full Phase 4 race craft. 'traffic': Phase 3 queueing rules only. */
  ai?: 'race' | 'traffic';
  /**
   * Phase 5 incidents (default on). Off: the road edge is a wall again and there are no offs,
   * spins, crashes or damage, so checks of the racing rules alone (Phase 4's wake checks) can
   * measure them without incidents mixed in.
   */
  incidents?: boolean;
  /**
   * Phase 6: multiplies every driver's incidentScale (1 = as tuned; 0 = no driver-caused spins
   * or crashes from slides and hits, though cars still slide and run off).
   */
  incidentRate?: number;
  /** Phase 6: scripted mid-race events (scenario `events`), applied in list order when due. */
  events?: ScriptedEvent[];
  /**
   * 'auto': deploy the safety car (for SAFETY_CAR.autoLaps laps) when a car comes to rest out of
   * the race on or beside the road. 'off' (default): only scripted deployments.
   */
  safetyCar?: 'off' | 'auto';
  /** 'grid' (default): standing start, lights out. 'rolling': the field two-wide at ROLLING speed, held to it until the leader reaches the line. */
  start?: 'grid' | 'rolling';
  /**
   * 'race' (default): a grid start, driven at race pace (a margin under the limit).
   * 'qualifying': each car starts QUALI_RUNUP m behind the line at speed, on the racing line, and
   * drives at the limit (full pace, bravery's late braking in every braking zone).
   */
  session?: 'race' | 'qualifying';
  /**
   * Where sectors 1 and 2 end (m from the start line along the centreline); sector 3 ends at the
   * line. Default: the lap in thirds. Timing only: it changes nothing in the race.
   */
  sectors?: [number, number];
  /**
   * Tyres and fuel (phase E; on by default in a race, off in qualifying): the track temperature
   * (°C, default TYRE.refTrack), a wear multiplier (default 1: a tyre lasts about an hour) and the
   * fuel at the start (minutes, default the race distance plus a lap, at most FUEL.maxMinutes).
   * `false`: the phase D car (fresh tyres in their window all race, no fuel).
   */
  tyres?: false | { trackTemp?: number; wear?: number; fuel?: number };
  /**
   * Strategy and tyre management (phase G): compounds, each team's plan, pit stops (on a track with
   * a pit lane), the driver's push level. `twoCompounds`: a car must run two compounds (F1's rule).
   * Off (the default here; scenarios turn it on): every car on the hard (E's tyre) at race pace, no
   * stops, a punctured car retires.
   */
  strategy?: false | { twoCompounds?: boolean };
  /**
   * Rain (phase H): the rain through the race and the water on the road at the start. Water lies
   * on the road cell by cell (weather.ts); grip, the fast line, tyre temperatures, the teams' plans
   * and spray follow it. Absent: a dry race, exactly as before.
   */
  weather?: WeatherOptions;
  /**
   * Marshalling (phase I): local yellows, the VSC, the safety car and red flag called by what
   * happened, debris, and the stewards' penalties. Off (the default here; scenarios turn it on
   * unless `race.flags` is 'off'): phase H's race, with only `safetyCar` and scripted events.
   */
  flags?: boolean;
}

/** Qualifying: the flying run-up to the line (m). Within CP_BASE, so the checkpoints cover it. */
export const QUALI_RUNUP = 350;
/** Shortest grid slot (m, from one car to the next, alternating sides). */
export const GRID_SLOT = 7;
/**
 * Rolling start (phase C): the field lines up on its grid slots `back` m further behind the line,
 * at `share` of the class's top speed (F1 ≈ 120 km/h), and holds that pace in formation until the
 * leader reaches the line: green. (The formation lap itself, behind the safety car, isn't driven.)
 */
export const ROLLING = { back: 150, share: 0.35 };
/** Double-file restart columns: this share of the half-width either side of the centre. */
export const RESTART_COLUMN = 0.45;

/**
 * Standing start (phase C): one red light a second from t = 1 until all five are on, a random
 * hold, then lights out. The race clock runs from the first light, so lights out is at 5.2–8 s.
 */
export const LIGHTS = { every: 1, count: 5, holdMin: 0.2, holdMax: 3 };
/**
 * Reaction after lights out (s): `best` for the steadiest, most racecraft-savvy driver, `worst` for
 * the least, plus noise; never under `min` unless the car jumps the start.
 */
export const REACTION = { best: 0.15, worst: 0.35, sd: 0.03, min: 0.12 };
/** Chance a car anticipates and moves before the lights go out, at aggression 0.5 (scales with it). */
export const JUMP_RATE = 0.004;
/**
 * Launch: a car gets `launch` of its drive for the first `time` s (wheelspin or bog-down), drawn
 * from |normal| × (sdBase + sdPerInconsistency × (1 − consistency)), never under `min`.
 */
export const LAUNCH = { time: 2.0, sdBase: 0.03, sdPerInconsistency: 0.3, min: 0.6 };

/**
 * A scripted mid-race event. It fires when the leader starts lap `lap` (lap 1 = at the start):
 * a track grip change (rain, drying), or a car spinning or retiring (car = entrant index).
 */
export type ScriptedEvent =
  | { lap: number; type: 'grip'; value: number; note?: string }
  | { lap: number; type: 'spin' | 'retire'; car: number; note?: string }
  | { lap: number; type: 'safety-car'; laps: number; note?: string };

export type RaceEventType = 'start' | 'jump' | 'contact' | 'pass' | 'mistake' | 'slide' | 'off' | 'rejoin' | 'spin' | 'crash' | 'retire' | 'puncture' | 'cleared' | 'grip' | 'safety-car' | 'lap' | 'finish' | 'pit' | 'release' | 'weather' | 'aquaplane' | 'flag' | 'stewards';

export interface RaceEvent {
  t: number;
  type: RaceEventType;
  cars: number[];
  /** Leader's lap when it happened. */
  lap: number;
  text: string;
  /**
   * Index (into `events`) of what led to this one: an off, spin or crash points at the slide,
   * mistake, contact or off that caused it; a rejoin points at its off.
   */
  cause?: number;
  /**
   * The car blamed (entrant index), where the sim judged it: a squeeze over the edge is the
   * squeezer's fault if the car squeezed was level (owed room), else the squeezed car's own.
   */
  blame?: number;
}

/** A racecraft decision (phase B), for variety per driver: which car, against whom, what it chose. */
export interface DecisionLog extends CraftChoice {
  t: number;
  car: number;
}

/**
 * Where a car is in an incident (Phase 5): running (on or off the road), spinning (no control,
 * sliding to a stop), stopped after a spin (waiting to rejoin), crashing (sliding to a stop,
 * out of the race), retiring (a mechanical failure: coasting to a stop at the side) or out
 * (retired, stays where it stopped).
 */
export type CarStatus = 'run' | 'spin' | 'stopped' | 'crash' | 'retiring' | 'out';

/** Status codes in the state log. */
export const STATUS = { run: 0, off: 1, spin: 2, stopped: 3, crash: 4, retiring: 4, out: 5, cleared: 6 } as const;

/**
 * Incident model (Phase 5). Odds come from the physics: how far over the grip limit a car is,
 * how hard it hits another car or the barrier. They are scaled by the driver's `incidentScale`
 * (consistency and risk-taking), 1 for an average driver. Every roll uses the car's own rng.
 */
export const INCIDENTS = {
  /** A slide this far over the limit (excess cornering / grip) is logged as a moment. */
  slideLog: 0.1,
  /**
   * Spins: sliding beyond spinFrom over the limit (for an average driver; divided by the
   * driver's incidentScale) spins the car at spinRate per second per unit beyond.
   */
  spinFrom: 0.35,
  spinRate: 3,
  /**
   * Kerbs: under throttle with friction-circle usage above kerbSpinFrom, a car on a kerb spins
   * at kerbSpinRate per second, times its share on the kerb, how far it is from kerbSpinFrom to
   * the limit, and the driver's incidentScale.
   */
  kerbSpinFrom: 0.9,
  kerbSpinRate: 0.006,
  /** …only putting the power down (m/s² of acceleration): not cruising near top speed through a kink (phase D). */
  kerbSpinPower: 1,
  /** Contact: spin odds rise from contactSpin m/s of closing speed over contactSpinSpan (times how off-centre). */
  contactSpin: 3,
  contactSpinSpan: 6,
  /** Contact: crash odds rise from contactCrash m/s over contactCrashSpan. */
  contactCrash: 10,
  contactCrashSpan: 10,
  /** Barrier: crash odds rise from wallCrash m/s of sideways impact over wallCrashSpan. */
  wallCrash: 6,
  wallCrashSpan: 8,
  /** Damage: share of grip lost per m/s of impact above damageFrom, capped; in steps for the plans. */
  damageFrom: 2,
  damagePer: 0.004,
  damageMax: 0.05,
  damageStep: 0.005,
  /** A cause is only blamed for an incident within this many seconds. */
  causeWindow: 6,
  /** A running car at a standstill this long is beached (e.g. against a wreck in the run-off) and retires. */
  stuckAfter: 30,
  /**
   * Marshals clear a car that is out of the race this long after it stopped: it is no longer an
   * obstacle (without this, a pile-up at one corner could block the whole field for good).
   */
  clearAfter: 40,
  /** …and this long for a car at rest clear of the road (phase E2: a retired car parked in the run-off). */
  clearAfterOff: 20,
};

/**
 * Risk-taking: the mean of aggression and bravery. Phase 6 scenarios set both from one `risk`
 * rating (see `driverFromRatings`), so for those drivers riskTaking equals that rating.
 */
export const riskTaking = (d: DriverSpec) => (d.aggression + d.bravery) / 2;
const scaleRaw = (d: DriverSpec) => (1.5 - d.consistency) * (0.5 + riskTaking(d));
/**
 * How incident-prone a driver is once in trouble (1 = average): rises with risk-taking (keeps
 * pushing through a moment instead of backing off), falls with consistency (catches it).
 */
export const incidentScale = (d: DriverSpec) => scaleRaw(d) / 0.65;

export interface RaceCar {
  idx: number;
  entrant: Entrant;
  /** The lanes around this car's own line (phase D: its class and style); its st.delta is measured from that line. */
  lanes: LaneSet;
  model: CarModel;
  plans: LanePlans;
  st: CarState;
  /** Rain (phase H): the water under the tyres as the driver feels it (mm, smoothed over WET_FEEL s). */
  wetFeel: number;
  /** Lateral position (derived from st each tick, for neighbours and the log). */
  d: number;
  /** When the car moves off the grid: lights out plus its reaction (negative reaction = a jump start). */
  startDelay: number;
  /** Share of the drive it gets off the line for LAUNCH.time s (wheelspin or bog-down below 1). */
  launch: number;
  rng: Rng;
  /** Highest line crossing seen (0 = crossed the start line, k = completed k laps). */
  crossings: number;
  /** Lap times (s), lap 1 first; Infinity for a lap a red flag cut (`Race.timed`): it has no time. */
  lapTimes: number[];
  /** Clean-air lap of the car as it started (its class's pace): who is a class quicker (tuning pass H-5). */
  classLap: number;
  lastCross: number;
  finished: boolean;
  finishTime: number;
  finishLaps: number;
  /** Time at which the car reached each checkpoint (every CP metres of race distance). */
  cp: number[];
  following: number;
  craft: Craft;
  /** Who gave this car a tow / dirty air this tick (-1 = clean air). */
  wake: number;
  status: CarStatus;
  /** Out of the race (crashing or retired). */
  dnf: boolean;
  /** Retired: an immovable obstacle for the others. */
  fixed: boolean;
  /** When it came to rest out of the race (NaN while running), and whether marshals have cleared it. */
  outSince: number;
  cleared: boolean;
  /** Heading relative to the road while spinning or stopped (rad, cosmetic), and its rate. */
  yaw: number;
  yawRate: number;
  /**
   * Cosmetic drift angle while running (rad, nose into the corner): eases toward a target set
   * by how far over the grip limit the car is. Logged in the yaw slot; changes nothing in the race.
   */
  drift: number;
  /** Speed when the spin or crash started (the rotation slows with the car). */
  vSpin: number;
  restartAt: number;
  /** Index of the open 'off' event while off the road, else -1. */
  offEvent: number;
  /** Most recent slide, mistake or contact event for this car (-1 = none). */
  cause: number;
  lastSlideLog: number;
  /** Last time the car was over its grip limit. */
  lastSlideT: number;
  /** Last touch with another car (any closing speed, or a squeeze over the edge) and with whom. */
  lastTouchT: number;
  lastTouchWith: number;
  /** The last touch was a squeeze over the edge with the car level beside the squeezer (owed room). */
  lastTouchLevel: boolean;
  /** When the car's wheels first went over the road edge in the current excursion (NaN = on the road). */
  edgeT: number;
  /** Lasting grip loss from contact (share), and the level the current plans were made for. */
  damage: number;
  damageLevel: number;
  /** Since when a running car has been at a standstill (NaN = moving). */
  stillSince: number;
  /** Time of each start/finish line crossing (index 0 = the start line at the start). */
  crossTimes: number[];
  /** Tyres and fuel (phase E), with the class's calibration; null when the race has them off. */
  tyre: TyreState | null;
  tyreCal: TyreCalibration | null;
  /** The tyre grip share and mass the current plans were made for. */
  planTyre: number;
  planMass: number;
  /** Puncture draws only (phase E2). */
  punctureRng: Rng;
  /** In the pit lane (phase G), else null; `inPit` mirrors it (the collision code reads it). */
  pit: PitCar | null;
  inPit: boolean;
  /** Strategy and tyre management (phase G); null with strategy off. */
  strat: CarStrategy | null;
  /** The driver's push level the current plans are for (phase G, -2 nursing to +2 pushing). */
  push: number;
  /** Leaving the pits: holds the pit side's edge until this race distance (the exit line). */
  exitHold: number;
}

/** A car in the pit lane (phase G). */
export interface PitCar {
  /** Lane metres along the pit lane, and speed. */
  p: number;
  v: number;
  /** 'in': to the box; 'stop': stationary; 'out': to the exit. */
  phase: 'in' | 'stop' | 'out';
  box: number;
  /** When the stationary time is up. */
  until: number;
  /** Race distance on entering the lane (the lane maps linearly onto the lap it bypasses). */
  dist0: number;
  /** Index in `Race.pitStops`. */
  stop: number;
  /** The crew will release the car whatever is coming down the lane (drawn at the stop). */
  err: boolean;
  /** A drive-through penalty (phase I): through the lane at the limit, no stop. */
  drive?: boolean;
}

/** A car's strategy (phase G). */
export interface CarStrategy {
  model: StrategyModel;
  /** The plan from now: stints[0] is the set on the car. */
  plan: Plan;
  /** Compounds already run (the set on the car included). */
  used: Compound[];
  team: number;
  box: number;
  /** Lane speed caps for this car (`laneCaps`). */
  cap: Float64Array;
  /** Pit loss under a safety car (s). */
  pitLossSC: number;
  /** Boxing this lap: why, and the race distance where the lane leaves the track. */
  boxing: string;
  entryDist: number;
  /** Race distance of the next decision point (once a lap, before the pit entry). */
  nextDecision: number;
  /** Laps completed when this set went on, its wear then, the wear at the last decision and the wear per lap seen since. */
  stintLap: number;
  lastWear: number;
  lastLap: number;
  rate: number;
  /** How much harder on its tyres this driver is than the class reference (learned from the wear seen). */
  factor: number;
  /** How far off the driver reads their tyres this stint (share; less consistent drivers more). */
  bias: number;
  /** The current fight: rival, whether the driver chose to fight, and until when the choice holds. */
  fight: { rival: number; fight: boolean; until: number };
  /** No push change before this time (s). */
  pushHold: number;
  /** Easing off for a hot tyre: set past the window's top + 3 °C, cleared once back inside it (without the gap the driver flipped between pushing and saving every few seconds). */
  hot: boolean;
  stops: number;
  /** The safety car (or VSC) this car last stopped under (`scKey`): one stop each (tuning pass G-3). */
  scStop: string;
  /** How the team reads the weather (phase H): see `newStrategy`. */
  wx: { lag: number; rainErr: number; rainShift: number };
  rng: Rng;
}

/** A pit stop (phase G): times on the race clock, the compounds and why. */
export interface PitStop {
  car: number;
  /** The lap the car pitted at the end of. */
  lap: number;
  tIn: number;
  tStop: number;
  tGo: number;
  tOut: number;
  from: Compound;
  to: Compound;
  wear: number;
  reason: string;
  /** Place on entering, the car ahead then and the gap to it (s). */
  pos: number;
  ahead: number;
  gapAhead: number;
  /** Place on rejoining. */
  posOut: number;
}

export interface RaceStats {
  passes: number;
  mistakes: number;
  contacts: number;
  offs: number;
  spins: number;
  /** Cars out of the race. */
  dnfs: number;
  /** Share of sampled (car, time) points where a car ran within 1.0 s of the car ahead (after lap 1). */
  trainShare: number;
  /**
   * Car-seconds (after lap 1) a quicker car (clean-air lap ≥ 0.3 s faster) spent stuck within
   * 1.0 s behind a slower one. Dirty air raises this; passing lowers it.
   */
  stuckTime: number;
  /**
   * Car-seconds a car spent within 1.0 s behind a car on the road at least CLASS_GAP slower over a
   * clean-air lap (another class, or a backmarker in a much slower car), whatever lap either is on.
   */
  trafficTime: number;
}

/** Ticks between train samples. */
const TRAIN_EVERY = 30;

/** Checkpoint spacing for time gaps, and the race distance of checkpoint 0. */
const CP = 10;
/** A car giving a place back lifts to this share of its plan until the other car is by (phase I). */
const GIVE_BACK = 0.88;
const CP_BASE = -400;

/** Race-craft mode codes in `modeLog`. */
export const MODE = { line: 0, attack: 1, defend: 2 } as const;

/**
 * Display only: the drift angle a sliding car is drawn at (rad, about 20°), and how fast it
 * builds and settles (1/s).
 */
export const DRIFT = { max: 0.35, rise: 12, fall: 5 };

/**
 * Frame layout in the state log: per car [s, d, v, yaw, status code (STATUS)]. Yaw is relative
 * to the road: the spin angle while spinning or stopped, the drift angle (`RaceCar.drift`) while running.
 */
export const FRAME_STRIDE = 5;
/** Plans a car keeps to go back to (its current ones and the two before: 98% of the returns at Monza). */
const RECENT_PLANS = 3;
/** Ticks between tyre log samples (`Race.tyreLog`). */
export const TYRE_LOG_EVERY = 30;

/** The tyre grip share and mass plans are made for, to 0.1% (a plan per tick's value would never be reused). */
const planGrip = (g: number) => Math.min(1.05, Math.round(g * 1000) / 1000);
const planMass = (m: number) => Math.round(m * 1000) / 1000;

const calibrations = new WeakMap<LaneSet, Map<string, TyreCalibration>>();
/** Tyre and fuel calibration for a car class on a lane set: its clean-air lap at the average driver's race pace, neutral style. */
export function calibrationFor(lanes: LaneSet, spec: CarSpec, physics: Partial<PhysicsParams>): TyreCalibration {
  let m = calibrations.get(lanes);
  if (!m) calibrations.set(lanes, (m = new Map()));
  const key = JSON.stringify([spec, { ...DEFAULT_PHYSICS, ...physics }]);
  let cal = m.get(key);
  if (!cal) m.set(key, (cal = tyreCalibration(lanePlansFor(lanes, spec, racePace(AVERAGE_DRIVER), physics, NEUTRAL_STYLE).plans)));
  return cal;
}

const planCache = new WeakMap<LaneSet, Map<string, LanePlans>>();

/**
 * Car model and lane plans for a car spec driven at `pace` under `physics`, cached per lane set.
 * The key covers every input (rule 5): the spec, the full physics and the pace; the lane set
 * (track and racing line) is the WeakMap key. Shared by races and by scenario grid ordering.
 */
export function lanePlansFor(lanes: LaneSet, spec: CarSpec, pace: number, physics: Partial<PhysicsParams> = {}, style?: DriverStyle, mass = 1, brakeScale = 1): { model: CarModel; plans: LanePlans } {
  let cache = planCache.get(lanes);
  if (!cache) planCache.set(lanes, (cache = new Map()));
  const model = new CarModel(spec, physics, gripUse(spec, style), mass);
  const p = model.physics;
  const dirty = dirtyEffects(p.dirtyAir, 1);
  const make = () => new LanePlans(lanes, model, { grip: pace, drag: 1 },
    { grip: pace, drag: 1 - p.slipstream }, { grip: pace * dirty.grip, aero: dirty.aero, drag: 1 }, brakeUseFor(style) * brakeScale);
  // Plans for a car on part-worn tyres or carrying fuel (phase E) change through every race, and
  // there would be one per car and level: they aren't cached.
  if (mass !== 1) { const plans = make(); return { model: plans.model, plans }; }
  const key = JSON.stringify([spec, p, pace, style ?? null, brakeScale]);
  let plans = cache.get(key);
  if (!plans) cache.set(key, (plans = make()));
  return { model: plans.model, plans };
}

/** What a class's strategy model shares across cars (phase G): all but the pit loss, which depends on the box. */
interface StrategyBase {
  lap: number;
  sens: number;
  /** Wear per lap of each compound for the class reference at wear multiplier 1. */
  wear: Record<Compound, number>;
  outLap: Record<Compound, number>;
  cap: Float64Array;
  model: CarModel;
  /** Track time the lane bypasses, at the class plan and behind the safety car (s). */
  track: number;
  trackSC: number;
  vIn: number;
}
const strategyBases = new WeakMap<LaneSet, Map<string, StrategyBase>>();

/** Rain (phase H): a race's wet state. */
interface WetState {
  base: Surface;
  kinds: Uint8Array;
  /** Line level (LEVELS): which fast line the cars drive. */
  level: number;
  /** A surface per tyre family over the water at the last refresh (null: the road is dry). */
  surfaces: Record<TyreFamily, Surface> | null;
  /** Lanes per line and tyre family, for the current surfaces. */
  lanes: Map<LaneSet, Map<TyreFamily, LaneSet>>;
  nextStep: number;
  nextRefresh: number;
  nextLog: number;
  /** The water on the line at each log (the team's view of the trend). */
  history: { t: number; h: number }[];
  rainSaid: number;
  drySaid: boolean;
  aquaT: Map<number, number>;
  /** Puddles each car has aquaplaned in (AQUA_BIN-metre bins along the lap, per car): it lifts there after. */
  puddles: Set<number>[];
  /** Water under each car this tick (mm). */
  under: Float64Array;
}
/** Wet fast lines per class lane set (phase H). */
const wetLines = new WeakMap<LaneSet, Map<string, LaneSet>>();
/** Aquaplaning harder than this (grip share) teaches the driver the puddle; bins of this many metres; looking this many s ahead. */
export const AQUA_LEARN = 0.9, AQUA_BIN = 25, AQUA_LOOK = 1.5;
/** Rain (0–1) above which a team will go onto rain tyres before the road is damp, and at or under which it will go back to slicks. */
export const CHANGE_RAIN = 0.05, SLICK_RAIN = 0.15;
/** The water a driver feels (and the team hears about) is the water under the car, smoothed over this many seconds. */
export const WET_FEEL = 40;
/** Seconds between new wet surfaces (and re-plans for them), and between rain and water logs. */
export const WX_REFRESH = 15;
export const WX_LOG = 15;
/** Water snapshots for viewers: one row every this many track nodes. */
export const WATER_LOG_NODES = 4;
/** The line levels in words. */
export const LEVEL_WORDS = ['Dry line', 'Damp track', 'Wet track', 'Standing water'];

/**
 * A driver's tyre use against the class reference, from their style (phase E's `styleWork`, a
 * third of the time in each phase): the team's first guess, refined by the wear it sees.
 */
const styleFactor = (s?: DriverStyle) => (s ? 1 + (2 * STYLE_WORK * ((s.braking - 0.5) + (s.throttle - 0.5) + (0.5 - s.line))) / 3 : 1);

/**
 * The race loop. Pure and deterministic: the same options give the same `frames` and
 * `events`. Viewers read `frames` / `orders` / `events` and never touch car state (rule 4).
 */
export class Race {
  readonly lanes: LaneSet;
  readonly cars: RaceCar[];
  readonly dt: number;
  readonly laps: number;
  /** State log: frames[k] is the state after tick k (frames[0] = grid). */
  readonly frames: Float32Array[] = [];
  /** Running order (car indices, P1 first) for each frame. */
  readonly orders: Uint8Array[] = [];
  readonly events: RaceEvent[] = [];
  readonly rng: Rng;
  readonly corners: Corner[];
  readonly nextCorner: Int32Array;
  /** Current physics (a scripted grip change replaces gripLevel mid-race). */
  physics: PhysicsParams;
  t = 0;
  tick = 0;
  leaderFinished = false;
  private contactCooldown = new Map<number, number>();
  /** Last contact event per pair (blamed for incidents from hits inside the cooldown). */
  private pairEvent = new Map<number, number>();
  /** Pair key → which car was ahead, and since when a swap has held (pass confirmation). */
  private pairAhead = new Map<number, { ahead: number; since: number; confirmed: number }>();
  private trainSamples = 0;
  private trainHits = 0;
  private stuckTime = 0;
  private trafficTime = 0;
  /** Next scripted event (index into opts.events) still to fire. */
  private nextScripted = 0;
  /** The safety car while deployed (out or just pulled in), else null. */
  sc: SafetyCarState | null = null;
  /** Marshals and stewards (phase I), when flags are on. */
  readonly marshals: Marshals | null = null;
  readonly stewards: Stewards | null = null;
  /** Closing speed of each logged contact (by event index), for the stewards. */
  readonly contactClosing = new Map<number, number>();
  /** Red flags so far (restarts from the grid). */
  restarts = 0;
  /** When each red flag was out: from the flag to the restart (`Infinity` while it is out). */
  readonly reds: { from: number; to: number }[] = [];
  /** Weather time ahead of the race clock (s): the red flag's suspension isn't simulated but the weather goes on. */
  private wxOffset = 0;
  /** Grid slot spacing (m). */
  private readonly slot: number;
  /** Where each car went off the road: the cars ahead then, the lowest share of its plan off it, and since when. */
  private readonly offInfo = new Map<number, { ahead: number[]; min: number; t: number }>();
  /** Safety car position (track s) for each frame; NaN when it isn't on track. */
  readonly scLog: number[] = [];
  /** Race-craft mode of every car for each frame (MODE codes), for viewers. */
  readonly modeLog: Uint8Array[] = [];
  /** Racecraft decisions (phase B), in order. */
  readonly decisions: DecisionLog[] = [];
  /** Track grip changes (the first entry is the start). */
  readonly gripLog: { t: number; level: number }[] = [];
  /** Damage changes: the grip-loss level a car's plans were made for, from time t. */
  readonly damageLog: { t: number; car: number; level: number }[] = [];
  /** Plans the safety car's speed comes from (a standard car on the current grip). */
  private scPlans: LanePlans | null = null;
  /**
   * Tyres and fuel, sampled every TYRE_LOG_EVERY ticks (phase E, for viewers): per car
   * [temperature °C, wear 0–1, fuel minutes, tyre grip share] at index car·4.
   */
  readonly tyreLog: Float32Array[] = [];
  /** Re-plans for tyres and fuel so far (cost check). */
  replans = 0;
  /** The tyre grip share and mass each car's plans were made for, from time t (phase E; the first entries are the start). */
  readonly planLog: { t: number; car: number; tyre: number; mass: number; push: number }[] = [];
  private readonly tyreOpts: { trackTemp: number; wear: number } | null;
  /** Strategy on (phase G): compounds, plans, push levels; stops too where the track has a pit lane. */
  readonly strategyOn: boolean;
  /** The pit lane as a road (phase G), when the track has one and strategy is on. */
  readonly pitGeom: PitGeometry | null;
  /** Every pit stop so far (phase G), in order. */
  readonly pitStops: PitStop[] = [];
  /** Each car's plan from time t (phase G, for viewers): the stints from then, the reason for a change. */
  readonly stratLog: { t: number; car: number; stints: { compound: Compound; laps: number; push: Push }[]; why: string }[] = [];
  /** Rain (phase H): the water on the road (null in a dry race), its log for viewers and the rain. */
  readonly water: Water | null = null;
  private readonly rain: Rain | null = null;
  /** Rain (0–1), and the mean water on the racing line and over the road (mm), every WX_LOG s. */
  readonly rainLog: { t: number; rain: number; line: number; road: number }[] = [];
  /** Water snapshots for viewers (Water.snapshot every WATER_LOG_NODES nodes), every WX_LOG s. */
  readonly waterLog: { t: number; grid: Uint8Array }[] = [];
  private wx: WetState | null = null;
  /** Team of each car (index into the boxes: 0 nearest the exit) and the box spacing (m). */
  private readonly teamOf: number[] = [];
  private readonly boxGap: number = PIT.boxGap;
  /** Where the once-a-lap strategy decision is made (track s): before the pit entry, or at the line without a lane. */
  private readonly decisionS: number = 0;

  /** Lap distance (m) at the end of each sector: [end of S1, end of S2, lap length]. */
  readonly sectorEnds: number[];

  constructor(readonly opts: RaceOptions) {
    const { track, entrants } = opts;
    this.dt = opts.dt ?? DT;
    this.sectorEnds = sectorEnds(track.length, opts.sectors);
    this.laps = opts.laps;
    this.lanes = opts.lanes ?? new LaneSet(track);
    this.rng = makeRng(opts.seed);
    this.physics = { ...DEFAULT_PHYSICS, ...opts.physics };
    this.gripLog.push({ t: 0, level: this.physics.gripLevel });
    // Named from the geometric line, so T-numbers don't move with the class lines (phase D).
    this.corners = nameCorners(findCorners(geometricLine(track)), track.cornerNames, track.ds, track.length);
    this.nextCorner = nextCornerTable(track.n, this.corners);
    const quali = opts.session === 'qualifying';
    // The field's car size: the largest preset in it (a mixed field judges every pair by the biggest).
    this.size = entrants.reduce((m, e) => { const z = carSize(e.car); return { length: Math.max(m.length, z.length), width: Math.max(m.width, z.width) }; }, { length: 0, width: 0 });
    useCarSize(this.size);
    // Grid slots by car length: 7 m apart (staggered, so 14 m on each side) for short cars, F1's 8 m.
    const slot = Math.max(GRID_SLOT, this.size.length + 2.4);
    this.slot = slot;
    const rolling = !quali && opts.start === 'rolling';
    this.rolling = rolling;
    this.lightsOut = quali || rolling ? 0 : LIGHTS.count * LIGHTS.every + LIGHTS.holdMin + (LIGHTS.holdMax - LIGHTS.holdMin) * this.rng.next();
    const to = quali || opts.tyres === false ? null : (opts.tyres ?? {});
    this.tyreOpts = to ? { trackTemp: to.trackTemp ?? TYRE.refTrack, wear: to.wear ?? 1 } : null;
    this.strategyOn = !!to && !!opts.strategy;
    this.pitGeom = this.strategyOn ? pitGeometry(track) : null;
    if (this.strategyOn) {
      // Teams: a car spec shared by one or two drivers is a team (a constructor); a one-make field
      // (a spec shared by more) is a team per driver. Boxes in order of first appearance (the grid),
      // the first nearest the exit.
      const count = new Map<string, number>();
      for (const e of entrants) count.set(e.car.id, (count.get(e.car.id) ?? 0) + 1);
      const keys: string[] = [];
      entrants.forEach((e, i) => {
        const key = (count.get(e.car.id) ?? 0) <= 2 ? `car:${e.car.id}` : `#${i}`;
        if (!keys.includes(key)) keys.push(key);
        this.teamOf.push(keys.indexOf(key));
      });
      const g = this.pitGeom;
      if (g) {
        this.boxGap = Math.min(PIT.boxGap, (g.limitTo - g.limitFrom - 50) / Math.max(1, keys.length));
        this.decisionS = (((g.sIn - PIT.approach - 300) % track.length) + track.length) % track.length;
      }
    }
    if (opts.weather && !quali) {
      const geo = geometricLine(track), base = surfaceFor(track);
      this.rain = new Rain(opts.weather.rain);
      this.water = new Water(track, geo, opts.weather.water ?? settled(this.rain.now(0)));
      this.wx = { base, kinds: roadKinds(track, base, geo), level: 0, surfaces: null, lanes: new Map(), nextStep: 0, nextRefresh: 0, nextLog: 0, history: [], rainSaid: -1, drySaid: true, // said until the road has been wet
        aquaT: new Map(), puddles: entrants.map(() => new Set<number>()), under: new Float64Array(entrants.length) };
      this.wx.level = this.lineLevel(this.water.lineMean(), 0);
    }
    this.cars = entrants.map((e, idx) => {
      const lanes0 = e.lanes ?? this.lanes;
      const cal = to ? calibrationFor(lanes0, e.car, this.physics) : null;
      const strat = cal && this.strategyOn ? this.newStrategy(e, idx, lanes0, cal) : null;
      const compound: Compound | undefined = strat ? strat.plan.stints[0].compound : undefined;
      const tyre: TyreState | null = cal && to ? { temp: TYRE.formation, load: 0, wear: 0, fuel: Math.min(FUEL.maxMinutes, to.fuel ?? ((this.laps + 1) * cal.lap) / 60), ...(compound ? { compound } : {}) } : null;
      const planTyre = tyre ? planGrip(tyreGrip(tyre)) : 1, pm = tyre ? planMass(fuelMass(tyre.fuel)) : 1;
      const { model, plans } = this.plansFor(e, 0, planTyre, pm);
      const lanes = e.lanes ?? this.lanes;
      // Race: a staggered two-wide grid behind the line. Qualifying: on the racing line, at speed,
      // QUALI_RUNUP m back (further cars a run-up apart).
      const s0 = quali ? -QUALI_RUNUP * (idx + 1) : -5 - slot * idx - (rolling ? ROLLING.back : 0);
      const s = ((s0 % track.length) + track.length) % track.length;
      const gs = idx % 2 === 0 ? 1 : -1;
      const d = quali ? lanes.lineD(s) : gs * Math.min(3.2, this.lanes.limAt(s, gs) - 1);
      const st = newCarState(s, d - lanes.lineD(s), quali ? plans.speed(s, 0) : rolling ? Math.min(this.rollingSpeed(), plans.speed(s, 0)) : 0, s0);
      const rng = this.rng.fork();
      return {
        idx, entrant: e, lanes, model, plans, st, d, rng,
        ...(quali || rolling ? { startDelay: 0, launch: 1 } : this.standingStart(e, rng)),
        classLap: plans.lapTime, crossings: -1, lapTimes: [], lastCross: NaN, finished: false, finishTime: NaN, finishLaps: 0, cp: [], following: -1,
        craft: newCraft(), wake: -1,
        status: 'run', dnf: false, fixed: false, yaw: 0, yawRate: 0, drift: 0, vSpin: 0, restartAt: 0, offEvent: -1, cause: -1,
        lastSlideLog: -Infinity, lastSlideT: -Infinity, lastTouchT: -Infinity, lastTouchWith: -1, lastTouchLevel: true, edgeT: NaN, damage: 0, damageLevel: 0, stillSince: NaN, outSince: NaN, cleared: false, crossTimes: [],
        tyre, tyreCal: cal, planTyre, planMass: pm,
        // Its own stream (phase E2): a puncture draw never moves the car's other random choices.
        punctureRng: makeRng(((opts.seed >>> 0) * 31 + 0x5bd1e995 + idx * 7919) >>> 0),
        pit: null, inPit: false, strat, push: 0, exitHold: -Infinity,
        wetFeel: this.water ? this.water.underCar(s, d) : 0,
      };
    });
    for (const c of this.cars) c.d = c.lanes.dOf(c.st.s, c.st.delta);
    if (this.wx) {
      this.refreshWet();
      // A wet rolling start forms up at what the wet lanes allow where each car is (its speed was
      // set from the dry plan: the cars in the last corner slid off at the start, MX-5 Laguna T11).
      if (rolling) for (const c of this.cars) c.st.v = Math.min(c.st.v, c.plans.speed(c.st.s, c.st.delta));
    }
    for (const c of this.cars) if (c.tyre) this.planLog.push({ t: 0, car: c.idx, tyre: c.planTyre, mass: c.planMass, push: 0 });
    for (const c of this.cars) {
      if (!c.strat) continue;
      c.strat.nextDecision = this.nextDistAt(c.st.dist, this.decisionS);
      this.stratLog.push({ t: 0, car: c.idx, stints: c.strat.plan.stints.map((s) => ({ ...s })), why: 'start' });
    }
    if (opts.flags && !quali) {
      this.marshals = new Marshals(this, opts.seed);
      this.stewards = new Stewards(this, this.marshals);
    }
    this.log();
    if (quali) this.emit('start', [], 'Qualifying: on a flying lap');
    if (rolling) this.emit('start', [], 'Rolling start: the field in formation');
  }

  /** Rolling start: in formation until the leader reaches the line (then green). */
  private readonly rolling: boolean;
  private green = false;
  /** The formation pace: the slowest car's ROLLING share of its top speed, so every car can hold it. */
  private rollingSpeed(): number {
    return ROLLING.share * Math.min(...this.opts.entrants.map((e) => e.car.topSpeed));
  }

  /** The field's car body, length × width (m): collisions, side gaps and the grid use it. */
  readonly size: { length: number; width: number };

  /** When lights out comes (s on the race clock; 0 in qualifying). Light k (1–5) is on from k·LIGHTS.every s. */
  lightsOut: number;

  /** A car's reaction (a jump start if it anticipates) and launch off a standing start. */
  private standingStart(e: Entrant, rng: Rng): { startDelay: number; launch: number } {
    const d = e.driver;
    const steady = (d.consistency + d.racecraft) / 2;
    let reaction = Math.max(REACTION.min, REACTION.best + (REACTION.worst - REACTION.best) * (1 - steady) + REACTION.sd * rng.normal());
    if (rng.next() < JUMP_RATE * 2 * d.aggression) reaction = -(0.05 + 0.25 * rng.next());
    const sd = LAUNCH.sdBase + LAUNCH.sdPerInconsistency * (1 - d.consistency);
    const launch = Math.max(LAUNCH.min, 1 - Math.abs(rng.normal()) * sd);
    return { startDelay: this.lightsOut + reaction, launch };
  }

  /**
   * Car model and lane plans for an entrant with `damage` grip loss, tyres giving `tyre` of their
   * grip and the car at `mass` (phase E). Fresh-car plans are shared across races on the lanes;
   * tyre and fuel plans aren't (one per car and level would fill the memory in a batch).
   */
  private plansFor(e: Entrant, damage: number, tyre = 1, mass = 1, push = 0, lanes?: LaneSet): { model: CarModel; plans: LanePlans } {
    let spec = damage > 0 ? { ...e.car, grip: e.car.grip * (1 - damage) } : e.car;
    if (tyre !== 1) spec = { ...spec, grip: spec.grip * tyre, downforce: (spec.downforce ?? 0) * tyre };
    return lanePlansFor(lanes ?? e.lanes ?? this.lanes, spec, this.paceFor(e, push), this.physics, e.driver.style, mass, PUSH.brake[pushIndex(push)]);
  }

  /**
   * New plans for a car's damage, tyres, fuel and push level (they replace the current ones). A
   * car going back to plans it just had (push levels flip in a fight and back: 4 in 10 re-plans at
   * Monza) gets those again, already solved, instead of solving the same lanes anew.
   */
  private replan(c: RaceCar): void {
    const key = { lanes: c.lanes, physics: this.physics, damage: c.damageLevel, tyre: c.planTyre, mass: c.planMass, push: c.push };
    const recent = (this.recentPlans[c.idx] ??= []);
    const same = (k: typeof key) => k.lanes === key.lanes && k.physics === key.physics && k.damage === key.damage && k.tyre === key.tyre && k.mass === key.mass && k.push === key.push;
    const k = recent.findIndex((r) => same(r.key));
    const hit = k >= 0 ? recent.splice(k, 1)[0] : { key, ...this.plansFor(c.entrant, c.damageLevel, c.planTyre, c.planMass, c.push, c.lanes) };
    recent.unshift(hit);
    if (recent.length > RECENT_PLANS) recent.pop();
    const { model, plans } = hit;
    c.model = model;
    c.plans = plans;
    const v = this.views[c.idx];
    if (v) { v.model = model; v.plans = plans; }
  }
  /** Each car's latest plans, newest first (`replan`). */
  private readonly recentPlans: { key: { lanes: LaneSet; physics: PhysicsParams; damage: number; tyre: number; mass: number; push: number }; model: CarModel; plans: LanePlans }[][] = [];

  /**
   * Tyres and fuel after this tick's step: heat, wear and fuel from what the car just did; a
   * driver re-plans as soon as the tyres give TYRE.planStep less grip than the plan (the car is over
   * it), and once they give TYRE.planUp more (warming up: a little under the grip meanwhile, as on an
   * out-lap), or the car's mass is FUEL.planStep off the plan.
   */
  private tyresStep(c: RaceCar, ctl: Controls): void {
    const t = c.tyre, cal = c.tyreCal, o = this.tyreOpts;
    if (!t || !cal || !o) return;
    const st = c.st, run = c.status === 'run' && !ctl.free && !c.inPit;
    // Downforce lost in dirty air, as a share of the car's grip at this speed (a wingless car loses none).
    const aero = c.model.aero * st.v * st.v;
    const aeroLost = (1 - (ctl.effects?.aero ?? 1)) * (aero / (c.model.mu + aero));
    const cornering = st.mu > 0 && Math.abs(st.aLat) > 0.5 * st.mu;
    // On a wet road (phase H) the tyres work at the grip there: less force, less heat (the dry
    // calibration is for a full-grip road).
    const work = run ? tyreWork(st.usage, st.v, st.slide, st.mu, aeroLost) * styleWork(c.entrant.driver.style, st.aLong, cornering) * PUSH.work[pushIndex(c.push)] * (this.wx ? st.surface : 1) : 0;
    const engine = run ? engineWork(st.aLong + c.model.cd * (ctl.effects?.drag ?? 1) * st.v * st.v, st.v) : 0;
    stepTyres(t, cal, o.trackTemp, o.wear * (c.entrant.car.tyreWear ?? 1), work, engine, st.v, this.dt, this.wx ? this.wx.under[c.idx] : 0);
    if (!run) return;
    // A worn tyre, hot most of all, can fail (phase E2). No draw below PUNCTURE.from.
    const risk = punctureRisk(t);
    if (risk > 0 && c.punctureRng.next() < risk * this.dt) this.puncture(c, `at ${this.cornerName(st.s)}`, 'on worn tyres');
    const g = tyreGrip(t), m = fuelMass(t.fuel);
    // On the cold first lap a car keeps the plan it started with until grip falls below it: each
    // car re-planning up as its own tyres warmed had the pack driving to different speeds, and
    // lap-1 contacts at Yas tripled (0.6 → 1.9 a race).
    const up = c.crossings >= 1 && (g > c.planTyre + TYRE.planUp || Math.abs(m - c.planMass) > FUEL.planStep);
    if (g < c.planTyre - TYRE.planStep || up) {
      c.planTyre = planGrip(g);
      c.planMass = planMass(m);
      this.replans++;
      // Stamped with the time after this tick (the step advances t after the tyres): the viewer reads
      // the log as it stood at a time, and a replan on the tick it stopped at showed a tick early.
      this.planLog.push({ t: this.t + this.dt, car: c.idx, tyre: c.planTyre, mass: c.planMass, push: c.push });
      this.replan(c);
    }
  }

  /** This tick's tyre grip on the plan's (multiplies the car's grip in the step). */
  private tyreRatio(c: RaceCar): number {
    return c.tyre ? tyreGrip(c.tyre) / c.planTyre : 1;
  }

  /** Share of the car's grip a driver uses in this session: a margin under the limit in a race. */
  paceOf(e: Entrant): number {
    return this.opts.session === 'qualifying' ? e.driver.pace : racePace(e.driver);
  }

  /** The same at push level `push` (phase G): under race pace saving, toward the limit pushing. */
  paceFor(e: Entrant, push: number): number {
    return push === 0 || this.opts.session === 'qualifying' ? this.paceOf(e) : pushPace(racePace(e.driver), e.driver.pace, push);
  }

  /** The first race distance at or after `dist` where the car is at lap position `s0`. */
  private nextDistAt(dist: number, s0: number): number {
    const L = this.track.length;
    return s0 + Math.ceil((dist - s0) / L - 1e-9) * L;
  }

  /** A class's strategy base (cached per lane set, spec, physics and track temperature). */
  private strategyBase(lanes: LaneSet, spec: CarSpec, cal: TyreCalibration): StrategyBase {
    let m = strategyBases.get(lanes);
    if (!m) strategyBases.set(lanes, (m = new Map()));
    const trackTemp = this.tyreOpts!.trackTemp;
    const key = JSON.stringify([spec, this.physics, trackTemp]);
    let b = m.get(key);
    if (b) return b;
    const pace = racePace(AVERAGE_DRIVER);
    const full = lanePlansFor(lanes, spec, pace, this.physics, NEUTRAL_STYLE).plans;
    const gw = 0.95;
    const worn = lanePlansFor(lanes, { ...spec, grip: spec.grip * gw, downforce: (spec.downforce ?? 0) * gw }, pace, this.physics, NEUTRAL_STYLE).plans;
    const sens = gripSensitivity(full, worn, gw);
    const wear = {} as Record<Compound, number>;
    for (const c of ALL_COMPOUNDS) wear[c] = cal.lap / (TYRE.life * COMPOUNDS[c].life);
    const g = this.pitGeom, L = this.track.length;
    const cap = g ? laneCaps(g, full.model, pitLimit(spec.preset)) : new Float64Array(0);
    b = {
      lap: cal.lap, sens, wear, outLap: outLapLoss(cal, sens, BLANKETS[spec.preset ?? ''] ?? trackTemp, trackTemp), cap, model: full.model,
      track: g ? trackTime(g, full, L) : 0,
      trackSC: g ? trackTime(g, full, L, (s) => this.scSpeedAt(s)) : 0,
      vIn: g ? full.speed(g.sIn, 0) : 0,
    };
    m.set(key, b);
    return b;
  }

  /** A car's strategy at the start: its team's box and the plan it picks (phase G). */
  private newStrategy(e: Entrant, idx: number, lanes: LaneSet, cal: TyreCalibration): CarStrategy {
    const base = this.strategyBase(lanes, e.car, cal);
    const g = this.pitGeom;
    const slot = this.teamOf[idx];
    const box = g ? boxAt(g, slot, this.boxGap) : 0;
    const stop = stopFor(e.car.preset);
    const lane = g ? laneTime(g, base.model, base.cap, box, base.vIn) : 0;
    const factor = styleFactor(e.driver.style);
    const mul = this.tyreOpts!.wear * (e.car.tyreWear ?? 1) * factor;
    const model: StrategyModel = {
      lap: base.lap, sens: base.sens, outLap: base.outLap,
      wear: { soft: base.wear.soft * mul, medium: base.wear.medium * mul, hard: base.wear.hard * mul, inter: base.wear.inter * mul, wet: base.wear.wet * mul },
      pitLoss: g ? lane + stop.mean - base.track : Infinity,
      pushMax: pushMax(this.tyreOpts!.trackTemp),
    };
    // Its own stream: strategy draws never move the car's racing choices.
    const rng = makeRng(((this.opts.seed >>> 0) * 131 + 0x2545f491 + idx * 104729) >>> 0);
    const plan = pickPlan(allPlans(model, this.laps, { twoCompounds: this.twoCompounds, noStops: !g, ...this.weatherPlan(model, this.laps, 0, null) }), rng.next())
      ?? { stints: [{ compound: 'hard' as Compound, laps: this.laps, push: 0 as Push }], time: 0 };
    return {
      model, plan, used: [plan.stints[0].compound], team: slot, box, cap: base.cap,
      pitLossSC: g ? lane + stop.mean - base.trackSC : Infinity,
      boxing: '', entryDist: NaN, nextDecision: NaN, stintLap: 0, lastWear: 0, lastLap: -1, rate: -1, factor,
      bias: rng.normal() * 0.25 * (1 - e.driver.consistency),
      fight: { rival: -1, fight: false, until: 0 }, pushHold: 0, hot: false, stops: 0, scStop: '', rng,
      // How the team reads the weather (phase H): it acts on the water it saw `lag` s ago (a
      // cautious team waits to see; a risk-taker reads the trend ahead), and its rain forecast is
      // off by `rainErr` (a share) and `rainShift` s.
      wx: this.water ? { lag: (1.3 - 2 * riskTaking(e.driver)) * base.lap, rainErr: 0.2 * rng.normal(), rainShift: 90 * rng.normal() } : { lag: 0, rainErr: 0, rainShift: 0 },
    };
  }

  private get twoCompounds(): boolean {
    return !!(this.opts.strategy && this.opts.strategy.twoCompounds);
  }

  get track(): Track {
    return this.lanes.track;
  }

  get leaderLap(): number {
    return Math.max(0, ...this.cars.map((c) => c.crossings)) + 1;
  }

  get finished(): boolean {
    return this.cars.every((c) => c.finished || c.status === 'out');
  }

  /** Log an event; returns its index. */
  emit(type: RaceEventType, cars: number[], text: string, cause?: number): number {
    const e: RaceEvent = { t: this.t, type, cars, lap: Math.min(this.laps, this.leaderLap), text };
    if (cause !== undefined && cause >= 0) e.cause = cause;
    this.events.push(e);
    return this.events.length - 1;
  }

  /** Every other car relative to car i. `envs`: the cars' envelope speeds where they are now, filled in as asked for (to share between calls while no car moves). */
  neighbours(i: number, envs = new Float64Array(this.cars.length)): Near[] {
    const me = this.cars[i];
    const out: Near[] = [];
    for (const o of this.cars) {
      if (o === me || o.cleared || o.inPit) continue;
      const gap = this.track.gap(me.st.s, o.st.s);
      if (gap > 300 || gap < -60) continue;
      // Queued behind another car it is still racing, down to QUEUE_SHARE of its plan: a car slowed
      // behind another at a hairpin apex was taken for a wreck, and a car 300 m back at full speed
      // dropped its attack and braked for it (Yas seed 2, phase D: Eriksen in Hughes's tow).
      const env = (envs[o.idx] ||= o.plans.envelope(o.st.s, o.st.delta));
      const racing = o.status === 'run' && o.offEvent < 0 && (o.st.v >= RACING_SHARE * env || (o.following >= 0 && o.st.v >= QUEUE_SHARE * env));
      out.push({ j: o.idx, gap, dd: o.d - me.d, d: o.d, v: o.st.v, racing, spinning: o.status === 'spin' || o.status === 'crash', aLong: o.st.aLong });
    }
    return out;
  }

  /** Decide this tick's controls for car i. */
  protected controls(i: number, near: Near[], neutral = false) {
    const c = this.cars[i];
    if (this.opts.ai === 'traffic') {
      const ahead = c.st.s + (c.st.v * this.dt) / c.lanes.stretch(c.st.s, c.st.delta);
      const view = { st: c.st, d: c.d, model: c.model, plans: c.plans, lanes: c.lanes, dt: this.dt };
      const dec = trafficControls(view, near, avoidSlowCar(view, near, 0).delta, c.plans.envelope(ahead, c.st.delta));
      c.following = dec.following;
      return dec.ctl;
    }
    const ctx: CraftContext = { t: this.t, dt: this.dt, lanes: c.lanes, corners: this.corners, nextCorner: this.nextCorner, physics: this.physics, neutral: this.sc !== null || neutral, push: this.opts.session === 'qualifying', ...(this.wx ? { water: this.wx.under } : {}) };
    const dec = raceCraft(this.views[i], near, this.views, ctx);
    c.following = dec.following;
    c.wake = dec.ctl.effects && (dec.ctl.effects.drag < 1 || dec.ctl.effects.grip < 1) ? 1 : -1;
    if (dec.choice) this.decisions.push({ t: this.t, car: i, ...dec.choice });
    if (dec.mistake) {
      const corner = this.corners[dec.mistake.corner]?.name ?? '';
      const k = dec.mistake.kind;
      if (k === 'lockup' && c.tyre) c.tyre.wear = Math.min(1, c.tyre.wear + TYRE.flatSpot);
      c.cause = this.emit('mistake', [i], k === 'lockup' ? `${this.name(i)} locks up into ${corner}` : k === 'power' ? `${this.name(i)} gets loose on the power out of ${corner}` : `${this.name(i)} runs wide at ${corner}`);
    }
    return dec.ctl;
  }

  /** Race-craft views of the cars (same objects every tick; `d` refreshed before use). */
  private views: CraftCar[] = [];

  /**
   * Change the track grip level now (weather). Every car gets a model and lane plans for the new
   * grip (keeping its damage), so drivers re-plan their braking and corner speeds from here on.
   */
  setGrip(level: number, note?: string): void {
    this.physics = { ...this.physics, gripLevel: level };
    this.scPlans = null;
    this.gripLog.push({ t: this.t, level });
    for (const c of this.cars) this.replan(c);
    this.emit('grip', [], `${note ? note[0].toUpperCase() + note.slice(1) + ': ' : ''}track grip ${(level * 100).toFixed(0)}%`);
  }

  /**
   * Deploy the safety car for `laps` laps (racing resumes when the leader starts lap
   * leaderLap + laps). Ignored while one is already deployed or once the leader has finished.
   */
  deploySafetyCar(laps: number, why?: string, cause?: number, scripted = false): void {
    if (this.leaderFinished) return;
    if (this.sc) {
      // A scripted deployment always happens: a safety car already on track stays out for at
      // least that long, and one that has pulled in (no green yet) comes straight back out.
      if (!scripted) return;
      if (this.sc.phase === 'out') {
        this.sc.endLap = Math.max(this.sc.endLap, this.leaderLap + laps);
        this.emit('safety-car', [], `Safety car: ${why ? `${why} (stays out)` : 'stays out'}`, cause);
        return;
      }
      this.sc = null;
    }
    const lead = this.order().find((i) => !this.cars[i].dnf && !this.cars[i].finished);
    if (lead === undefined) return;
    const c = this.cars[lead];
    const dist = Math.max(c.st.dist, 0) + SAFETY_CAR.enterAhead;
    const event = this.emit('safety-car', [], `Safety car${why ? `: ${why}` : ''}`, cause);
    this.sc = { phase: 'out', dist, v: this.scSpeed(dist), endLap: this.leaderLap + laps, event };
  }

  /** Safety car target speed at race distance `dist`. */
  private scSpeed(dist: number): number {
    const L = this.track.length;
    return this.scSpeedAt(((dist % L) + L) % L);
  }

  /** Safety car target speed at lap position s. */
  private scSpeedAt(s: number): number {
    this.scPlans ??= lanePlansFor(this.lanes, STANDARD_CAR, 1, this.physics).plans;
    return SAFETY_CAR.pace * this.scPlans.speed(s, 0);
  }

  /** Move the safety car one tick; pull it in on its last lap; green flag at the line. */
  private moveSafetyCar(): void {
    const sc = this.sc;
    if (!sc) return;
    const L = this.track.length;
    if (sc.phase === 'out') {
      const s = ((sc.dist % L) + L) % L;
      sc.v = this.scSpeed(sc.dist);
      sc.dist += (sc.v * this.dt) / this.lanes.stretch(s, 0);
      const lastLap = Math.min(sc.endLap - 1, this.laps);
      const s2 = ((sc.dist % L) + L) % L;
      if (this.leaderLap >= lastLap && s2 > L - SAFETY_CAR.pitIn) {
        sc.phase = 'in';
        this.emit('safety-car', [], sc.endLap > this.laps ? 'Safety car in: the race finishes under yellow' : 'Safety car in this lap');
      }
    } else if (this.leaderLap >= sc.endLap || this.leaderFinished) {
      const two = this.doubleFile();
      this.sc = null;
      this.columnsSet = false;
      if (two) for (const c of this.cars) {
        if (c.dnf || c.finished) continue;
        c.craft.lap1Done = false;
        c.craft.gridD = Number.isNaN(c.craft.column) ? c.d : c.craft.column;
        c.craft.column = NaN;
        c.craft.holdTo = c.st.dist + this.track.length;
      }
      if (!this.leaderFinished) this.emit('safety-car', [], two ? 'Green flag: racing resumes, two wide' : 'Green flag: racing resumes');
    }
  }

  /**
   * Speed limit for car c behind the safety car: close up to the queue gap behind the car (or
   * safety car) in front on the road, never braking harder than SAFETY_CAR.brake for it.
   */
  private queueSpeed(c: RaceCar): number {
    const SC = SAFETY_CAR;
    const L = this.track.length;
    const sc = this.sc!;
    let gap = Infinity, vAhead = 0, want = SC.gap;
    if (sc.phase === 'out') {
      gap = (((sc.dist - c.st.s) % L) + L) % L;
      vAhead = sc.v;
      want = SC.scGap;
    }
    // Only cars in the queue: running on the road. A stopped, crawling or off-road car is a
    // hazard to drive round (the avoidance rules), not a car to queue behind.
    const col = this.doubleFile() ? c.craft.column : NaN;
    if (!Number.isNaN(col)) {
      // Double file: queue behind the nearest car ahead in my column; the first car of the second
      // column lines up beside the leader of the queue.
      const q = this.queue();
      let o: RaceCar | null = null, g = Infinity;
      for (const x of q) {
        if (x === c || x.craft.column !== col) continue;
        const gx = (((x.st.s - c.st.s) % L) + L) % L;
        if (gx > 0 && gx < L / 2 && gx < g) { g = gx; o = x; }
      }
      if (o) { gap = g; vAhead = o.st.v; want = SC.gap; }
      else if (q[0] && q[0] !== c && q[0].craft.column !== col) {
        gap = (((q[0].st.s - c.st.s) % L) + L) % L; vAhead = q[0].st.v; want = 0.5;
      }
    } else for (const o of this.cars) {
      if (o === c || o.dnf || o.finished || o.inPit || o.status !== 'run' || o.offEvent >= 0 || o.st.v < 5) continue;
      const g = (((o.st.s - c.st.s) % L) + L) % L;
      if (g > 0 && g < gap) { gap = g; vAhead = o.st.v; want = SC.gap; }
    }
    const env = c.plans.envelope(c.st.s, c.st.delta);
    const catchUp = sc.phase === 'out' ? SC.catchUp * env : env;
    const v = gap >= want ? Math.sqrt(vAhead * vAhead + 2 * SC.brake * (gap - want)) : Math.max(0, vAhead + SC.close * (gap - want));
    return Math.min(catchUp, v);
  }

  /**
   * Speed limit for car c under the red flag (tuning pass I-4): hold station behind the car ahead on
   * the road, no closer than RED.gap, easing back at RED.back when it already is. It brakes no harder
   * than the flag slows everyone (VSC.slew): at 1.5 × that, cars ran into the one ahead in standing
   * water (Silverstone storm s1). A car stopped, crawling or off the road is one to drive round.
   */
  private stationSpeed(c: RaceCar): number {
    const L = this.track.length;
    let gap = Infinity, vAhead = 0;
    for (const o of this.cars) {
      if (o === c || o.dnf || o.finished || o.inPit || o.status !== 'run' || o.offEvent >= 0 || o.st.v < 5) continue;
      const g = (((o.st.s - c.st.s) % L) + L) % L;
      if (g > 0 && g < L / 2 && g < gap) { gap = g; vAhead = o.st.v; }
    }
    if (gap === Infinity) return Infinity;
    const v = gap >= RED.gap ? Math.sqrt(vAhead * vAhead + 2 * SAFETY_CAR.brake * (gap - RED.gap)) : Math.max(0, vAhead - RED.back);
    return Math.max(v, c.st.v - VSC.slew * this.dt);
  }

  /**
   * Restarts follow the start (phase D): after a rolling start the field forms up two wide on the
   * safety car's last lap and keeps its side to the first braking zone after the green, as at the
   * start; after a standing start it restarts single file (F1).
   */
  private doubleFile(): boolean {
    return this.rolling && !!this.sc && this.leaderLap >= this.sc.endLap - 1;
  }
  private queueCache: { tick: number; cars: RaceCar[] } = { tick: -1, cars: [] };
  /** Cars in the safety-car queue, in road order. */
  private queue(): RaceCar[] {
    if (this.queueCache.tick !== this.tick) {
      const cars = this.cars.filter((o) => !o.dnf && !o.finished && !o.inPit && o.status === 'run' && o.offEvent < 0 && o.st.v >= 5);
      cars.sort((a, b) => b.st.dist - a.st.dist);
      this.queueCache = { tick: this.tick, cars };
    }
    return this.queueCache.cars;
  }
  /** Double file: give each car in the queue its column once, as the form-up lap starts (alternating in road order). */
  private formColumns(): void {
    if (!this.doubleFile() || this.columnsSet) return;
    this.columnsSet = true;
    this.queue().forEach((c, q) => { c.craft.column = (q % 2 === 0 ? 1 : -1) * RESTART_COLUMN * this.lanes.nominal; });
  }
  private columnsSet = false;

  /** Fire the scripted events that are due (the leader has started their lap). */
  private scripted(): void {
    const evs = this.opts.events;
    if (!evs) return;
    const lap = this.leaderLap;
    while (this.nextScripted < evs.length && evs[this.nextScripted].lap <= lap) {
      const e = evs[this.nextScripted++];
      if (e.type === 'grip') this.setGrip(e.value, e.note);
      else if (e.type === 'spin') this.spin(e.car);
      else if (e.type === 'safety-car') this.deploySafetyCar(e.laps, e.note, undefined, true);
      else this.retire(e.car);
    }
  }

  step(): void {
    const dt = this.dt;
    useCarSize(this.size);
    this.scripted();
    if (this.wx) this.weatherStep();
    const M = this.marshals;
    if (M) {
      if (M.red && M.redReady()) this.redRestart();
      M.step();
      this.stewards!.step();
    }
    if (this.views.length !== this.cars.length) {
      this.views = this.cars.map((x) => ({ idx: x.idx, st: x.st, d: x.d, model: x.model, plans: x.plans, classLap: x.classLap, carClass: x.entrant.car.preset, driver: x.entrant.driver, craft: x.craft, rng: x.rng }));
    }
    for (const v of this.views) v.d = this.cars[v.idx].d;
    if (this.rolling && !this.green && this.cars.some((c) => c.st.dist >= 0)) {
      this.green = true;
      this.emit('start', [], 'Green flag: racing');
    }
    if (this.opts.session !== 'qualifying' && (!this.rolling || this.restarts > 0)) {
      if (this.t <= this.lightsOut && this.t + dt > this.lightsOut) this.emit('start', [], 'Lights out');
      for (const c of this.cars) {
        if (c.startDelay < this.lightsOut && this.t <= c.startDelay && this.t + dt > c.startDelay) {
          this.emit('jump', [c.idx], `${this.name(c.idx)} jumps the start`);
        }
      }
    }
    this.formColumns();
    const envs = new Float64Array(this.cars.length);
    const ctls = this.cars.map((c, i): Controls => {
      if (c.inPit) return { vTarget: c.st.v, deltaTarget: c.st.delta };
      if (this.t < c.startDelay || c.status === 'stopped' || c.status === 'out') return { vTarget: 0, deltaTarget: c.st.delta };
      if (c.status === 'spin' || c.status === 'crash') return { vTarget: 0, deltaTarget: c.st.delta, free: true };
      if (c.status === 'retiring') {
        // Losing power: slow down gently and drive off the nearer side of the road into the
        // run-off, well clear of the edge (phase E2: a retired car needs no flag). One already
        // further out stays where it is.
        // It keeps rolling at a crawl until it is there (stopping short left slow retirements on
        // the road).
        const side = c.d >= 0 ? 1 : -1;
        const edge = this.track.half(c.st.s, side);
        const park = side * Math.max(Math.abs(c.d), edge + RETIRE_PARK);
        const parked = Math.abs(c.d) >= edge + RETIRE_PARK - 0.5;
        const vTarget = parked ? Math.max(0, c.st.v - 4 * this.dt) : Math.max(Math.min(c.st.v, RETIRE_CRAWL), c.st.v - 4 * this.dt);
        return { vTarget, deltaTarget: park - c.lanes.lineD(c.st.s), runWide: true };
      }
      // Flags (phase I): no racing in or approaching a yellow, under the VSC or the red flag, and
      // the speed they allow; a car owing a place lifts to give it back.
      const lim = M && !c.finished ? M.limit(c) : null;
      const owes = this.stewards && !c.finished ? this.stewards.yieldTo(c) : -1;
      const ctl = this.controls(i, this.neighbours(i, envs), (lim?.neutral ?? false) || owes >= 0);
      if (lim && lim.vCap < ctl.vTarget) ctl.vTarget = lim.vCap;
      if (M?.red && !c.finished) ctl.vTarget = Math.min(ctl.vTarget, this.stationSpeed(c));
      if (owes >= 0) ctl.vTarget = Math.min(ctl.vTarget, GIVE_BACK * c.plans.envelope(c.st.s, c.st.delta));
      if (this.sc && !c.finished) {
        ctl.vTarget = Math.min(ctl.vTarget, this.queueSpeed(c));
      }
      if (this.rolling && !this.green) ctl.vTarget = Math.min(ctl.vTarget, this.rollingSpeed());
      // Off the line: a poor launch (wheelspin, bog-down) gets only part of the drive.
      if (c.launch < 1 && this.t < c.startDelay + LAUNCH.time) {
        ctl.vTarget = Math.min(ctl.vTarget, c.st.v + c.launch * Math.max(0, c.model.maxDrive(c.st.v, 0)) * dt);
      }
      if (this.wx) this.liftForPuddle(c, ctl);
      this.pitLine(c, ctl);
      return ctl;
    });
    const prev = this.cars.map((c) => c.st.dist);
    const edgeWall = this.opts.incidents === false;
    // Squeezed over the edge by a car alongside counts as a touch for blaming an off on it,
    // even when the two never actually touch (the squeezed driver gave way). Not by a car at a
    // standstill: steering round a wreck onto the grass isn't being squeezed by it (it was logged
    // as contact with the wreck, from a car creeping by at walking pace).
    ctls.forEach((ctl, i) => {
      const j = ctl.squeezedBy ?? -1;
      if (j >= 0 && this.cars[j].st.v > 1) {
        const c = this.cars[i], g = this.track.gap(this.cars[j].st.s, c.st.s);
        c.lastTouchT = this.t;
        c.lastTouchWith = j;
        c.lastTouchLevel = g >= -ROOM_LEVEL;
      }
    });
    this.cars.forEach((c, i) => {
      if (c.status === 'out') return;
      if (c.inPit) { this.pitStep(c); return; }
      let r = this.tyreRatio(c);
      // Aquaplaning (phase H): deep water at speed takes the grip away, whatever the plan expected.
      if (this.wx && c.tyre) {
        const a = aquaplane(familyOf(c.tyre.compound), this.wx.under[i], c.st.v);
        if (a < 1) { r *= a; this.aquaplaned(c, a); }
      }
      if (r !== 1) { const f = ctls[i].effects ?? NO_EFFECTS; ctls[i].effects = { ...f, grip: f.grip * r }; }
      stepCar(c.st, ctls[i], c.model, c.lanes, dt, edgeWall);
    });
    if (this.tyreOpts) this.cars.forEach((c, i) => { if (c.status !== 'out') this.tyresStep(c, ctls[i]); });
    // Debris under the wheels (phase I): a puncture now and then, the piece knocked aside.
    if (M && M.debris.length) this.cars.forEach((c, i) => {
      if (c.inPit || c.status === 'out' || c.st.v < 5) return;
      const hit = M.runOver(c, c.st.s - (c.st.dist - prev[i]));
      if (hit !== -2) this.puncture(c, `at ${this.cornerName(c.st.s)}`, 'from debris', hit >= 0 ? hit : undefined);
    });
    this.moveSafetyCar();
    this.t += dt;
    this.tick++;
    for (const c of this.cars) c.d = c.lanes.dOf(c.st.s, c.st.delta);
    if (this.water) {
      // Tyres push the water off the cells they cross (a drying line forms where the field drives).
      const w = this.water;
      for (const c of this.cars) {
        if (c.inPit || c.status === 'out' || this.track.offEdge(c.st.s, c.d)) { w.forget(c.idx); continue; }
        w.clear(c.idx, c.st.s, c.d, c.st.v);
      }
    }
    if (this.pitGeom) for (const c of this.cars) if (c.strat?.boxing && !c.inPit && !c.finished && c.st.dist >= c.strat.entryDist) this.enterPit(c);

    for (const hit of resolveCollisions(this.cars, this.lanes, edgeWall)) {
      const key = Math.min(hit.a, hit.b) * 1000 + Math.max(hit.a, hit.b);
      // Cars leaning on each other log one contact, not one per tick. But a hit with no contact on
      // record for the pair (the touches before it were too soft to log) is logged, so whatever
      // it causes has a cause.
      const last = this.pairEvent.get(key);
      const logged = last !== undefined && this.t - this.events[last].t <= INCIDENTS.causeWindow;
      if (hit.closing > 1 && ((this.contactCooldown.get(key) ?? -Infinity) < this.t - 2 || !logged)) {
        const ev = this.emit('contact', [hit.a, hit.b], `Contact: ${this.name(hit.a)} and ${this.name(hit.b)}`);
        this.pairEvent.set(key, ev);
        this.cars[hit.a].cause = this.cars[hit.b].cause = ev;
        if (this.stewards) {
          this.contactClosing.set(ev, hit.closing);
          const last = this.frames[this.frames.length - 1];
          this.stewards.contact(ev, hit.a, hit.b, hit.closing, (i) => last[i * FRAME_STRIDE + 1]);
          const A = this.cars[hit.a], B = this.cars[hit.b];
          let mid = (A.st.s + B.st.s) / 2;
          if (Math.abs(A.st.s - B.st.s) > this.track.length / 2) mid += this.track.length / 2;
          this.marshals!.drop(mid % this.track.length, (A.d + B.d) / 2, hit.closing, ev);
        }
      }
      this.contactCooldown.set(key, this.t);
      const A = this.cars[hit.a], B = this.cars[hit.b];
      A.lastTouchT = B.lastTouchT = this.t;
      A.lastTouchWith = hit.b;
      B.lastTouchWith = hit.a;
      // Level (owed room) unless it's more than ROOM_LEVEL behind the car it touched: a car a few
      // metres back pushed wide in a touch ran out of room (phase E, the user's Monza s5 ruling:
      // Kowalski three wide into T9, "a few meters behind", not entitled).
      const g = this.track.gap(B.st.s, A.st.s);
      A.lastTouchLevel = g >= -ROOM_LEVEL;
      B.lastTouchLevel = -g >= -ROOM_LEVEL;
      if (hit.closing > 1 && !edgeWall) this.contactIncidents(hit, this.pairEvent.get(key) ?? -1);
    }
    if (!edgeWall) this.incidents();
    this.cars.forEach((c, i) => this.timing(c, prev[i]));
    if (this.strategyOn) {
      for (const c of this.cars) {
        const s = c.strat;
        if (!s || c.dnf || c.finished) continue;
        if (c.st.dist >= s.nextDecision) {
          s.nextDecision += this.track.length;
          if (!c.inPit && c.status === 'run') this.decide(c);
        }
        if ((this.tick + c.idx) % 60 === 0) this.drive(c);
      }
    }
    const order = this.log();
    this.detectPasses(order);
    if (this.tick % TRAIN_EVERY === 0) this.sampleTrains();
    // The stewards rule on what's still open once the race is over (tuning pass: a case in the last
    // 30 s, Monza s2 Abreu into Alvarez on the last lap, was still under investigation at the end).
    if (this.stewards && this.finished) this.stewards.closeOut();
  }

  /** The corner nearest to s (by apex), for incident lines. */
  cornerName(s: number): string {
    if (!this.corners.length) return 'the track';
    const L = this.track.length, ds = this.track.ds;
    let best = this.corners[0], bd = Infinity;
    for (const c of this.corners) {
      let g = Math.abs(c.apex * ds - s);
      g = Math.min(g, L - g);
      if (g < bd) { bd = g; best = c; }
    }
    return best.name;
  }

  /** The car's most recent slide, mistake or contact event, if recent enough to blame. */
  private causeOf(c: RaceCar): number {
    return c.cause >= 0 && this.t - this.events[c.cause].t <= INCIDENTS.causeWindow ? c.cause : -1;
  }

  private canCrash(c: RaceCar): boolean {
    return !c.finished && (c.status === 'run' || c.status === 'spin' || c.status === 'stopped');
  }

  private startSpin(c: RaceCar, cause: number, where = 'at'): void {
    c.status = 'spin';
    c.vSpin = Math.max(c.st.v, 1);
    c.yawRate = (c.rng.next() < 0.5 ? -1 : 1) * (2.5 + 2.5 * c.rng.next());
    c.craft.mistake = null;
    c.craft.mode = 'line';
    this.emit('spin', [c.idx], `${this.name(c.idx)} spins ${where} ${this.cornerName(c.st.s)}`, cause);
  }

  private startCrash(c: RaceCar, cause: number): void {
    if (c.status !== 'spin') c.yawRate = (c.rng.next() < 0.5 ? -1 : 1) * (2 + 3 * c.rng.next());
    c.vSpin = Math.max(c.st.v, 1);
    c.status = 'crash';
    c.dnf = true;
    c.craft.mistake = null;
    this.emit('crash', [c.idx], `${this.name(c.idx)} crashes out at ${this.cornerName(c.st.s)}`, cause);
  }

  /**
   * Retire car i (a mechanical failure or a puncture; Phase 6 scenarios and the checks use it):
   * it slows and drives off the road into the run-off (phase E2: the user's rule, so it needs no
   * flag), and stays there as an obstacle until the marshals clear it. `why` is said in the event
   * ("with a puncture"), and `cause` is the event that led to it.
   */
  retire(i: number, stuck = false, why = '', cause?: number): void {
    const c = this.cars[i];
    if (c.dnf || c.finished) return;
    c.status = 'retiring';
    c.dnf = true;
    c.craft.mistake = null;
    c.craft.mode = 'line';
    const where = this.cornerName(c.st.s);
    this.emit('retire', [i], stuck ? `${this.name(i)} is stuck at ${where} and retires` : `${this.name(i)} retires${why ? ` ${why}` : ''} at ${where}`,
      cause ?? (stuck && c.offEvent >= 0 ? c.offEvent : undefined));
  }

  /**
   * A puncture (phase E2). On its last lap (or once the leader has the flag) the driver pushes on
   * to the finish on what grip the tyre leaves; earlier, they retire.
   */
  private puncture(c: RaceCar, where: string, how: string, cause?: number): void {
    if (!c.tyre || c.tyre.punctured || c.dnf || c.finished) return;
    c.tyre.punctured = true;
    const last = c.crossings >= this.laps - 1 || this.leaderFinished;
    // One lap more to go: limp on only if the car can still beat someone to the flag (the user's
    // rule, 2026-11-29).
    const beats = !last && c.crossings === this.laps - 2 ? this.limpBeats(c) : -1;
    const tail = last ? ': last lap, pushes on to the flag' : beats >= 0 ? `: limps on, still ahead of ${this.name(beats)} at the flag` : '';
    // With a pit lane (phase G, the user's ruling): limp to the box for a new set instead of retiring.
    const pits = !last && beats < 0 && !!this.pitGeom && !!c.strat && !c.inPit;
    const ev = this.emit('puncture', [c.idx], `${this.name(c.idx)} has a puncture ${how} ${where}${tail}${pits ? ': limps to the pits' : ''}`, cause);
    if (pits) { c.strat!.boxing = ''; this.callStop(c, 'puncture', null); }
    else if (!last && beats < 0) this.retire(c.idx, false, 'with a puncture', ev);
  }

  /**
   * A punctured car with up to two laps left: a running car behind it that it would still beat to
   * the flag at its punctured lap time (each car at its plan's lap time from where it is now), or
   * -1 if none.
   */
  private limpBeats(c: RaceCar): number {
    const L = this.track.length;
    const rem = (this.laps * L - c.st.dist) / L;
    const limp = this.plansFor(c.entrant, c.damageLevel, planGrip(tyreGrip(c.tyre!)), c.planMass, 0, c.lanes).plans.lapTime;
    const mine = rem * limp;
    // Named: the one it beats by least (the place at stake).
    let best = -1, margin = Infinity;
    for (const j of this.order()) {
      const o = this.cars[j];
      if (o === c || o.dnf || o.finished || o.status !== 'run' || o.st.dist >= c.st.dist) continue;
      const gap = this.gapTo(j, c.idx);
      if (!Number.isFinite(gap)) continue;
      const m = gap + rem * o.plans.lapTime - mine;
      if (m > 0 && m < margin) { margin = m; best = j; }
    }
    return best;
  }

  // ---- Rain (phase H) ----

  /** The water the field feels (mm): the median of the running cars' `wetFeel` (the geometric line's at the start). */
  private fieldFeel(): number {
    if (!this.cars) return this.water!.lineMean();
    const xs = this.cars.filter((c) => !c.dnf && c.status !== 'out' && !c.inPit).map((c) => c.wetFeel).sort((a, b) => a - b);
    return xs.length ? xs[xs.length >> 1] : this.water!.lineMean();
  }

  /** The line level (LEVELS) for h mm on the line, from level `from` (hysteresis). */
  private lineLevel(h: number, from: number): number {
    let lv = from;
    while (lv < LEVELS.up.length - 1 && h > LEVELS.up[lv + 1]) lv++;
    while (lv > 0 && h < LEVELS.down[lv]) lv--;
    return lv;
  }

  /** Rain, drainage, the water under each car, the logs, and every WX_REFRESH s new wet surfaces. */
  private weatherStep(): void {
    const wx = this.wx!, w = this.water!, rain = this.rain!;
    rain.startLap(this.leaderLap, this.wxT);
    const r = rain.now(this.wxT);
    if (this.t >= wx.nextStep) {
      w.step(r, WATER.step);
      wx.nextStep = this.t + WATER.step;
    }
    for (const c of this.cars) {
      const u = c.inPit ? 0 : w.underCar(c.st.s, c.d);
      wx.under[c.idx] = u;
      if (!c.inPit && c.status === 'run' && !this.track.offEdge(c.st.s, c.d)) c.wetFeel += ((u - c.wetFeel) * this.dt) / WET_FEEL;
    }
    // Say what the rain does, in steps (none, light, steady, heavy).
    const said = r < 0.05 ? 0 : r < 0.35 ? 1 : r < 0.7 ? 2 : 3;
    if (said !== wx.rainSaid) {
      if (wx.rainSaid >= 0 || said > 0) this.emit('weather', [], ['Rain stops', 'Light rain', 'Steady rain', 'Heavy rain'][said] + (said > wx.rainSaid && wx.rainSaid >= 0 ? ': getting heavier' : ''));
      wx.rainSaid = said;
    }
    if (this.t >= wx.nextLog) {
      const line = this.fieldFeel();
      this.rainLog.push({ t: this.t, rain: r, line, road: w.mean() });
      this.waterLog.push({ t: this.t, grid: w.snapshot(WATER_LOG_NODES) });
      wx.history.push({ t: this.t, h: line });
      if (wx.history.length > 40) wx.history.shift();
      wx.nextLog = this.t + WX_LOG;
    }
    if (this.t >= wx.nextRefresh) {
      this.refreshWet();
      wx.nextRefresh = this.t + WX_REFRESH;
    }
  }

  /** New wet surfaces from the water now, the line level, and every car's lanes and plans for them. */
  private refreshWet(): void {
    const wx = this.wx!, w = this.water!;
    const line = this.fieldFeel();
    let lv = this.lineLevel(line, wx.level);
    // Down a level only once the line the field would move to is that dry too (it had no tyres on
    // it, so it dries later than the one they drove: without this, the field flipped between the two).
    while (lv < wx.level) {
      const lead = this.cars[this.order()[0]] ?? this.cars[0];
      const base = lead.entrant.lanes ?? this.lanes;
      const lower = lv === 0 ? base : this.wetLine(base, lead.entrant.car, lv);
      if (w.lineMean(lower.line.d) < LEVELS.down[lv + 1]) break;
      lv++;
    }
    if (lv !== wx.level) this.emit('weather', [], LEVEL_WORDS[lv] + (lv < wx.level ? ' (drying)' : ''));
    wx.level = lv;
    const dry = w.maxDepth() < 0.005;
    if (dry && !wx.drySaid) { this.emit('weather', [], 'Track dry'); wx.drySaid = true; }
    if (!dry) wx.drySaid = false;
    wx.surfaces = dry ? null : Object.fromEntries(FAMILIES.map((f) => [f, wetSurface(wx.base, wx.kinds, w, f)])) as Record<TyreFamily, Surface>;
    wx.lanes = new Map();
    for (const c of this.cars) if (c.status !== 'out') this.wetLanes(c);
  }

  /** A car's lanes for the line level and its tyre family on the wet surface now (re-plans on a change). */
  private wetLanes(c: RaceCar): void {
    const wx = this.wx!;
    const base = c.entrant.lanes ?? this.lanes;
    const lineLanes = wx.level === 0 ? base : this.wetLine(base, c.entrant.car, wx.level);
    const fam = familyOf(c.tyre?.compound);
    let lanes = lineLanes;
    if (wx.surfaces) {
      let byFam = wx.lanes.get(lineLanes);
      if (!byFam) wx.lanes.set(lineLanes, (byFam = new Map()));
      lanes = byFam.get(fam) ?? new LaneSet(this.track, undefined, { base: lineLanes, surface: wx.surfaces[fam] });
      byFam.set(fam, lanes);
    }
    if (lanes === c.lanes) return;
    // A new line: the same place across the road, as an offset from it.
    if (lanes.line !== c.lanes.line) c.st.delta = c.d - lanes.lineD(c.st.s);
    c.lanes = lanes;
    this.replan(c);
  }

  /** The fast line for a class on a wet road at line level lv (a uniform reference road, so it can be stored). */
  private wetLine(base: LaneSet, spec: CarSpec, lv: number): LaneSet {
    let byKey = wetLines.get(base);
    if (!byKey) wetLines.set(base, (byKey = new Map()));
    const key = JSON.stringify([lineShape(spec), lv, this.physics.gripLevel, this.physics.drag]);
    let ls = byKey.get(key);
    if (!ls) {
      const track = this.track;
      byKey.set(key, (ls = new LaneSet(track, pathFromOffsets(track, wetOffsets(track, spec, this.physics, lv)))));
    }
    return ls;
  }

  /** Aquaplaning: an event when it bites (grip under 80%), once per car per 5 s. */
  /**
   * A puddle the driver has aquaplaned in before: while the water there is still deep enough to
   * float the tyres, they lift to AQUA.speed for it, from AQUA_LOOK s before it. The first time
   * through is the surprise (every car aquaplaned at Silverstone T14 on every lap).
   */
  private liftForPuddle(c: RaceCar, ctl: Controls): void {
    const known = this.wx!.puddles[c.idx];
    if (!known.size || !c.tyre || c.st.v <= AQUA.speed) return;
    const depth = AQUA.depth[familyOf(c.tyre.compound)], L = this.track.length;
    const b0 = Math.floor(c.st.s / AQUA_BIN), b1 = Math.floor((c.st.s + c.st.v * AQUA_LOOK) / AQUA_BIN), nb = Math.ceil(L / AQUA_BIN);
    for (let b = b0; b <= b1; b++) {
      if (!known.has(b % nb)) continue;
      const ahead = Math.max(0, b * AQUA_BIN - c.st.s);
      // The water where the car will be in this bin (its middle, or here if already in it).
      if (this.water!.underCar((c.st.s + Math.max(ahead, b === b0 ? 0 : AQUA_BIN / 2)) % L, c.d) <= depth) continue;
      // The speed that brakes down to AQUA.speed by the bin (a gentle 6 m/s²).
      ctl.vTarget = Math.min(ctl.vTarget, Math.sqrt(AQUA.speed * AQUA.speed + 2 * 6 * ahead));
      break;
    }
  }

  private aquaplaned(c: RaceCar, a: number): void {
    const wx = this.wx!;
    if (a < AQUA_LEARN) wx.puddles[c.idx].add(Math.floor(c.st.s / AQUA_BIN));
    if (a > 0.8 || (wx.aquaT.get(c.idx) ?? -Infinity) > this.t - 5) return;
    wx.aquaT.set(c.idx, this.t);
    this.emit('aquaplane', [c.idx], `${this.name(c.idx)} aquaplanes at ${this.cornerName(c.st.s)}`);
  }

  /** Why a crossover stop, in a few words: the tyres it's for and what the track is doing. */
  /**
   * A change of tyre family waits for the conditions, whatever the forecast says: rain tyres once
   * it is raining or the car feels a damp road, slicks once the rain has all but stopped (teams
   * went onto wets on a dry track two laps before the rain, Yas long rain s1, to save a stop).
   */
  private changeNow(c: RaceCar, cur: Compound, to: Compound): boolean {
    if (!this.water || familyOf(to) === familyOf(cur)) return true;
    const r = this.rain!.now(this.wxT);
    return isRainTyre(to) ? r > CHANGE_RAIN || c.wetFeel > LEVELS.up[1] : r <= SLICK_RAIN;
  }

  private crossoverWords(from: Compound, to: Compound): string {
    const r = this.rain ? this.rain.now(this.wxT) : 0;
    if (!isRainTyre(to)) return 'slicks: the line is drying';
    if (to === 'wet') return `wets: ${r > 0.6 ? 'heavy rain' : this.fieldFeel() > LEVELS.up[3] ? 'standing water' : 'the rain is getting heavier'}`;
    return from === 'wet' ? 'inters: the rain is easing' : `inters: ${r > 0.05 ? 'rain' : 'a damp track'}`;
  }

  /**
   * The team's weather for its planner: every compound, push 0 only (the driver still pushes and
   * saves by feel), and the cost of the forecast water on the line, lap by lap. The team's view
   * lags (or for a risk-taker, leads) the water it can see, unless a car on another tyre has just
   * shown it the answer with a quicker lap.
   */
  private weatherPlan(m: StrategyModel, laps: number, t: number, c: RaceCar | null): Partial<PlanOptions> {
    if (!this.water || !this.rain || laps <= 0) return {};
    const wx = this.wx!, now = c ? c.wetFeel : this.fieldFeel();
    let h0 = now;
    const tw = c?.strat?.wx;
    if (tw && wx.history.length >= 2) {
      const a = wx.history[Math.max(0, wx.history.length - 4)], b = wx.history[wx.history.length - 1];
      const slope = b.t > a.t ? (b.h - a.h) / (b.t - a.t) : 0;
      h0 = Math.max(0, now - slope * tw.lag);
      if (this.shownTheWay(c!)) h0 = now;
    }
    const pts = this.rain.forecast(m.lap).map((p) => ({ t: p.t + (tw?.rainShift ?? 0), rain: Math.max(0, Math.min(1, p.rain * (1 + (tw?.rainErr ?? 0)))) }));
    const hs = lineForecast(h0, t, pts, m.lap, laps, this.clearLine(m.lap));
    return { compounds: ALL_COMPOUNDS, pushes: [0], weather: weatherCost(m.lap, m.sens, hs, ALL_COMPOUNDS, this.tyreOpts?.trackTemp ?? TYRE.refTrack) };
  }

  /** The field's tyres clearing the racing line (1/s): each car crossing a line cell clears WATER.clear of it, about half the time. */
  private clearLine(lap: number): number {
    const running = this.cars ? this.cars.filter((c) => !c.dnf && c.status !== 'out').length : this.opts.entrants.length;
    return (WATER.clear * 0.5 * running) / Math.max(30, lap);
  }

  /** A car on another tyre family did its last lap quicker than this car's by a clear margin. */
  private shownTheWay(c: RaceCar): boolean {
    const mine = c.lapTimes[c.lapTimes.length - 1], fam = familyOf(c.tyre?.compound);
    if (!(mine > 0 && mine < Infinity)) return false;
    return this.cars.some((o) => o !== c && !o.dnf && !o.inPit && familyOf(o.tyre?.compound) !== fam && (o.lapTimes[o.lapTimes.length - 1] ?? Infinity) < mine - 1.5 && o.crossings >= c.crossings - 1);
  }

  // ---- Pit stops and strategy (phase G) ----

  /** Approaching the pits: across to the pit side's edge and down to the lane's speed; leaving, hold the exit line. */
  private pitLine(c: RaceCar, ctl: Controls): void {
    const g = this.pitGeom, s = c.strat;
    if (!g || !s) return;
    if (s.boxing && !c.finished) {
      const toGo = s.entryDist - c.st.dist;
      if (toGo < PIT.approach) {
        ctl.deltaTarget = g.sideIn * (this.lanes.limAt(c.st.s, g.sideIn) - 0.5) - c.lanes.lineD(c.st.s);
        const vIn = capAt(s.cap, g.pIn);
        const b = 0.8 * c.model.maxBrake(c.st.v, 0);
        ctl.vTarget = Math.min(ctl.vTarget, Math.sqrt(vIn * vIn + 2 * b * Math.max(0, toGo)));
      }
    }
    if (c.st.dist < c.exitHold) ctl.deltaTarget = g.sideOut * (this.lanes.limAt(c.st.s, g.sideOut) - 0.5) - c.lanes.lineD(c.st.s);
  }

  /** The team calls the car in at the end of this lap; `plan` is the plan with this stop in it (null: re-plan at the stop). */
  /** Which safety car or VSC is out ('' for none), to allow one cheap stop under each. */
  private scKey(): string {
    if (this.sc?.phase === 'out') return `sc${this.sc.event}`;
    const v = this.marshals?.vsc;
    return v ? `vsc${v.since}` : '';
  }

  private callStop(c: RaceCar, reason: string, plan: Plan | null): void {
    const s = c.strat!, g = this.pitGeom!;
    if (s.boxing) return;
    s.boxing = reason;
    const sc = this.scKey();
    if (sc) s.scStop = sc;
    s.entryDist = this.nextDistAt(c.st.dist + 1, g.sIn);
    if (plan) {
      s.plan = plan;
      this.stratLog.push({ t: this.t, car: c.idx, stints: plan.stints.map((x) => ({ ...x })), why: reason });
    }
  }

  /**
   * The two laps after an undercut: what `me` gains on `rival` by stopping now onto `next` driven at
   * `push`, the rival stopping a lap later (s). Each at the push it will drive (tuning pass G-1: at
   * push 0 for both, a GT3 onto mediums it must nurse to the flag was planned 1.1 s a lap quicker
   * than the car on old hards; it was level, and 3% of tries got ahead).
   */
  private undercutGain(me: RaceCar, rival: RaceCar, next: Compound, push: Push): number {
    const m = me.strat!.model, r = rival.strat!.model;
    const rc = rival.tyre?.compound ?? 'hard', rw = rival.tyre?.wear ?? 0;
    const rNext = rival.strat!.plan.stints[1]?.compound ?? next;
    const rRate = rival.strat!.rate > 0 ? rival.strat!.rate : r.wear[rc];
    const rPush = Math.max(-2, Math.min(2, Math.round(rival.push))) as Push, rNextPush = rival.strat!.plan.stints[1]?.push ?? 0;
    const meA = lapAt(m, next, 0.5 * m.wear[next], push) + m.outLap[next];
    const rivalA = lapAt(r, rc, rw + 0.5 * rRate, rPush);
    const meB = lapAt(m, next, 1.5 * m.wear[next], push);
    const rivalB = lapAt(r, rNext, 0.5 * r.wear[rNext], rNextPush) + r.outLap[rNext];
    return rivalA - meA + (rivalB - meB);
  }

  /**
   * Would `c`, stopping now, come out of the lane just behind another car (not `target`): one now
   * between `pitLoss − STRAT.rejoinGap` and `pitLoss` s behind it (tuning pass G-1: GT3 undercuts
   * rejoined 5–7 places down, stuck at ~0.5 s a lap, and 3% got ahead).
   */
  private rejoinsInTraffic(c: RaceCar, target: RaceCar): boolean {
    const loss = c.strat!.model.pitLoss;
    for (const o of this.cars) {
      if (o === c || o === target || o.dnf || o.finished || o.inPit || o.status !== 'run' || o.strat?.boxing) continue;
      const g = this.gapTo(o.idx, c.idx);
      if (g > loss - STRAT.rejoinGap && g < loss) return true;
    }
    return false;
  }

  /** The once-a-lap strategy call, before the pit entry: re-plan the stints, and stop or stay out. */
  private decide(c: RaceCar): void {
    const s = c.strat!, t = c.tyre!, L = this.track.length;
    const cur = t.compound ?? 'hard';
    // The wear seen since the last call (not across a stop), and from it how hard this driver is on tyres.
    if (s.lastLap >= 0 && c.crossings > s.lastLap) {
      const r = (t.wear - s.lastWear) / (c.crossings - s.lastLap);
      s.rate = s.rate < 0 ? r : 0.5 * s.rate + 0.5 * r;
      const ref = (s.model.wear[cur] / s.factor) * PUSH.wear[pushIndex(c.push)];
      if (ref > 0 && r > 0) {
        const f = Math.max(0.6, Math.min(1.6, r / ref));
        const nf = 0.7 * s.factor + 0.3 * f;
        for (const k of COMPOUND_NAMES) s.model.wear[k] *= nf / s.factor;
        s.factor = nf;
      }
    }
    s.lastWear = t.wear;
    s.lastLap = c.crossings;
    const lapsToGo = this.laps - Math.max(0, c.crossings);
    if (!this.pitGeom || lapsToGo <= STRAT.flagLaps || s.boxing) return;
    if (t.punctured) { this.callStop(c, 'puncture', null); return; }
    const opts: PlanOptions = { twoCompounds: this.twoCompounds, used: s.used, current: { compound: cur, wear: t.wear }, ...this.weatherPlan(s.model, lapsToGo, this.wxT, c) };
    const seq = s.plan.stints.slice(1).map((x) => x.compound);
    // With weather, the conditions move the plan: no holding to the chosen compounds.
    let list = this.water ? allPlans(s.model, lapsToGo, opts) : allPlans(s.model, lapsToGo, { ...opts, sequence: seq });
    if (!list.length) list = allPlans(s.model, lapsToGo, opts);
    if (!list.length) { this.callStop(c, 'worn', null); return; }
    const best = list[0];
    const stopNow = list.find((p) => p.stints.length > 1 && p.stints[0].laps === 1) ?? null;
    // Safety car out: a stop now costs less (the field is slow, the lane isn't). Once per safety
    // car, never for less than nothing (the queue closes up: time made in the lane is given back),
    // and only for a real gain from the tyres (tuning pass G-3: at Yas, the lane costed at -8.8 s,
    // 13 cars stopped again under the same safety car for new softs on 2% worn ones).
    const scNow = this.scKey();
    if (scNow && s.scStop !== scNow) {
      const all = allPlans(s.model, lapsToGo, opts);
      const cheap = allPlans(s.model, lapsToGo, { ...opts, pitLossNow: Math.max(0, s.pitLossSC) }).find((p) => p.stints.length > 1 && p.stints[0].laps === 1);
      const stay = all.find((p) => p.stints.length === 1 || p.stints[0].laps > 1);
      if (cheap && (!stay || cheap.time < stay.time - STRAT.scGain)) { this.callStop(c, this.sc ? 'safety car' : 'VSC', cheap); return; }
    }
    if (best.stints.length > 1 && best.stints[0].laps === 1 && this.changeNow(c, cur, best.stints[1].compound)) {
      const to = best.stints[1].compound;
      const why = this.water && familyOf(to) !== familyOf(cur) ? this.crossoverWords(cur, to) : 'planned';
      this.callStop(c, why, best);
      return;
    }
    // Undercuts and covers are slick-on-slick calls: not when a stop now changes tyre family, or the line is wet.
    const wetCall = !!this.water && (c.wetFeel > 0.02 || isRainTyre(cur) || (stopNow !== null && isRainTyre(stopNow.stints[1]?.compound)));
    if (stopNow && best.stints.length > 1 && lapsToGo > 3 && !wetCall) {
      const ord = this.order(), pos = ord.indexOf(c.idx);
      // Undercut the car ahead: stop now, a lap before it can.
      if (best.stints[0].laps <= STRAT.undercutWindow && pos > 0) {
        const a = this.cars[ord[pos - 1]];
        if (a.strat && a.tyre && !a.inPit && !a.dnf && !a.finished && a.status === 'run' && !a.strat.boxing && a.st.dist - c.st.dist < L / 2 && a.tyre.wear >= t.wear - 0.05) {
          const gap = this.gapTo(c.idx, a.idx);
          if (gap < STRAT.undercutGap && this.undercutGain(c, a, stopNow.stints[1].compound, stopNow.stints[1].push) > gap + 0.3 && !this.rejoinsInTraffic(c, a)) {
            this.callStop(c, `undercut on ${this.name(a.idx)}`, stopNow);
            return;
          }
        }
      }
      // The car behind has just stopped: cover it, or stay out for the overcut if its fresh tyres won't make up the gap.
      if (best.stints[0].laps <= STRAT.coverWindow) {
        const lap = s.model.lap;
        for (let k = this.pitStops.length - 1; k >= 0; k--) {
          const ps = this.pitStops[k];
          if (ps.tIn < this.t - 1.3 * lap) break;
          if (ps.ahead !== c.idx || !(ps.gapAhead < STRAT.coverGap) || ps.reason === 'puncture') continue;
          const b = this.cars[ps.car];
          if (!b.strat || b.dnf) continue;
          if (this.undercutGain(b, c, ps.to, b.strat.plan.stints[0]?.push ?? 0) > ps.gapAhead) { this.callStop(c, `covers ${this.name(b.idx)}`, stopNow); return; }
          break;
        }
      }
    }
    // Into the puncture zone before the stop: in now.
    if (s.rate > 0 && t.wear + s.rate > 0.97) { this.callStop(c, 'worn', stopNow); return; }
    const was = s.plan.stints.map((x) => `${x.compound}${x.laps}${x.push}`).join();
    s.plan = best;
    if (best.stints.map((x) => `${x.compound}${x.laps}${x.push}`).join() !== was && best.stints.length !== 1 + seq.length) {
      this.stratLog.push({ t: this.t, car: c.idx, stints: best.stints.map((x) => ({ ...x })), why: 're-plan' });
    }
  }

  /**
   * The driver's push level (every second): the plan's, adjusted by feel (the 60%): ease off a tyre
   * running hot; on the last set, nurse it if it won't reach the flag inside the puncture zone, push it
   * if there's grip to spare; in a fight, a draw between fighting and saving; push on the last lap.
   */
  private drive(c: RaceCar): void {
    const s = c.strat!, t = c.tyre;
    if (!t || c.status !== 'run' || c.inPit || c.crossings < 1 || this.sc) return;
    const stint = s.plan.stints[0];
    const lapsToGo = this.laps - c.crossings;
    const progress = Math.min(1, c.crossings / this.laps);
    const final = s.plan.stints.length === 1;
    const cur = t.compound ?? 'hard';
    const rate = s.rate > 0 ? s.rate : s.model.wear[cur] * PUSH.wear[pushIndex(c.push)];
    // What the driver thinks the wear will be at the end of this set (misread by `bias`).
    const seen = t.wear * (1 + s.bias), seenRate = rate * (1 + s.bias);
    const proj = seen + seenRate * (final ? lapsToGo : Math.max(1, stint.laps));
    const budget = STRAT.stintCap - proj;
    let p: number = stint.push;
    if (final) { if (proj > STRAT.stintCap + 0.03) p -= 1; else if (budget > 0.12) p += 1; }
    // A fight: the car within a second ahead or behind.
    const ord = this.order(), pos = ord.indexOf(c.idx);
    let rival = -1;
    for (const k of [pos - 1, pos + 1]) {
      const j = ord[k];
      if (j === undefined) continue;
      const o = this.cars[j];
      if (o.dnf || o.finished || o.inPit || o.status !== 'run') continue;
      const gap = k < pos ? this.gapTo(c.idx, j) : this.gapTo(j, c.idx);
      if (gap < 1) { rival = j; break; }
    }
    if (rival < 0) s.fight.rival = -1;
    else {
      if (s.fight.rival !== rival || this.t > s.fight.until) {
        // More likely to fight later, for a higher place, and with tyre to spend (the user's rulings).
        const top = 1 - pos / Math.max(1, this.cars.length - 1);
        const pFight = clamp01(0.2 + 0.45 * progress + 0.2 * top + 2 * budget);
        s.fight = { rival, fight: s.rng.next() < pFight, until: this.t + 2 * s.model.lap };
      }
      if (s.fight.fight) p = Math.max(p, progress > 0.8 || lapsToGo <= 3 ? 2 : 1);
    }
    // The last lap: the risk is worth it.
    if (lapsToGo <= 1) p = Math.max(p, rival >= 0 ? 2 : 1);
    // A tyre running hot: ease off, whatever else.
    const hi = compoundOf(t).hi;
    if (t.temp > hi + 3) s.hot = true;
    else if (t.temp < hi) s.hot = false;
    if (t.temp > hi + 8) p = Math.min(p, -2);
    else if (s.hot) p = Math.min(p, -1);
    if (t.punctured) p = 0;
    p = Math.max(-2, Math.min(2, Math.round(p)));
    if (p !== c.push && this.t >= s.pushHold) {
      c.push = p;
      s.pushHold = this.t + 5;
      this.planLog.push({ t: this.t, car: c.idx, tyre: c.planTyre, mass: c.planMass, push: p });
      this.replan(c);
    }
  }

  /** Into the pit lane where it leaves the road (or, not across to that side in time, round again). */
  private enterPit(c: RaceCar): void {
    const g = this.pitGeom!, s = c.strat!;
    if (this.marshals?.red) { s.entryDist += this.track.length; return; }
    if (c.status !== 'run' || c.dnf || c.finished || Math.abs(c.d - g.sideIn * this.lanes.limAt(c.st.s, g.sideIn)) > 3) {
      if (!c.dnf && !c.finished) s.entryDist += this.track.length;
      else s.boxing = '';
      return;
    }
    const ord = this.order(), pos = ord.indexOf(c.idx);
    const ahead = pos > 0 ? ord[pos - 1] : -1;
    const t = c.tyre!;
    const stop = this.pitStops.push({
      car: c.idx, lap: c.crossings + 1, tIn: this.t, tStop: NaN, tGo: NaN, tOut: NaN, from: t.compound ?? 'hard', to: t.compound ?? 'hard',
      wear: t.wear, reason: s.boxing, pos: pos + 1, ahead, gapAhead: ahead >= 0 ? this.gapTo(c.idx, ahead) : NaN, posOut: 0,
    }) - 1;
    c.pit = { p: g.pIn, v: c.st.v, phase: 'in', box: s.box, until: 0, dist0: c.st.dist, stop, err: false, ...(s.boxing === 'drive-through' ? { drive: true } : {}) };
    c.inPit = true;
    c.craft.mode = 'line';
    c.craft.mistake = null;
    c.following = -1;
    const why = s.boxing === 'planned' ? '' : ` (${s.boxing})`;
    this.emit('pit', [c.idx], `${this.name(c.idx)} pits from P${pos + 1}${why}`);
  }

  /** Another car of the team at the box (stationary, or still pulling away from it). */
  private boxBusy(c: RaceCar): boolean {
    for (const o of this.cars) {
      if (o === c || !o.pit || o.strat?.team !== c.strat!.team) continue;
      if (o.pit.phase === 'stop' || (o.pit.phase === 'out' && o.pit.p < o.pit.box + 6) || (o.pit.phase === 'in' && o.pit.p > c.pit!.p)) return true;
    }
    return false;
  }

  /** A car in the fast lane about to pass the box of `c` (within ~2.5 s), or -1: the crew waits for it. */
  private laneTraffic(c: RaceCar): number {
    const box = c.pit!.box;
    for (const o of this.cars) {
      const q = o.pit;
      if (o === c || !q || q.phase === 'stop' || (q.phase === 'in' && q.v < 0.5 && Math.abs(q.p - q.box) < 12)) continue;
      const gap = box - q.p;
      if (gap > -4 && gap < 60 && (gap <= 4 || gap / Math.max(1, q.v) < 2.5)) return o.idx;
    }
    return -1;
  }

  /** One tick in the pit lane. */
  private pitStep(c: RaceCar): void {
    const g = this.pitGeom!, P = c.pit!, s = c.strat!, dt = this.dt, L = this.track.length;
    if (P.phase === 'stop') {
      P.v = 0;
      if (this.t >= P.until) {
        const into = this.laneTraffic(c);
        if (into < 0 || P.err) {
          P.phase = 'out';
          this.pitStops[P.stop].tGo = this.t;
          if (into >= 0) {
            const ev = this.emit('release', [c.idx, into], `Unsafe release: ${this.name(c.idx)} released into ${this.name(into)}'s path`);
            this.events[ev].blame = c.idx;
            this.stewards?.release(ev, c.idx, into);
          }
        }
      }
    } else {
      let target = capAt(s.cap, P.p);
      let stopAt = Infinity;
      if (P.phase === 'in' && P.drive) {
        // A drive-through: past the box at the limit, no stop.
        if (P.p >= P.box) {
          P.phase = 'out';
          const ps = this.pitStops[P.stop];
          ps.tStop = ps.tGo = this.t;
          s.boxing = '';
          this.stewards?.served(c);
        }
      } else if (P.phase === 'in') {
        stopAt = this.boxBusy(c) ? P.box - 9 : P.box;
        target = Math.min(target, Math.sqrt(Math.max(0, 2 * PIT.brake * (stopAt - P.p))));
      }
      // Keep a gap to the car ahead in the fast lane (one stopped or waiting at its box is beside it).
      for (const o of this.cars) {
        const q = o.pit;
        if (o === c || !q || q.phase === 'stop' || (q.phase === 'in' && q.v < 0.5 && Math.abs(q.p - q.box) < 12)) continue;
        const gp = q.p - P.p;
        if (gp > 0 && gp < 80) target = Math.min(target, Math.sqrt(q.v * q.v + 2 * PIT.brake * Math.max(0, gp - PIT.queueGap)));
      }
      const v = P.v;
      const a = target > v ? Math.min(c.model.maxDrive(v, 0) * 0.9, (target - v) / dt) : Math.max(-c.model.maxBrake(v, 0), (target - v) / dt);
      P.v = Math.max(0, v + a * dt);
      P.p += P.v * dt;
      if (P.phase === 'in' && stopAt - P.p < 0.5 && P.v < 1.5) {
        P.p = Math.min(P.p, stopAt);
        P.v = 0;
        if (stopAt === P.box) this.service(c);
      }
      if (P.phase === 'out' && P.p >= g.pOut) { this.exitPit(c); return; }
    }
    const st = c.st;
    st.v = P.v;
    st.dist = P.dist0 + ((P.p - g.pIn) / (g.pOut - g.pIn)) * g.between;
    st.s = ((st.dist % L) + L) % L;
    st.aLong = 0; st.aLat = 0; st.usage = 0; st.slide = 0; st.wall = 0;
  }

  /** The stop: stationary time drawn, the new set fitted (the plan's next compound, or the best plan from here). */
  private service(c: RaceCar): void {
    const P = c.pit!, s = c.strat!, t = c.tyre!, g = this.pitGeom!, L = this.track.length;
    const preset = c.entrant.car.preset;
    const sf = stopFor(preset);
    let dur = Math.max(0.75 * sf.mean, sf.mean + sf.sd * s.rng.normal());
    if (s.rng.next() < STOP.slow) { const [a, b] = preset === 'f1' ? STOP.slowF1 : STOP.slowOther; dur += a + (b - a) * s.rng.next(); }
    P.phase = 'stop';
    P.until = this.t + dur;
    P.err = s.rng.next() < STOP.unsafe;
    const stop = this.pitStops[P.stop];
    stop.tStop = this.t;
    const left = Math.max(1, Math.round(this.laps - (P.dist0 + g.between) / L));
    let rest: Plan | null = null;
    if (s.plan.stints.length > 1 && s.plan.stints[0].laps === 1 && !t.punctured) rest = { stints: s.plan.stints.slice(1), time: s.plan.time };
    else rest = allPlans(s.model, left, { twoCompounds: this.twoCompounds, used: s.used, ...this.weatherPlan(s.model, left, this.wxT, c) })[0] ?? null;
    const next: Compound = rest?.stints[0].compound ?? 'hard';
    stop.from = t.compound ?? 'hard';
    stop.to = next;
    stop.wear = t.wear;
    t.compound = next;
    t.wear = 0;
    t.load = 0;
    t.temp = BLANKETS[preset ?? ''] ?? this.tyreOpts!.trackTemp;
    t.punctured = false;
    if (!s.used.includes(next)) s.used.push(next);
    s.plan = rest ?? { stints: [{ compound: next, laps: left, push: 0 }], time: 0 };
    s.boxing = '';
    s.stops++;
    s.rate = -1;
    s.bias = s.rng.normal() * 0.25 * (1 - c.entrant.driver.consistency);
    s.fight = { rival: -1, fight: false, until: 0 };
    c.push = 0;
    c.planTyre = planGrip(tyreGrip(t));
    this.planLog.push({ t: this.t + this.dt, car: c.idx, tyre: c.planTyre, mass: c.planMass, push: 0 });
    if (this.wx) this.wetLanes(c);
    this.replan(c);
    this.stratLog.push({ t: this.t, car: c.idx, stints: s.plan.stints.map((x) => ({ ...x })), why: 'stop' });
  }

  /** Back onto the track where the lane meets the road's edge, holding that edge to the exit line. */
  private exitPit(c: RaceCar): void {
    const g = this.pitGeom!, P = c.pit!, s = c.strat!, L = this.track.length;
    const st = c.st, dist = P.dist0 + g.between;
    st.dist = dist;
    st.s = ((dist % L) + L) % L;
    st.delta = g.sideOut * (this.lanes.limAt(st.s, g.sideOut) - 0.3) - c.lanes.lineD(st.s);
    st.vDelta = 0;
    st.acrossRoad = false;
    st.v = P.v;
    c.d = c.lanes.dOf(st.s, st.delta);
    c.exitHold = dist + PIT.exitHold;
    c.pit = null;
    c.inPit = false;
    c.stillSince = NaN;
    s.lastLap = c.crossings;
    s.lastWear = c.tyre!.wear;
    s.nextDecision = this.nextDistAt(dist, this.decisionS);
    const stop = this.pitStops[P.stop];
    stop.tOut = this.t;
    stop.posOut = this.order().indexOf(c.idx) + 1;
    this.emit('pit', [c.idx], P.drive ? `${this.name(c.idx)} serves the drive-through, rejoins P${stop.posOut}` : `${this.name(c.idx)} rejoins P${stop.posOut} on ${stop.to}s (stationary ${(stop.tGo - stop.tStop).toFixed(1)} s)`);
  }

  /** Spin car i now (a scenario hook, e.g. oil on the track; the checks use it). */
  spin(i: number): void {
    const c = this.cars[i];
    if (c.status === 'run' && !c.finished) this.startSpin(c, -1);
  }

  /** Crash car i now: it slides to a stop where it is, out of the race (a hook for the checks). */
  crash(i: number): void {
    const c = this.cars[i];
    if (!c.dnf && !c.finished && this.canCrash(c)) this.startCrash(c, -1);
  }

  /** A car's incident scale, times the race's incidentRate. */
  private scaleOf(c: RaceCar): number {
    return incidentScale(c.entrant.driver) * (this.opts.incidentRate ?? 1);
  }

  /** Lasting grip loss from an impact of `speed` m/s; the driver re-plans for the damaged car. */
  private addDamage(c: RaceCar, speed: number): void {
    const I = INCIDENTS;
    if (speed <= I.damageFrom) return;
    c.damage = Math.min(I.damageMax, c.damage + I.damagePer * (speed - I.damageFrom));
    const level = Math.floor(c.damage / I.damageStep + 1e-9) * I.damageStep;
    if (level <= c.damageLevel) return;
    c.damageLevel = level;
    this.damageLog.push({ t: this.t, car: c.idx, level });
    this.replan(c);
  }

  /** Spin and crash odds from a hit (closing speed, how off-centre), and damage. */
  private contactIncidents(hit: Contact, ev: number): void {
    const I = INCIDENTS;
    for (const k of [hit.a, hit.b]) {
      const c = this.cars[k];
      if (!this.canCrash(c)) continue;
      this.addDamage(c, hit.closing);
      const scale = this.scaleOf(c);
      const pCrash = Math.min(1, clamp01((hit.closing - I.contactCrash) / I.contactCrashSpan) * scale);
      const pSpin = Math.min(1, clamp01((hit.closing - I.contactSpin) / I.contactSpinSpan) * hit.angle * scale);
      const u = c.rng.next();
      if (u < pCrash) this.startCrash(c, ev);
      else if (c.status === 'run' && c.st.v > 5 && u < pCrash + pSpin) this.startSpin(c, ev);
    }
  }

  /** Per-tick incident physics: logged slides, spins, the barrier, offs and rejoins, stopping. */
  private incidents(): void {
    const I = INCIDENTS, dt = this.dt;
    for (const c of this.cars) {
      if (c.status === 'out') {
        const offRoad = this.track.offEdge(c.st.s, c.d, CAR_WIDTH);
        if (!c.cleared && this.t - c.outSince > (offRoad ? I.clearAfterOff : I.clearAfter)) {
          c.cleared = true;
          this.emit('cleared', [c.idx], `Marshals clear ${this.name(c.idx)}'s car at ${this.cornerName(c.st.s)}`);
        }
        continue;
      }
      if (c.inPit) continue;
      const i = c.idx;
      const excess = c.st.mu > 0 ? c.st.slide / c.st.mu : 0;
      if (c.st.slide > 0) c.lastSlideT = this.t;
      // Drift angle for the viewer: up to DRIFT.max where a spin becomes likely (square root, so
      // small slides show too), easing in and out. Pure display: nothing reads it back.
      if (c.status === 'run') {
        // Steering back onto the road from over the edge, the car's path bends back toward the
        // road, against the corner: the drift goes, quickly (it was drawn nose into the corner
        // while the car turned the other way, equal field seed 1 at T1).
        const returning = Math.abs(c.d) > this.lanes.limAt(c.st.s, c.d < 0 ? -1 : 1) - 0.2 && c.st.vDelta * Math.sign(c.d) < -0.5;
        const target = returning ? 0 : DRIFT.max * Math.sqrt(Math.min(1, excess / I.spinFrom)) * Math.sign(c.lanes.kappa(c.st.s, c.st.delta));
        c.drift += (target - c.drift) * Math.min(1, dt * (returning || Math.abs(target) > Math.abs(c.drift) ? DRIFT.rise : DRIFT.fall));
      } else c.drift = 0;
      if (c.status === 'run' && !c.finished) {
        if (excess > I.slideLog && this.t - c.lastSlideLog > 3) {
          c.lastSlideLog = this.t;
          c.cause = this.emit('slide', [i], `${this.name(i)} slides wide at ${this.cornerName(c.st.s)}`);
        }
        // A steadier, more careful driver holds a bigger slide before it goes (threshold) and
        // catches more of those that do (rate).
        const scale = this.scaleOf(c);
        const rate = I.spinRate * Math.max(0, excess - I.spinFrom / scale) * scale;
        // In the run-off, the off itself is to blame if nothing more recent is.
        if (rate > 0 && c.st.v > 10 && c.rng.next() < rate * dt) this.startSpin(c, this.causeOf(c) >= 0 || c.offEvent < 0 ? this.causeOf(c) : c.offEvent);
        // Power down on a kerb: near the limit of grip under throttle, the ridges can break the
        // rear loose. Odds by how much of the car is on it and how close to the limit it is.
        else if (c.status === 'run' && c.st.aLong > I.kerbSpinPower && c.st.v > 10 && c.st.usage > I.kerbSpinFrom) {
          const kerb = this.lanes.surface.kerbShare(c.st.s, c.d);
          // An aggressive throttle (style, phase D) spins on a kerb more often, a smooth one less.
          const sty = c.entrant.driver.style;
          const kRate = I.kerbSpinRate * kerb * ((c.st.usage - I.kerbSpinFrom) / (1 - I.kerbSpinFrom)) * scale * (sty ? 0.5 + sty.throttle : 1);
          if (kRate > 0 && c.rng.next() < kRate * dt) {
            c.cause = this.emit('slide', [i], `${this.name(i)} puts the power down on the kerb at ${this.cornerName(c.st.s)}`);
            this.startSpin(c, c.cause, 'on the kerb at');
          }
        }
      }
      if (c.st.wall > 0 && this.canCrash(c)) {
        const cause = c.offEvent >= 0 ? c.offEvent : this.causeOf(c);
        const p = Math.min(1, clamp01((c.st.wall - I.wallCrash) / I.wallCrashSpan) * this.scaleOf(c));
        this.addDamage(c, c.st.wall);
        if (c.rng.next() < p) {
          this.startCrash(c, cause);
          this.marshals?.drop(c.st.s, c.d, c.st.wall, this.events.length - 1, true);
        }
      }
      // Off and back on: off once the centre is past the edge, back on once the whole car is.
      // What put the wheels over the edge is what the off is blamed on.
      if (this.lanes.within(c.st.s, c.d)) c.edgeT = NaN;
      else if (Number.isNaN(c.edgeT)) c.edgeT = this.t;
      if (c.offEvent >= 0) {
        const info = this.offInfo.get(i);
        if (info) info.min = Math.min(info.min, c.st.v / Math.max(1, c.plans.envelope(c.st.s, c.st.delta)));
      }
      if (c.offEvent < 0 && isOffRoad(this.track, c.st.s, c.d)) {
        let cause = this.causeOf(c);
        const near = (t: number) => c.edgeT - t < 1;
        // A smaller slide than a logged moment, or a lean too gentle to log as contact, can still
        // carry a car off: log it now.
        if (cause < 0 && near(c.lastTouchT)) {
          const j = c.lastTouchWith;
          // Owed room (level beside the squeezer): the squeezer's fault. Not level: it had no
          // claim to the space and ran out of road (Monza T9, a car a length back on the inside).
          const level = c.lastTouchLevel;
          cause = c.cause = this.emit('contact', [i, j], level ? `Contact: ${this.name(j)} squeezes ${this.name(i)} wide` : `Contact: ${this.name(i)} runs out of room beside ${this.name(j)}`);
          this.events[cause].blame = level ? j : i;
          if (level && this.stewards) this.stewards.squeeze(cause, j, i);
        } else if (cause < 0 && near(c.lastSlideT)) cause = c.cause = this.emit('slide', [i], `${this.name(i)} slides wide at ${this.cornerName(c.st.s)}`);
        c.offEvent = this.emit('off', [i], `${this.name(i)} off at ${this.cornerName(c.st.s)}`, cause);
        if (this.stewards) {
          const ord = this.orders[this.orders.length - 1];
          const me = ord.indexOf(i);
          this.offInfo.set(i, { ahead: Array.from(ord.subarray(0, Math.max(0, me))), min: 1, t: this.t });
        }
        // Gravel, kerb edges, debris in the run-off (phase E2). One draw per off at speed.
        if (c.tyre && c.status === 'run' && c.st.v > PUNCTURE.offSpeed && c.punctureRng.next() < PUNCTURE.off) {
          this.puncture(c, `at ${this.cornerName(c.st.s)}`, 'off the road', c.offEvent);
        }
      } else if (c.offEvent >= 0 && c.status === 'run' && this.lanes.within(c.st.s, c.d)) {
        const where = this.events[c.offEvent].text.replace(/^.* off at /, '');
        const pos = this.order().indexOf(i) + 1;
        const rj = this.emit('rejoin', [i], `${this.name(i)} off at ${where}, rejoins P${pos}`, c.offEvent);
        const info = this.offInfo.get(i);
        if (this.stewards && info) {
          // Off by its own doing (a slide, a mistake, a contact it was blamed for), not pushed off.
          const cause = this.events[c.offEvent].cause;
          const ce = cause !== undefined ? this.events[cause] : undefined;
          const own = !ce || ce.type !== 'contact' || ce.blame === i;
          this.stewards.offEnded(c, rj, info.ahead, info.min, this.t - info.t, own);
          this.offInfo.delete(i);
        }
        c.offEvent = -1;
      }
      // Spinning or crashing: rotating, sliding to a stop.
      if (c.status === 'spin' || c.status === 'crash') {
        c.yaw = wrapAngle(c.yaw + c.yawRate * dt * Math.min(1, c.st.v / c.vSpin + 0.15));
        if (c.st.v < 0.3) {
          c.st.v = 0;
          c.st.vDelta = 0;
          if (c.status === 'crash') { c.status = 'out'; c.fixed = true; c.outSince = this.t; this.autoSafetyCar(c); }
          else { c.status = 'stopped'; c.restartAt = this.t + 1.5 + 1.5 * c.rng.next(); }
        }
      } else if (c.status === 'retiring' && c.st.v < 0.3) {
        c.st.v = 0;
        c.st.vDelta = 0;
        c.status = 'out';
        c.fixed = true;
        c.outSince = this.t;
        this.autoSafetyCar(c);
      } else if (c.status === 'run' && !c.finished && this.t > c.startDelay + 5) {
        // Beached: no way past (e.g. nose against a wreck at the barrier). Retire rather than
        // sit there for ever (the race could never finish).
        if (c.st.v > 0.5) c.stillSince = NaN;
        else if (Number.isNaN(c.stillSince)) c.stillSince = this.t;
        else if (this.t - c.stillSince > I.stuckAfter && !this.marshals?.red) this.retire(i, true);
      } else if (c.status === 'stopped') {
        // Turning the car round, then waiting for a gap in the traffic.
        const turn = 1.5 * dt;
        c.yaw = Math.abs(c.yaw) <= turn ? 0 : c.yaw - Math.sign(c.yaw) * turn;
        if (this.t >= c.restartAt && c.yaw === 0 && (this.clearBehind(c) || this.t > c.restartAt + 15)) {
          c.status = 'run';
          this.stewards?.rejoined(c);
        }
      }
    }
  }

  /**
   * Automatic safety car (option 'auto'): a car out of the race at rest on the road or touching
   * it (not deep in the run-off) brings it out.
   */
  private autoSafetyCar(c: RaceCar): void {
    // With flags on (phase I) race control calls it from what is on track (Marshals.step).
    if (this.marshals || this.opts.safetyCar !== 'auto' || this.track.offEdge(c.st.s, c.d, CAR_WIDTH)) return;
    let why = -1;
    for (let k = this.events.length - 1; k >= 0; k--) {
      const e = this.events[k];
      if ((e.type === 'crash' || e.type === 'retire') && e.cars[0] === c.idx) { why = k; break; }
    }
    this.deploySafetyCar(SAFETY_CAR.autoLaps, `${this.name(c.idx)} stopped at ${this.cornerName(c.st.s)}`, why);
  }

  /** No running car arriving within ~3 s in the stopped car's part of the road. */
  private clearBehind(me: RaceCar): boolean {
    const L = this.track.length;
    for (const o of this.cars) {
      if (o === me || o.dnf || o.inPit || o.status !== 'run' || o.st.v < 5) continue;
      let gap = me.st.s - o.st.s;
      if (gap < 0) gap += L;
      if (gap > 0 && gap < 200 && gap / o.st.v < 3 && Math.abs(o.d - me.d) < 6) return false;
    }
    return true;
  }

  /**
   * A pass is a swap in race distance between two running cars on the same lap, with the passer
   * clear by a car length, that holds for 1.5 s (so side-by-side wobbles don't count). Lapping
   * isn't a pass.
   */
  private detectPasses(order: number[]): void {
    const L = this.track.length;
    const n = this.cars.length;
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const A = this.cars[a], B = this.cars[b];
        if (A.finished || B.finished || A.dnf || B.dnf || A.st.dist < 0 || B.st.dist < 0) continue;
        const diff = A.st.dist - B.st.dist;
        if (Math.abs(diff) > L / 2) continue;
        const key = a * 1000 + b;
        const rec = this.pairAhead.get(key);
        if (!rec) { this.pairAhead.set(key, { ahead: diff >= 0 ? a : b, since: this.t, confirmed: diff >= 0 ? a : b }); continue; }
        // Places changing through a stop aren't passes (phase G): the order is taken as it stands.
        if (A.inPit || B.inPit) { rec.ahead = rec.confirmed = diff >= 0 ? a : b; rec.since = this.t; continue; }
        // Who is ahead only changes once a car is clear by a car length: nose swaps while
        // side by side aren't passes.
        if (Math.abs(diff) < HIT_LEN) continue;
        const ahead = diff >= 0 ? a : b;
        if (rec.ahead !== ahead) { rec.ahead = ahead; rec.since = this.t; }
        // Under the red flag only a pass made before it counts: the restart takes the order at the red.
        if (this.marshals?.red && rec.since >= this.marshals.red.since) continue;
        if (rec.ahead !== rec.confirmed && this.t - rec.since >= 1.5) {
          rec.confirmed = rec.ahead;
          const passer = rec.ahead, passed = passer === a ? b : a;
          const pos = order.indexOf(passer) + 1;
          const pc = this.cars[passer];
          const idx = Math.min(Math.floor(pc.st.s / this.track.ds), this.track.n - 1);
          const c = this.corners[this.nextCorner[idx]];
          const toC = c ? ((c.apex * this.track.ds - pc.st.s) % L + L) % L : Infinity;
          const where = !c ? '' : toC < 150 ? ` into ${c.name}` : toC > L - 150 ? ` at ${c.name}` : ' on the straight';
          const pd = this.cars[passed];
          // Still recovering from an off if it rejoined only just now (the pass is confirmed
          // 1.5 s after the swap, by which time a car crawling out of the gravel may be back on).
          const offRecently = pd.offEvent >= 0 || this.events.some((e) => e.type === 'rejoin' && e.cars[0] === passed && this.t - e.t < 5);
          // Likewise a car pulling away from a standstill after a spin.
          const spunRecently = pd.status !== 'run' || this.events.some((e) => e.type === 'spin' && e.cars[0] === passed && this.t - e.t < 10);
          const why = spunRecently ? ' after a spin' : offRecently ? ' after an off' : pd.craft.mistake ? ' after a mistake' : '';
          const pev = this.emit('pass', [passer, passed], `P${pos} ${this.name(passer)} passes ${this.name(passed)}${where}${why}`);
          this.stewards?.pass(pev, passer, passed, why);
        }
      }
    }
  }

  private sampleTrains(): void {
    this.sampleTraffic();
    if (this.leaderLap < 2 || this.leaderFinished) return;
    const order = this.order();
    for (let p = 1; p < order.length; p++) {
      if (this.cars[order[p]].dnf) break;
      if (this.cars[order[p]].inPit || this.cars[order[p - 1]].inPit) continue;
      const g = this.gapTo(order[p], order[p - 1]);
      if (!Number.isFinite(g)) continue;
      this.trainSamples++;
      if (g < 1.0) this.trainHits++;
      const quicker = this.cars[order[p - 1]].plans.lapTime - this.cars[order[p]].plans.lapTime >= 0.3;
      if (quicker && g < 1.0) this.stuckTime += TRAIN_EVERY * this.dt;
    }
  }

  /** Class traffic: each running car's nearest car ahead on the road, if much slower and within 1 s. */
  private sampleTraffic(): void {
    const envs = new Float64Array(this.cars.length);
    const racing = (c: RaceCar) => !c.dnf && !c.finished && !c.cleared && !c.inPit && c.status === 'run';
    for (const me of this.cars) {
      if (!racing(me) || me.st.v < 10) continue;
      let ahead: Near | null = null;
      for (const o of this.neighbours(me.idx, envs)) if (o.gap > 0 && racing(this.cars[o.j]) && (!ahead || o.gap < ahead.gap)) ahead = o;
      if (!ahead || ahead.gap > me.st.v * 1.0) continue;
      const o = this.cars[ahead.j], slow = o.classLap;
      const sameClass = o.entrant.car.preset !== undefined && o.entrant.car.preset === me.entrant.car.preset;
      if (!sameClass && slow - me.classLap >= CLASS_GAP * slow) this.trafficTime += TRAIN_EVERY * this.dt;
    }
  }

  stats(): RaceStats {
    const count = (t: RaceEventType) => this.events.filter((e) => e.type === t).length;
    return {
      passes: count('pass'), mistakes: count('mistake'), contacts: count('contact'),
      offs: count('off'), spins: count('spin'), dnfs: this.cars.filter((c) => c.dnf).length,
      trainShare: this.trainSamples ? this.trainHits / this.trainSamples : 0,
      stuckTime: this.stuckTime,
      trafficTime: this.trafficTime,
    };
  }

  name(i: number): string {
    return this.cars[i].entrant.driver.name;
  }

  /** Whether a lap or sector from t0 to t1 has a time: no red flag was out during it (tuning pass I-5). */
  timed(t0: number, t1: number): boolean {
    return !this.reds.some((x) => t0 < x.to && t1 > x.from);
  }

  private timing(c: RaceCar, prevDist: number): void {
    if (c.dnf) return;
    const L = this.track.length;
    const dist = c.st.dist;
    const at = (x: number) => this.t - this.dt + (this.dt * (x - prevDist)) / (dist - prevDist || 1);
    // Checkpoints.
    for (let k = c.cp.length; CP_BASE + k * CP <= dist; k++) c.cp.push(at(CP_BASE + k * CP));
    // Line crossings (count each only once, even if a shunt pushes the car back over the line).
    const k = Math.floor(dist / L);
    if (dist >= 0 && k > c.crossings) {
      const tc = at(k * L);
      if (k >= 1 && !c.finished) {
        c.lapTimes.push(this.timed(c.lastCross, tc) ? tc - c.lastCross : Infinity);
        if (k >= this.laps || this.leaderFinished) {
          c.finished = true;
          c.finishTime = tc;
          // Past the flag: no more pushing (phase G; drive() stops at the flag).
          if (c.push !== 0) {
            c.push = 0;
            this.planLog.push({ t: this.t, car: c.idx, tyre: c.planTyre, mass: c.planMass, push: 0 });
            this.replan(c);
          }
          c.finishLaps = k;
          if (this.opts.session === 'qualifying') this.emit('finish', [c.idx], `Chequered flag for ${c.entrant.driver.name}`);
          else if (!this.leaderFinished) this.emit('finish', [c.idx], `${c.entrant.driver.name} wins!`);
          else this.emit('finish', [c.idx], `${c.entrant.driver.name} finishes`);
          this.leaderFinished = true;
        }
      }
      c.crossings = k;
      c.lastCross = tc;
      c.crossTimes.push(tc);
    }
  }

  /** Classification key: finished cars by laps then finish time, running cars by distance. */
  order(): number[] {
    const L = this.track.length;
    const n = this.cars.length;
    const key = new Float64Array(n), ft = new Float64Array(n);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const c = this.cars[i];
      // Retired cars are classified behind every running car, by distance covered.
      key[i] = c.finished ? c.finishLaps * L : c.dnf ? c.st.dist - 1e9 : c.st.dist;
      ft[i] = c.finished ? c.finishTime : Infinity;
      idx.push(i);
    }
    // Finished cars before running cars at the same distance; then by finish time.
    return idx.sort((a, b) => key[b] - key[a] || ft[a] - ft[b] || a - b);
  }

  /** Race distance of checkpoint k (see `RaceCar.cp`). */
  cpDist(k: number): number {
    return CP_BASE + k * CP;
  }

  /** When car i reached race distance x (s), from its checkpoints; NaN if it hasn't yet. */
  timeAt(i: number, x: number): number {
    const cp = this.cars[i].cp;
    const u = (x - CP_BASE) / CP;
    const k = Math.floor(u);
    if (k >= 0 && k === u && k < cp.length) return cp[k];
    if (k < 0 || k + 1 >= cp.length) return NaN;
    return cp[k] + (cp[k + 1] - cp[k]) * (u - k);
  }

  /** Time gap (s) of car i behind car j at car i's current race distance. */
  gapTo(i: number, j: number): number {
    const a = this.cars[i], b = this.cars[j];
    const dist = a.finished ? a.finishLaps * this.track.length : a.st.dist;
    const tNow = a.finished ? a.finishTime : this.t;
    const u = (dist - CP_BASE) / CP;
    const k = Math.floor(u);
    if (k < 0 || k >= b.cp.length) return NaN;
    if (k + 1 >= b.cp.length) {
      // b is less than a checkpoint further on: interpolate from its checkpoint to where it is now.
      const from = CP_BASE + k * CP, run = b.st.dist - from;
      if (b.finished || !(run > 0) || dist < from) return NaN;
      return tNow - (b.cp[k] + ((this.t - b.cp[k]) * (dist - from)) / run);
    }
    const tb = b.cp[k] + (b.cp[k + 1] - b.cp[k]) * (u - k);
    return tNow - tb;
  }

  private log(): number[] {
    const f = new Float32Array(this.cars.length * FRAME_STRIDE);
    this.cars.forEach((c, i) => {
      const k = i * FRAME_STRIDE;
      if (c.pit) {
        // In the pit lane (phase G): s = -1 - lane metres, d = offset toward the box lane.
        const P = c.pit, near = P.phase === 'stop' ? 1 : Math.max(0, 1 - Math.abs(P.p - P.box) / 25);
        f[k] = pitS(P.p);
        f[k + 1] = this.pitGeom!.sideIn * PIT.boxSide * near;
        f[k + 2] = P.v;
        f[k + 3] = 0;
        f[k + 4] = STATUS.run;
        return;
      }
      f[k] = c.st.s;
      f[k + 1] = c.d;
      f[k + 2] = c.st.v;
      f[k + 3] = c.status === 'run' ? c.drift : c.yaw;
      f[k + 4] = c.cleared ? STATUS.cleared : c.status === 'run' ? (c.offEvent >= 0 ? STATUS.off : STATUS.run) : STATUS[c.status];
    });
    this.frames.push(f);
    if (this.tyreOpts && this.tick % TYRE_LOG_EVERY === 0) {
      const g = new Float32Array(this.cars.length * 4);
      this.cars.forEach((c, i) => { const t = c.tyre; if (t) { g[i * 4] = t.temp; g[i * 4 + 1] = t.wear; g[i * 4 + 2] = t.fuel; g[i * 4 + 3] = tyreGrip(t); } });
      this.tyreLog.push(g);
    }
    this.modeLog.push(Uint8Array.from(this.cars, (c) => MODE[c.craft.mode]));
    this.scLog.push(this.sc?.phase === 'out' ? ((this.sc.dist % this.track.length) + this.track.length) % this.track.length : NaN);
    const order = this.order();
    this.orders.push(Uint8Array.from(order));
    return order;
  }

  /** Weather time (s): the race clock plus the red flags' suspensions, which aren't simulated (phase I). */
  get wxT(): number {
    return this.t + this.wxOffset;
  }

  /** The rain now (0–1.5; 0 in a dry race). */
  rainNow(): number {
    return this.rain ? this.rain.now(this.wxT) : 0;
  }

  /** A drive-through can be served: a pit lane, strategy on, not already heading in. */
  canDriveThrough(c: RaceCar): boolean {
    return !!this.pitGeom && !!c.strat && !c.strat.boxing && !c.inPit && !c.dnf && !c.finished;
  }

  /** Call car c in for its drive-through. */
  serveDriveThrough(c: RaceCar): void {
    if (this.canDriveThrough(c)) this.callStop(c, 'drive-through', null);
  }

  /**
   * The red flag's suspension (phase I, the user's rulings): marshals clear the track, the weather
   * runs on (the stopped time isn't simulated), and the field restarts standing from grid slots in
   * the order at the red, each car keeping the laps it is down; behind the safety car when the line
   * is wet. If the leader would finish on the restart lap, or the rain never eases, the race ends
   * at the red in that order.
   */
  private redRestart(): void {
    const M = this.marshals!, L = this.track.length;
    this.restarts++;
    for (const c of this.cars) if (c.pit) this.exitPit(c);
    // The order when the red came out, whatever happened in the crawl after it.
    const ord = M.red!.order.filter((i) => !this.cars[i].dnf && !this.cars[i].finished);
    for (const c of this.cars) {
      if (c.status === 'out' && !c.cleared) {
        c.cleared = true;
        this.emit('cleared', [c.idx], `Marshals clear ${this.name(c.idx)}'s car at ${this.cornerName(c.st.s)}`);
      }
    }
    let suspended = 0;
    if (this.water && this.rain) {
      const w = this.water, rain = this.rain;
      while (suspended < RED.maxSuspend && (rain.now(this.wxT + suspended) > RED.rainCap || w.mean() > RED.restartWater)) {
        w.step(rain.now(this.wxT + suspended), WATER.step);
        suspended += WATER.step;
      }
      this.wxOffset += suspended;
    }
    const lead = ord[0];
    if (lead === undefined) { M.restarted(); return; }
    const leaderDist = Math.max(...ord.map((i) => this.cars[i].st.dist));
    const lap = Math.floor(leaderDist / L) + 1;
    const deficit = (c: RaceCar) => Math.max(0, Math.floor((leaderDist - c.st.dist) / L + 1e-9));
    if (lap >= this.laps || suspended >= RED.maxSuspend) {
      ord.forEach((i, k) => {
        const c = this.cars[i];
        c.finished = true;
        c.finishLaps = Math.max(0, lap - 1 - deficit(c));
        c.finishTime = this.t + 0.001 * k;
      });
      this.leaderFinished = true;
      this.emit('finish', [lead], `The race ends under the red flag: ${this.name(lead)} wins`);
      M.restarted();
      return;
    }
    const base = lap * L;
    const wet = !!this.wx && this.wx.level > 0;
    if (!wet) this.lightsOut = this.t + LIGHTS.count * LIGHTS.every + LIGHTS.holdMin + (LIGHTS.holdMax - LIGHTS.holdMin) * this.rng.next();
    ord.forEach((i, k) => {
      const c = this.cars[i];
      const dist = base - deficit(c) * L - 5 - this.slot * k;
      const s = ((dist % L) + L) % L;
      const gs = k % 2 === 0 ? 1 : -1;
      const side = gs * Math.min(3.2, this.lanes.limAt(s, gs) - 1);
      Object.assign(c.st, newCarState(s, side - c.lanes.lineD(s), 0, dist));
      c.d = c.lanes.dOf(s, c.st.delta);
      c.status = 'run';
      c.offEvent = -1;
      c.yaw = c.yawRate = c.drift = 0;
      c.stillSince = NaN;
      c.edgeT = NaN;
      c.following = -1;
      c.cause = -1;
      c.exitHold = -Infinity;
      c.craft.mistake = null;
      Object.assign(c.craft, newCraft(), { holdTo: dist + 1000 });
      // Timing: the stretch skipped is reached now (gaps start again from the grid).
      for (let q = c.cp.length; CP_BASE + q * CP <= dist; q++) c.cp.push(this.t);
      const kk = Math.floor(dist / L);
      if (dist >= 0 && kk > c.crossings) {
        c.lapTimes.push(Infinity);
        c.crossings = kk;
        c.lastCross = this.t;
        c.crossTimes.push(this.t);
      }
      if (c.strat) c.strat.nextDecision = this.nextDistAt(dist, this.decisionS);
      if (wet) { c.startDelay = this.t + 1; c.launch = 1; }
      else Object.assign(c, this.standingStart(c.entrant, c.rng));
    });
    this.pairAhead.clear();
    this.offInfo.clear();
    M.restarted();
    if (this.wx) this.refreshWet();
    if (wet) {
      this.emit('flag', [], `Restart behind the safety car, in the order at the red flag${suspended > 0 ? ` (suspended ${Math.round(suspended / 60)} min)` : ''}`);
      this.deploySafetyCar(2, 'the restart', undefined, true);
    } else this.emit('flag', [], `Restart: a standing start from the grid, in the order at the red flag${suspended > 0 ? ` (suspended ${Math.round(suspended / 60)} min)` : ''}`);
  }

  /**
   * The result with the stewards' time penalties (phase I): finished cars by laps, then finish time
   * plus penalty; then the rest as `order()` has them. A black-flagged car is last, disqualified.
   */
  classification(): { car: number; laps: number; time: number; penalty: number; status: 'finished' | 'running' | 'dnf' | 'dsq' }[] {
    const st = this.stewards;
    const rows = this.order().map((i) => {
      const c = this.cars[i];
      const penalty = st ? st.time[i] : 0;
      const status = st?.black[i] ? 'dsq' as const : c.finished ? 'finished' as const : c.dnf ? 'dnf' as const : 'running' as const;
      return { car: i, laps: c.finished ? c.finishLaps : Math.max(0, c.crossings), time: c.finished ? c.finishTime + penalty : NaN, penalty, status };
    });
    const rank = (r: (typeof rows)[number]) => (r.status === 'finished' ? 0 : r.status === 'running' ? 1 : r.status === 'dnf' ? 2 : 3);
    const pos = new Map(rows.map((r, k) => [r.car, k]));
    return rows.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.laps - a.laps || a.time - b.time : pos.get(a.car)! - pos.get(b.car)!));
  }

  /** Run until everyone finishes (or the time limit). */
  run(maxTime = 3600): this {
    while (!this.finished && this.t < maxTime) this.step();
    return this;
  }
}

/**
 * The safety car. It enters `enterAhead` m in front of the leader and laps at `pace` × a standard
 * car's planned speed. Nobody attacks or defends; every car closes up to `gap` m behind the car
 * (or safety car) in front on the road, braking at no more than `brake` m/s² to get there, and
 * a car further back catches up at up to `catchUp` × its own braking envelope. On its last lap
 * the safety car pulls in `pitIn` m before the line ("in this lap"); passing stays off until the
 * leader crosses the line (green flag).
 */
/** How far beyond the road edge (m) a retiring car parks in the run-off (phase E2; the run-off is RUNOFF wide). */
export const RETIRE_PARK = Math.min(4, RUNOFF - CAR_WIDTH);
/** Speed (m/s) a retiring car keeps rolling at until it has parked. */
export const RETIRE_CRAWL = 6;

export const SAFETY_CAR = {
  pace: 0.6,
  enterAhead: 150,
  gap: 14,
  scGap: 40,
  brake: 3,
  /** Below the queue gap, speed drops by this per metre short (1/s). */
  close: 0.4,
  catchUp: 0.85,
  pitIn: 400,
  autoLaps: 2,
};

export interface SafetyCarState {
  /** 'out': on track; 'in': pulled in, no passing until the leader starts lap `endLap`. */
  phase: 'out' | 'in';
  /** Race distance and speed of the safety car (while out). */
  dist: number;
  v: number;
  /** Leader's lap on which racing resumes (at the line). */
  endLap: number;
  /** The 'safety-car' event that deployed it. */
  event: number;
}

/** Sector ends for a lap of length L: the given cut points, or thirds. */
export function sectorEnds(L: number, sectors?: [number, number]): number[] {
  return sectors ? [sectors[0], sectors[1], L] : [L / 3, (2 * L) / 3, L];
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const wrapAngle = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
