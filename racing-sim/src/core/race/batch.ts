import { log } from '../fmath';
import { HIT_LEN } from './lanes';
import { FRAME_STRIDE, Race, type RaceOptions, type RaceStats, STATUS } from './race';

/** Mean and standard error of the mean (0 with fewer than two samples). */
export interface Spread {
  mean: number;
  se: number;
}

export const spread = (xs: number[]): Spread => {
  const n = xs.length;
  if (!n) return { mean: 0, se: 0 };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { mean, se: 0 };
  const v = xs.reduce((a, x) => a + (x - mean) * (x - mean), 0) / (n - 1);
  return { mean, se: Math.sqrt(v / n) };
};

/**
 * One driver over a batch (matched by name: a random grid puts them in a different slot each race).
 * A generated field draws its drivers per seed, so every figure covers only the races the driver
 * was in (`races`); wins, podiums and DNFs are counts out of those.
 */
export interface DriverSummary {
  name: string;
  /** Races of the batch the driver was in. */
  races: number;
  /** Grid slot (1-based). */
  grid: Spread;
  wins: number;
  podiums: number;
  dnfs: number;
  /** Finishing position (1-based, DNFs classified behind the finishers as the race orders them). */
  position: Spread;
  /** How many times the driver finished in each position (index 0 = P1; as long as the largest field). */
  finishes: number[];
  /** Best lap over the batch (Infinity if no lap was completed). */
  bestLap: number;
  /** Racecraft decisions over the batch, by `role:kind` (e.g. `attack:dummy`, `defend:mirror-late`). */
  choices: Record<string, number>;
  /**
   * How varied the driver's choices are: the normalised entropy (0 = always the same, 1 = evenly
   * spread) of its attack plans and of its covers, averaged over the roles it played. NaN = none.
   */
  variety: number;
}

/** Attack plans and defensive covers that count toward variety (`hold` and `stay` are outcomes, not plans; late is timing). */
export const ATTACK_PLANS = ['inside', 'outside', 'dummy'];
export const COVERS = ['inside', 'mirror', 'line'];

/** Normalised entropy of counts (0 = one kind only, 1 = all equally often); NaN for no samples. */
export function evenness(counts: number[]): number {
  const n = counts.reduce((a, b) => a + b, 0);
  if (!n || counts.length < 2) return NaN;
  let h = 0;
  for (const c of counts) if (c > 0) h -= (c / n) * log(c / n);
  return h / log(counts.length);
}

/** Variety of a driver's choices (see `DriverSummary.variety`). */
export function varietyOf(choices: Record<string, number>): number {
  const count = (role: string, kinds: string[]) => kinds.map((k) => Object.entries(choices).filter(([key]) => key === `${role}:${k}` || key === `${role}:${k}-late`).reduce((a, [, v]) => a + v, 0));
  const parts = [evenness(count('attack', ATTACK_PLANS)), evenness(count('defend', COVERS))].filter((x) => !Number.isNaN(x));
  return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : NaN;
}

/** Per-race numbers of a single run, the input a batch summary is built from. */
export interface RunResult {
  seed: number;
  /** Driver names in entrant order, which is the grid order. */
  names: string[];
  /** Entrant indices in finishing order. */
  order: number[];
  dnf: boolean[];
  bestLaps: number[];
  stats: RaceStats;
  /** Incidents (offs, spins and crashes) in the race. */
  incidents: number;
  /** Contacts while the leader was on lap 1 (the start and the first corners). */
  lap1Contacts: number;
  /** Passes that weren't on a car that had just spun or gone off (phase D: the passing that is racing). */
  racingPasses?: number;
  /** Lap-1 pinches (amended rule 3: a braking car moving across toward a car alongside), see `lap1Pinches`. */
  lap1Pinches?: number;
  /** Swap-backs (phase E, tow ping-pong): a pass undone by the car passed within SWAP_BACK s. */
  swapBacks?: number;
  /** Punctures (phase E2), and those from worn tyres. */
  punctures?: number;
  wornPunctures?: number;
  /** Lead changes. */
  leadChanges?: number;
  /** Pit stops (phase G): per car, and mean time in the pit lane (s; 0 with none: NaN would break the baselines' JSON). See `pitStats`. */
  stops?: number;
  pitLane?: number;
  /** Undercut tries (stops called on a car within reach ahead) and the share that got ahead (0 with none). */
  undercuts?: number;
  undercutWins?: number;
  /** Spread (sd) of the finishers' tyre wear at the flag; punctures in the last two laps. */
  flagWearSd?: number;
  latePunctures?: number;
  /**
   * Lap-time trend (phase E, tyres and fuel): each finisher's two quickest of its last three laps
   * less its two quickest of laps 2–4 (s, so one lap behind the safety car or off doesn't count),
   * averaged over the finishers with six laps or more. Positive: slower at the end.
   */
  lapTrend?: number;
  /**
   * Marshalling (phase I): yellow zones and double yellows called, VSCs, safety cars (race
   * control's and scripted), red flags; penalties given (time, drive-through), track-limit
   * warnings, black flags; hits on a car stopped or spinning; debris punctures.
   */
  yellows?: number;
  doubles?: number;
  vscs?: number;
  safetyCars?: number;
  reds?: number;
  penalties?: number;
  limitWarnings?: number;
  blackFlags?: number;
  stoppedHits?: number;
  debrisPunctures?: number;
  /** Position-change score of this race (see `BatchSummary.chaos`). */
  chaos: number;
  /** Simulated race time (s). */
  time: number;
  /** Racecraft decisions (car = entrant index). */
  decisions?: { car: number; role: string; kind: string }[];
}

