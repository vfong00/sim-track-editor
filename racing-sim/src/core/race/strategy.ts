import { type CarModel } from '../physics/model';
import type { LanePlans } from './lanes';
import { capAt, type PitGeometry } from './pit';
import { ALL_COMPOUNDS, COMPOUND_NAMES, COMPOUNDS, type Compound, TYRE, type TyreCalibration, tempGrip, wearGrip } from './tyres';

/**
 * Strategy and tyre management (phase G), split the user's way (2026-11-29): about 60% the driver,
 * 20% the team, 20% either.
 *
 * The team plans the race before the start: how many stops, on which compounds, how long each stint
 * and how hard to drive it (a push level per stint), to the least predicted race time. It re-plans
 * the stint lengths every lap from the wear it sees, and calls the stops: the planned one, an
 * undercut on the car ahead, covering the car behind (or staying out for the overcut), a cheap stop
 * under the safety car, a puncture.
 *
 * The driver drives to the plan's push level and adjusts it by feel: eases off a tyre running hot,
 * nurses a set that won't make the flag, pushes one with grip to spare; misjudges more the less
 * consistent they are. In a fight, a draw between fighting and saving: more likely to fight later,
 * for a higher place and with tyre to spend (the user's rulings, 2026-12-06).
 */
export const STRAT = {
  /** Most stops a team plans (races are at most an hour). */
  maxStops: 2,
  /** Wear a team plans a set to at most: above it the puncture risk starts (PUNCTURE.from). */
  stintCap: 0.9,
  /**
   * The last set may run this many laps past the cap: near the flag the risk is worth it (the user,
   * 2026-12-06). Without it a team stopped with a lap to go rather than run a set to 92%.
   */
  flagLaps: 2,
  /** Plans within this many seconds of the best are all candidates at the start (a seeded pick: teams differ). */
  spread: 2.5,
  /** Undercut: the car ahead within this gap (s), our planned stop within this many laps. */
  undercutGap: 3.5,
  undercutWindow: 4,
  /** Cover: the car behind pitted within this gap (s), our planned stop within this many laps. */
  coverGap: 4.5,
  coverWindow: 6,
  /** Undercut: not if the car would rejoin within this many seconds behind another car (tuning pass G-1). */
  rejoinGap: 1.5,
  /** A stop under a safety car only for at least this much gain (s) over staying out (tuning pass G-3). */
  scGain: 3,
};

/**
 * Driver push levels, -2 (nursing hard) to +2 (pushing hard). Saving drives under race pace and
 * brakes earlier and gentler (lift and coast: the braking zones are where the cube of the grip in
 * use costs most); pushing closes part of the race margin toward the qualifying limit, sliding more.
 * `wear` and `lap` are what each level does to the tyre use and lap time against level 0, measured
 * (`scripts/push-levels.ts`, F1 at Monza and GT3 at Laguna, a car alone): the team plans with them.
 */
export const PUSH = {
  levels: [-2, -1, 0, 1, 2] as const,
  /** Saving: share off the race pace; pushing: share of the race margin closed. Index level + 2. */
  save: [0.02, 0.01, 0, 0, 0],
  close: [0, 0, 0, 0.35, 0.7],
  /** Braking share planned with (times the style's). */
  brake: [0.9, 0.95, 1, 1, 1],
  /**
   * Tyre work from the driver's inputs (as E's style work: a point-mass car has no slip, so this
   * stands in for it): gentle on the brakes and the throttle saving, sliding the car pushing. Without
   * it saving cost lap time for little tyre (the work is in braking and traction, at full grip either way).
   */
  work: [0.8, 0.9, 1, 1.1, 1.2],
  wear: [0.75, 0.87, 1, 1.11, 1.25],
  lap: [1.012, 1.005, 1, 0.998, 0.997],
};
export type Push = -2 | -1 | 0 | 1 | 2;
export const pushIndex = (p: number) => Math.max(0, Math.min(4, Math.round(p) + 2));

/** Share of the car's grip a driver uses at push level p, from their race pace and qualifying pace. */
export function pushPace(racePace: number, limit: number, p: number): number {
  const i = pushIndex(p);
  return p >= 0 ? racePace + (limit - racePace) * PUSH.close[i] : racePace * (1 - PUSH.save[i]);
}

/**
 * The most push (of -1, 0, 1) each slick holds at track temperature `trackTemp` without running over
 * its window: a tyre's steady temperature is the track's plus (TYRE.mid − TYRE.refTrack) times the
 * work, which rises with push (tuning pass G-2: planned at +1, softs and mediums overheated and the
 * drivers eased to −1 for ~30% of the race at Yas and ~37% in the MX-5; the hard holds +1). Rain
 * tyres aren't capped (the water cools them).
 */
export function pushMax(trackTemp: number): Partial<Record<Compound, Push>> {
  const out: Partial<Record<Compound, Push>> = {};
  for (const c of COMPOUND_NAMES) {
    let best: Push = -1;
    for (const p of [0, 1] as Push[]) if (trackTemp + (TYRE.mid - TYRE.refTrack) * PUSH.work[pushIndex(p)] <= COMPOUNDS[c].hi) best = p;
    out[c] = best;
  }
  return out;
}

/** What the team knows about a car for planning. */
export interface StrategyModel {
  /** Fresh hard-tyre lap at push 0, clean air (s). */
  lap: number;
  /** Lap time per share of grip lost (relative): lap(g) = lap · (1 + sens · (1 − g)). */
  sens: number;
  /** Wear per lap of a fresh set of each compound at push 0 (share of the tread). */
  wear: Record<Compound, number>;
  /** Time a stop costs against staying out (s): the lane against the track it bypasses, plus the stationary time. */
  pitLoss: number;
  /** Time lost warming a new set on the out-lap (s), by compound. */
  outLap: Record<Compound, number>;
  /** The most push a compound holds without running over its window (`pushMax`); none: any. */
  pushMax?: Partial<Record<Compound, Push>>;
}

export interface Stint { compound: Compound; laps: number; push: Push }
export interface Plan { stints: Stint[]; time: number }

/** Predicted lap on compound c at wear w and push p (s). */
export function lapAt(m: StrategyModel, c: Compound, w: number, p: Push = 0): number {
  return m.lap * PUSH.lap[pushIndex(p)] * (1 + m.sens * (1 - COMPOUNDS[c].grip * wearGrip(w)));
}

/** Cumulative stint times: out[n] = the first n laps on c from wear w0 at push p. */
function stintTimes(m: StrategyModel, c: Compound, w0: number, p: Push, laps: number): Float64Array {
  const out = new Float64Array(laps + 1);
  const rate = m.wear[c] * PUSH.wear[pushIndex(p)];
  for (let k = 0; k < laps; k++) out[k + 1] = out[k] + lapAt(m, c, w0 + (k + 0.5) * rate, p);
  return out;
}

/** Most laps a set can do from wear w0 at push p without passing the stint cap. */
const maxLaps = (m: StrategyModel, c: Compound, w0: number, p: Push) => Math.floor((STRAT.stintCap - w0) / (m.wear[c] * PUSH.wear[pushIndex(p)]) + 1e-9);

export interface PlanOptions {
  /** At least two compounds over the race (F1's rule); `used` are the ones already run. */
  twoCompounds?: boolean;
  used?: Compound[];
  /** The set on the car now (a live re-plan): its compound and wear; the first stint is on it (at least the lap under way). */
  current?: { compound: Compound; wear: number };
  maxStops?: number;
  /** Push levels a team plans with (default -1, 0, 1). */
  pushes?: Push[];
  /** A stop at the end of this lap costs this instead of pitLoss (the safety car's cheap stop). */
  pitLossNow?: number;
  /** Only plans whose compounds after the current set are this sequence (keeping the chosen strategy). */
  sequence?: Compound[];
  /** No stops (no pit lane). */
  noStops?: boolean;
  /** Compounds to plan with (default the slicks; a race with weather plans with all five). */
  compounds?: Compound[];
  /**
   * The weather's cost (phase H): per compound, the cumulative seconds the forecast adds over the
   * first k laps from now (index k, length laps + 1), on top of the dry lap model.
   */
  weather?: Partial<Record<Compound, Float64Array>>;
}