export interface BatchSummary {
  runs: number;
  seeds: number[];
  drivers: DriverSummary[];
  /** Per race. */
  passes: Spread;
  contacts: Spread;
  lap1Contacts: Spread;
  incidents: Spread;
  spins: Spread;
  dnfs: Spread;
  stuckTime: Spread;
  /** Car-seconds within 1 s behind a much slower car on the road (RaceStats.trafficTime). */
  trafficTime: Spread;
  trainShare: Spread;
  /**
   * Processional vs chaotic: the mean |finish − grid| position change of the field, as a share of
   * what a random finishing order would give. 0 = everyone finishes where they started, 1 = the
   * grid tells you nothing about the result (above 1 = the order tends to invert).
   */
  chaos: Spread;
  /** Wall-clock milliseconds the batch took. */
  ms: number;
}

/** Expected |finish − grid| for a uniformly random finishing order of n cars: (n² − 1) / 3n. */
export const randomShuffle = (n: number) => (n > 1 ? (n * n - 1) / (3 * n) : 1);

/** Run one race to the end and reduce it to a `RunResult`. */
export function runOne(options: RaceOptions): RunResult {
  const race = new Race(options).run();
  const order = race.order();
  const n = race.cars.length;
  let moved = 0;
  order.forEach((i, p) => (moved += Math.abs(p - i)));
  const stats = race.stats();
  return {
    seed: options.seed,
    names: race.cars.map((c) => c.entrant.driver.name),
    order,
    dnf: race.cars.map((c) => c.dnf),
    bestLaps: race.cars.map((c) => (c.lapTimes.length ? Math.min(...c.lapTimes) : Infinity)),
    stats,
    incidents: stats.offs + stats.spins + race.events.filter((e) => e.type === 'crash').length,
    lap1Contacts: race.events.filter((e) => e.type === 'contact' && e.lap <= 1).length,
    racingPasses: race.events.filter((e) => e.type === 'pass' && !/ after /.test(e.text)).length,
    lap1Pinches: lap1Pinches(race),
    swapBacks: swapBacks(race),
    punctures: race.events.filter((e) => e.type === 'puncture').length,
    wornPunctures: race.events.filter((e) => e.type === 'puncture' && / on worn tyres /.test(e.text)).length,
    leadChanges: race.events.filter((e) => e.type === 'pass' && /^P1 /.test(e.text)).length,
    ...pitStats(race),
    lapTrend: lapTrend(race),
    ...flagStats(race),
    chaos: moved / n / randomShuffle(n),
    time: race.t,
    decisions: race.decisions.map((d) => ({ car: d.car, role: d.role, kind: d.kind })),
  };
}

/**
 * Summarise a set of runs. Drivers are listed in the first run's grid order, then anyone who first
 * appears in a later run (a generated field draws its drivers per seed).
 */
export function summarize(runs: RunResult[], ms = 0): BatchSummary {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const r of runs) for (const name of r.names) if (!seen.has(name)) (seen.add(name), names.push(name));
  const n = Math.max(0, ...runs.map((r) => r.names.length));
  const drivers: DriverSummary[] = names.map((name) => {
    const ins = runs.flatMap((r) => {
      const slot = r.names.indexOf(name);
      return slot < 0 ? [] : [{ r, slot }];
    });
    const pos = ins.map(({ r, slot }) => r.order.indexOf(slot) + 1);
    const finishes = new Array(n).fill(0);
    pos.forEach((p) => finishes[p - 1]++);
    const choices: Record<string, number> = {};
    for (const { r, slot } of ins) for (const d of r.decisions ?? []) if (d.car === slot) choices[`${d.role}:${d.kind}`] = (choices[`${d.role}:${d.kind}`] ?? 0) + 1;
    return {
      name,
      races: ins.length,
      grid: spread(ins.map(({ slot }) => slot + 1)),
      wins: pos.filter((p) => p === 1).length,
      podiums: pos.filter((p) => p <= 3).length,
      dnfs: ins.filter(({ r, slot }) => r.dnf[slot]).length,
      position: spread(pos),
      finishes,
      bestLap: Math.min(...ins.map(({ r, slot }) => r.bestLaps[slot])),
      choices,
      variety: varietyOf(choices),
    };
  });
  const of = (f: (r: RunResult) => number) => spread(runs.map(f));
  return {
    runs: runs.length,
    seeds: runs.map((r) => r.seed),
    drivers,
    passes: of((r) => r.stats.passes),
    contacts: of((r) => r.stats.contacts),
    lap1Contacts: of((r) => r.lap1Contacts),
    incidents: of((r) => r.incidents),
    spins: of((r) => r.stats.spins),
    dnfs: of((r) => r.stats.dnfs),
    stuckTime: of((r) => r.stats.stuckTime),
    trafficTime: of((r) => r.stats.trafficTime),
    trainShare: of((r) => r.stats.trainShare),
    chaos: of((r) => r.chaos),
    ms,
  };
}

/**
 * Pit stop numbers of a race (phase G), from the log. An undercut try is a stop called "undercut on
 * <target>"; it wins if the car is ahead of its target at the first checkpoint both pass after the target's
 * own next stop (or at the flag if the target doesn't stop again). Late punctures: in the leader's
 * last two laps.
 */
export function pitStats(r: Race): Pick<RunResult, 'stops' | 'pitLane' | 'undercuts' | 'undercutWins' | 'flagWearSd' | 'latePunctures'> {
  const n = r.cars.length, ps = r.pitStops;
  const lane = ps.filter((p) => p.tOut > 0).map((p) => p.tOut - p.tIn);
  let tries = 0, wins = 0;
  for (const p of ps) {
    const m = /^undercut on (.+)$/.exec(p.reason);
    const target = m ? r.cars.findIndex((c) => r.name(c.idx) === m[1]) : -1;
    if (target < 0) continue;
    const a = r.cars[p.car], b = r.cars[target];
    if (a.dnf || b.dnf) continue;
    tries++;
    const next = ps.find((q) => q.car === target && q.tIn > p.tIn);
    if (!next) { if (r.order().indexOf(p.car) < r.order().indexOf(target)) wins++; continue; }
    const after = Math.max(next.tOut, p.tOut);
    const k = b.cp.findIndex((t) => t > after);
    if (k >= 0 && k < a.cp.length && a.cp[k] < b.cp[k]) wins++;
  }
  const last = r.tyreLog[r.tyreLog.length - 1];
  const wear = last ? r.cars.filter((c) => !c.dnf).map((c) => last[c.idx * 4 + 1]) : [];
  const m = wear.reduce((x, y) => x + y, 0) / Math.max(1, wear.length);
  const sd = wear.length > 1 ? Math.sqrt(wear.reduce((x, w) => x + (w - m) * (w - m), 0) / (wear.length - 1)) : 0;
  return {
    stops: ps.length / n,
    pitLane: lane.length ? lane.reduce((x, y) => x + y, 0) / lane.length : 0,
    undercuts: tries,
    undercutWins: tries ? wins / tries : 0,
    flagWearSd: sd,
    latePunctures: r.events.filter((e) => e.type === 'puncture' && e.lap >= r.laps - 1).length,
  };
}

/** A pass undone within this long (s) counts as a swap-back. */
export const SWAP_BACK = 30;
/** Passes undone by the car passed within SWAP_BACK s (B passes A, then A passes B). */
export function swapBacks(r: Race): number {
  const p = r.events.filter((e) => e.type === 'pass');
  let n = 0;
  p.forEach((a, k) => {
    for (let m = k + 1; m < p.length && p[m].t - a.t < SWAP_BACK; m++) if (p[m].cars[0] === a.cars[1] && p[m].cars[1] === a.cars[0]) { n++; break; }
  });
  return n;
}
/** See `RunResult.lapTrend`. */
export function lapTrend(r: Race): number {
  const d: number[] = [];
  for (const c of r.cars) {
    const l = c.lapTimes;
    if (c.dnf || l.length < 6) continue;
    // The two quickest of each three, so a lap behind the safety car or an off doesn't count.
    const two = (xs: number[]) => { const q = [...xs].sort((a, b) => a - b); return (q[0] + q[1]) / 2; };
    const trend = two(l.slice(-3)) - two(l.slice(1, 4));
    if (Number.isFinite(trend)) d.push(trend); // not when a red flag cut two of the three
  }
  // 0 with no car six laps in (NaN would break the baselines' JSON and paired comparisons).
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0;
}