/**
 * Every feasible plan for the `laps` still to run, best first (each compound sequence and push
 * pattern with its best stint lengths). With `current`, the first stint is on the set fitted now.
 */
export function plans(m: StrategyModel, laps: number, o: PlanOptions = {}): Plan[] {
  const pushes = o.pushes ?? [-1, 0, 1];
  const maxStops = o.noStops ? 0 : Math.min(o.maxStops ?? STRAT.maxStops, Math.max(0, laps - 1));
  const used = new Set(o.used ?? []);
  const cur = o.current;
  const names = o.compounds ?? COMPOUND_NAMES;
  const wx = o.weather;
  // Seconds the weather adds to laps a..b on compound c (none without a forecast).
  const wxCost = (c: Compound, a: number, b: number) => { const w = wx?.[c]; return w ? w[b] - w[a] : 0; };
  // Cumulative times per (compound, push), fresh, and for the current set.
  const fresh = new Map<string, Float64Array>();
  const freshMax = new Map<string, number>();
  for (const c of names) for (const p of pushes) {
    fresh.set(c + p, stintTimes(m, c, 0, p, laps));
    freshMax.set(c + p, maxLaps(m, c, 0, p));
  }
  const out: Plan[] = [];
  for (let stops = 0; stops <= maxStops; stops++) {
    const n = stops + 1;
    // Compound sequences.
    const seqs: Compound[][] = [[]];
    for (let k = 0; k < n; k++) {
      const next: Compound[][] = [];
      for (const s of seqs) for (const c of (k === 0 && cur ? [cur.compound] : names)) next.push([...s, c]);
      seqs.splice(0, seqs.length, ...next);
    }
    for (const seq of seqs) {
      if (o.sequence && seq.slice(1).join() !== o.sequence.join()) continue;
      // Two compounds (F1's rule), waived once a rain tyre is run (as in F1).
      if (o.twoCompounds && new Set([...used, ...seq]).size < 2 && ![...used, ...seq].some((c) => c === 'inter' || c === 'wet')) continue;
      // Push patterns.
      let pats: Push[][] = [[]];
      for (let k = 0; k < n; k++) pats = pats.flatMap((pt) => pushes.map((p) => [...pt, p]));
      for (const pat of pats) {
        if (m.pushMax && seq.some((c, k) => pat[k] > (m.pushMax![c] ?? 2))) continue;
        const tabs = seq.map((c, k) => (k === 0 && cur ? stintTimes(m, c, cur.wear, pat[k], laps) : fresh.get(c + pat[k])!));
        const caps = seq.map((c, k) => (k === 0 && cur ? Math.max(1, maxLaps(m, c, cur.wear, pat[k])) : freshMax.get(c + pat[k])!) + (k === n - 1 ? STRAT.flagLaps : 0));
        let extra = 0;
        for (let k = 1; k < n; k++) extra += m.outLap[seq[k]];
        let best = Infinity, split: number[] = [];
        // Brute force over the stint lengths (n ≤ 3, laps ≤ ~60).
        const rec = (k: number, left: number, acc: number, ls: number[]) => {
          const at = laps - left;
          if (k === n - 1) {
            if (left < 1 || left > caps[k]) return;
            const t = acc + tabs[k][left] + wxCost(seq[k], at, laps);
            if (t < best) { best = t; split = [...ls, left]; }
            return;
          }
          for (let l = 1; l <= Math.min(caps[k], left - (n - 1 - k)); l++) {
            const loss = k === 0 && l === 1 && o.pitLossNow !== undefined ? o.pitLossNow : m.pitLoss;
            rec(k + 1, left - l, acc + tabs[k][l] + wxCost(seq[k], at, at + l) + loss, [...ls, l]);
          }
        };
        rec(0, laps, extra, []);
        if (best < Infinity) out.push({ time: best, stints: seq.map((c, k) => ({ compound: c, laps: split[k], push: pat[k] })) });
      }
    }
  }
  // A worn set with no plan inside the cap: stop at the end of this lap anyway.
  out.sort((a, b) => a.time - b.time);
  return out;
}