/**
 * Lap-1 pinches, from the log (phase C's amended rule 3, moved here from tests/lap1-rules.test.ts
 * in phase D because the count is noisy: a tuning number, kept in the baselines). Until the
 * leader starts lap 2: a car braking (losing more than 8 m/s² over 0.1 s) moves more than 0.3 m
 * across toward a car alongside it (overlapping within 2 m, 1.2–4.5 m to the side), ending
 * closer than 3 m, and the other car didn't move toward it as much. One per pair per second.
 */
export function lap1Pinches(r: Race): number {
  const L = r.track.length, W = Math.round(0.1 / r.dt), n = r.cars.length;
  const lap2 = r.events.find((e) => e.lap >= 2)?.t ?? r.t;
  const end = Math.min(r.frames.length, Math.ceil(lap2 / r.dt));
  const at = (k: number, i: number) => { const f = r.frames[k], o = i * FRAME_STRIDE; return { s: f[o], d: f[o + 1], v: f[o + 2], status: f[o + 4] }; };
  const gap = (a: { s: number }, b: { s: number }) => r.track.gap(a.s, b.s);
  const last = new Map<number, number>();
  let bad = 0;
  for (let k = W; k < end; k++) {
    for (let b = 0; b < n; b++) {
      const B = at(k, b), B0 = at(k - W, b);
      if (B.s < 0 || B0.s < 0) continue; // in the pit lane (phase G)
      if (B.status !== STATUS.run || (B.v - B0.v) / (W * r.dt) > -8) continue;
      for (let a = 0; a < n; a++) {
        if (a === b) continue;
        const A = at(k, a), dd = A.d - B.d;
        if (A.s < 0 || at(k - W, a).s < 0) continue;
        if (A.status !== STATUS.run || A.v < 10 || Math.abs(gap(B, A)) >= HIT_LEN + 2 || Math.abs(dd) < 1.2 || Math.abs(dd) > 4.5) continue;
        const onRoad = Math.sign(dd) * (B.d - B0.d), A0 = at(k - W, a);
        if (onRoad <= 0.3 || Math.abs(dd) >= 3.0 || -Math.sign(dd) * (A.d - A0.d) >= onRoad) continue;
        const key = b * 100 + a;
        if (k - (last.get(key) ?? -1e9) < 1 / r.dt) continue;
        last.set(key, k);
        bad++;
      }
    }
  }
  return bad;
}

/**
 * Run the same race once per seed (`make(seed)` builds its options; reuse one track and lane set
 * across seeds) and summarise. `onRun` reports progress after each race.
 */
export function runBatch(make: (seed: number) => RaceOptions, seeds: number[], onRun?: (done: number, r: RunResult) => void): BatchSummary {
  const t0 = Date.now();
  const runs: RunResult[] = [];
  for (const seed of seeds) {
    const r = runOne(make(seed));
    runs.push(r);
    onRun?.(runs.length, r);
  }
  return summarize(runs, Date.now() - t0);
}

/** Seeds `from`, `from + 1`, … (`count` of them). */
export const seedRange = (count: number, from = 1) => Array.from({ length: count }, (_, k) => from + k);

/** Marshalling numbers of a race (phase I; zeros with flags off). */
export function flagStats(race: Race): Pick<RunResult, 'yellows' | 'doubles' | 'vscs' | 'safetyCars' | 'reds' | 'penalties' | 'limitWarnings' | 'blackFlags' | 'stoppedHits' | 'debrisPunctures'> {
  const M = race.marshals, S = race.stewards;
  const ev = race.events;
  // A contact with a car that was spinning, stopped or out (its status in the frame before).
  let stoppedHits = 0;
  for (const e of ev) {
    if (e.type !== 'contact' || e.cars.length < 2) continue;
    const f = race.frames[Math.max(0, Math.round(e.t / race.dt) - 1)];
    if (!f) continue;
    const st = e.cars.map((i) => f[i * FRAME_STRIDE + 4]);
    if (st.some((x) => x === STATUS.spin || x === STATUS.stopped || x === STATUS.out || x === STATUS.crash)) stoppedHits++;
  }
  return {
    yellows: M ? M.counts.yellow : 0,
    doubles: M ? M.counts.double : 0,
    vscs: M ? M.counts.vsc : 0,
    safetyCars: ev.filter((e) => e.type === 'safety-car' && /^Safety car(:|$)/.test(e.text) && !/stays out/.test(e.text)).length,
    reds: M ? M.counts.red : 0,
    penalties: S ? S.cases.filter((c) => typeof c.penalty === 'number' ? c.penalty > 0 : c.penalty === 'drive').length : 0,
    limitWarnings: ev.filter((e) => e.type === 'stewards' && / warned /.test(e.text)).length,
    blackFlags: S ? S.black.filter(Boolean).length : 0,
    stoppedHits,
    debrisPunctures: ev.filter((e) => e.type === 'puncture' && / from debris /.test(e.text)).length,
  };
}