/**
 * Pick the start plan: one of those within STRAT.spread of the best (u in [0, 1) picks which), so
 * teams don't all run the same race. Plans differing only in push pattern count once (the best).
 */
export function pickPlan(all: Plan[], u: number): Plan | null {
  if (!all.length) return null;
  const seen = new Set<string>(), cands: Plan[] = [];
  for (const p of all) {
    if (p.time > all[0].time + STRAT.spread) break;
    const key = p.stints.map((s) => s.compound).join();
    if (seen.has(key)) continue;
    seen.add(key);
    cands.push(p);
  }
  return cands[Math.min(cands.length - 1, Math.floor(u * cands.length))];
}

/** Lap-time sensitivity to tyre grip, from the plans on full grip and on `g` of it. */
export const gripSensitivity = (full: LanePlans, worn: LanePlans, g: number) => (worn.lapTime / full.lapTime - 1) / (1 - g);

/**
 * Time lost on the out-lap warming a new set of each compound from `start` °C (s): the tyre body
 * heating at the reference lap's work (as `stepTyres` does) and the grip it gives meanwhile.
 */
export function outLapLoss(cal: TyreCalibration, sens: number, start: number, trackTemp: number): Record<Compound, number> {
  const out = {} as Record<Compound, number>;
  const heat = cal.cool * (TYRE.mid - TYRE.refTrack);
  for (const c of ALL_COMPOUNDS) {
    let temp = start, load = 0, lost = 0;
    const work = 1; // the work low-pass in units of the reference work
    for (let t = 0; t < cal.lap; t += 0.5) {
      load += ((work - load) * 0.5) / TYRE.workTau;
      temp += (heat * load - cal.cool * (temp - trackTemp)) * 0.5;
      lost += 0.5 * sens * (1 - tempGrip(temp, c));
    }
    out[c] = lost;
  }
  return out;
}

/** Stationary time (s) by class, its spread, and the odds and size of a slow stop. */
export const STOP = {
  f1: { mean: 2.4, sd: 0.25 },
  other: { mean: 12, sd: 1 },
  slow: 0.03,
  /** Odds the crew releases a car whatever is coming down the lane (an unsafe release if something is). */
  unsafe: 0.05,
  slowF1: [3, 8] as [number, number],
  slowOther: [5, 10] as [number, number],
};
export const stopFor = (preset?: string) => (preset === 'f1' ? STOP.f1 : STOP.other);

/**
 * Time through the lane from pIn to pOut with a stop at the box (s, without the stationary time),
 * for a car arriving at `vIn`: the caps, braking at PIT.brake into the box, accelerating at the
 * car's drive.
 */
export function laneTime(g: PitGeometry, model: CarModel, cap: Float64Array, box: number, vIn: number): number {
  let p = g.pIn, v = Math.min(vIn, capAt(cap, g.pIn)), t = 0, stopped = false;
  const dt = 0.05;
  for (let it = 0; it < 40000 && p < g.pOut; it++) {
    let target = capAt(cap, p);
    if (!stopped) target = Math.min(target, Math.sqrt(Math.max(0, 2 * 8 * (box - p))));
    const a = target > v ? Math.min(model.maxDrive(v, 0) * 0.9, (target - v) / dt) : (target - v) / dt;
    v = Math.max(0, v + a * dt);
    p += v * dt;
    t += dt;
    if (!stopped && (box - p < 0.3 || (v < 0.3 && box - p < 2))) { stopped = true; v = 0; }
  }
  return t;
}

/** Track time (s) from sIn to sOut along the class's plan (what a stop replaces). */
export function trackTime(g: PitGeometry, plans: LanePlans, L: number, speed: (s: number) => number = (s) => plans.speed(s, 0)): number {
  let t = 0;
  for (let x = 0; x < g.between; x += 1) t += 1 / Math.max(3, speed((((g.sIn + x) % L) + L) % L));
  return t;
}

