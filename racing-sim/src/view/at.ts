import { type Compound, type DecisionLog, type DriverStyle, FRAME_STRIDE, lanePlansFor, type LanePlans, MODE, PUSH, pushIndex, type Race, STATUS, TYRE_LOG_EVERY } from '../core';

/**
 * Plans for part-worn tyres and fuel aren't cached in core (phase E), and the viewer asks for the
 * followed car's every frame: the last few are kept here.
 */
const tyrePlanSets = new WeakMap<object, Map<string, LanePlans>>();
const TYRE_PLANS_KEPT = 6;

/** A racecraft decision in words, for the follow panel ("Dummy on Abreu", "Covers the inside late from Chen"). */
export function decisionText(d: DecisionLog, name: (i: number) => string): string {
  const o = name(d.other);
  if (d.role === 'attack') {
    switch (d.kind) {
      case 'inside': return `Goes for the inside on ${o}`;
      case 'outside': return `Goes round the outside of ${o}`;
      case 'dummy': return `Dummy on ${o}: shows the inside, then switches`;
      case 'hold': return `Holds back from ${o}: no room for another car`;
      case 'stay': return `Keeps the move on ${o} going, door shut`;
    }
  }
  const late = d.kind.endsWith('-late') ? ' late' : '';
  const cover = d.kind.replace(/-late$/, '');
  if (cover === 'line') return `Holds the line against ${o}, for the exit`;
  return `Covers ${cover === 'inside' ? 'the inside' : 'the side shown'}${late} from ${o}`;
}

/**
 * The race as it stood at viewer time `t`, read only from the logs (rule 4). The race itself
 * may have been computed further ahead (the timeline computes ahead, and the viewer can rewind),
 * so nothing here reads a car's live state.
 */
export class RaceAt {
  readonly k: number;
  constructor(readonly r: Race, readonly t: number) {
    this.k = Math.max(0, Math.min(r.frames.length - 1, Math.floor(t / r.dt + 1e-6)));
  }

  /** Line crossings so far (0 = crossed the start line; -1 = still behind it). */
  crossings(i: number): number {
    const ct = this.r.cars[i].crossTimes;
    let n = 0;
    while (n < ct.length && ct[n] <= this.t) n++;
    return n - 1;
  }

  /** Car i's lap times so far; Infinity for a lap a red flag cut. */
  lapTimes(i: number): number[] {
    const ct = this.r.cars[i].crossTimes;
    const out: number[] = [];
    for (let n = 1; n < ct.length && ct[n] <= this.t; n++) out.push(this.r.timed(ct[n - 1], ct[n]) ? ct[n] - ct[n - 1] : Infinity);
    return out;
  }

  lastCross(i: number): number {
    const n = this.crossings(i);
    return n >= 0 ? this.r.cars[i].crossTimes[n] : NaN;
  }

  finished(i: number): boolean {
    const c = this.r.cars[i];
    return c.finished && c.finishTime <= this.t;
  }

  status(i: number): number {
    return this.r.frames[this.k][i * FRAME_STRIDE + 4];
  }

  /** Out of the race (crashed, retiring or retired). */
  out(i: number): boolean {
    return this.status(i) >= STATUS.crash;
  }

  /** Car i's latest racecraft decision (phase B) made in the last `within` seconds, or null. */
  decision(i: number, within = 6): DecisionLog | null {
    const ds = this.r.decisions;
    for (let k = ds.length - 1; k >= 0; k--) {
      const d = ds[k];
      if (d.t > this.t) continue;
      if (d.t < this.t - within) break;
      if (d.car === i) return d;
    }
    return null;
  }

  mode(i: number): 'line' | 'attack' | 'defend' {
    const m = this.r.modeLog[this.k]?.[i] ?? 0;
    return m === MODE.attack ? 'attack' : m === MODE.defend ? 'defend' : 'line';
  }

  get leaderFinished(): boolean {
    return this.r.cars.some((_, i) => this.finished(i));
  }

  get leaderLap(): number {
    return Math.min(this.r.laps, Math.max(0, ...this.r.cars.map((_, i) => this.crossings(i))) + 1);
  }

  get gripLevel(): number {
    let g = this.r.gripLog[0]?.level ?? 1;
    for (const e of this.r.gripLog) if (e.t <= this.t) g = e.level;
    return g;
  }

  damage(i: number): number {
    let d = 0;
    for (const e of this.r.damageLog) if (e.car === i && e.t <= this.t) d = e.level;
    return d;
  }

  /** Car i's tyres and fuel at this time (phase E), or null when the race has them off. */
  tyres(i: number): { temp: number; wear: number; fuel: number; grip: number } | null {
    const log = this.r.tyreLog;
    if (!log.length) return null;
    const g = log[Math.min(log.length - 1, Math.floor(this.k / TYRE_LOG_EVERY))];
    return { temp: g[i * 4], wear: g[i * 4 + 1], fuel: g[i * 4 + 2], grip: g[i * 4 + 3] };
  }

  /** The tyre grip share and mass car i's plans were made for at this time (1, 1 with tyres off). */
  planLevels(i: number): { tyre: number; mass: number; push?: number } {
    let p: { tyre: number; mass: number; push?: number } = { tyre: 1, mass: 1 };
    for (const e of this.r.planLog) if (e.car === i && e.t <= this.t) p = e;
    return p;
  }

  /**
   * The lane plans the driver was using at this time (grip, damage, tyres and fuel then), or with
   * `fresh` the same car on new tyres at the spec's fuel (for comparing styles).
   */
  plans(i: number, style?: DriverStyle, fresh = false): LanePlans {
    const e = this.r.cars[i].entrant;
    const dmg = this.damage(i);
    let spec = dmg > 0 ? { ...e.car, grip: e.car.grip * (1 - dmg) } : e.car;
    const { tyre, mass, push = 0 } = fresh ? { tyre: 1, mass: 1, push: 0 } : this.planLevels(i);
    if (tyre !== 1) spec = { ...spec, grip: spec.grip * tyre, downforce: (spec.downforce ?? 0) * tyre };
    const physics = { ...this.r.physics, gripLevel: this.gripLevel };
    const st = style ?? e.driver.style;
    const pace = this.r.paceFor(e, push), brake = PUSH.brake[pushIndex(push)];
    if (mass === 1) return lanePlansFor(this.r.cars[i].lanes, spec, pace, physics, st, 1, brake).plans;
    const lanes = this.r.cars[i].lanes;
    let tyrePlans = tyrePlanSets.get(lanes);
    if (!tyrePlans) tyrePlanSets.set(lanes, (tyrePlans = new Map()));
    const key = JSON.stringify([spec, mass, physics, st ?? null, pace, brake]);
    let p = tyrePlans.get(key);
    if (!p) {
      p = lanePlansFor(lanes, spec, pace, physics, st, mass, brake).plans;
      tyrePlans.set(key, p);
      if (tyrePlans.size > TYRE_PLANS_KEPT) tyrePlans.delete(tyrePlans.keys().next().value!);
    } else { tyrePlans.delete(key); tyrePlans.set(key, p); }
    return p;
  }

  /** Car i is in the pit lane (phase G): between entering the lane and rejoining. */
  inPit(i: number): boolean {
    for (const p of this.r.pitStops) if (p.car === i && p.tIn <= this.t && (!(p.tOut <= this.t))) return true;
    return false;
  }

  /** Car i's compound now (phase G; null with strategy off) and the stops it has made. */
  compound(i: number): Compound | null {
    const start = this.r.stratLog.find((e) => e.car === i && e.why === 'start');
    if (!start) return null;
    let c = start.stints[0].compound;
    for (const p of this.r.pitStops) if (p.car === i && p.tStop <= this.t) c = p.to;
    return c;
  }

  stops(i: number): number {
    return this.r.pitStops.filter((p) => p.car === i && p.tStop <= this.t).length;
  }

  /** Car i's plan as it stood (phase G): the stints from then on, and when that plan was made. */
  plan(i: number): { t: number; stints: { compound: Compound; laps: number; push: number }[]; why: string } | null {
    let out = null;
    for (const e of this.r.stratLog) { if (e.t > this.t) break; if (e.car === i) out = e; }
    return out;
  }

  /** Car i's push level now (phase G: -2 nursing to +2 pushing). */
  push(i: number): number {
    return this.planLevels(i).push ?? 0;
  }

  /** Checkpoints car i had passed by now (index of the last one, -1 = none). */
  private lastCp(i: number, until = this.t): number {
    const cp = this.r.cars[i].cp;
    let lo = -1, hi = cp.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (cp[m] <= until) lo = m;
      else hi = m - 1;
    }
    return lo;
  }

  /** Race distance covered (to the last checkpoint passed). */
  dist(i: number): number {
    return this.r.cpDist(this.lastCp(i));
  }

  /**
   * Time gap of car i behind car j: when both had passed the checkpoint car i passed last.
   * Two finished cars on the same lap: the difference of their finish times.
   */
  gap(i: number, j: number): number {
    const a = this.r.cars[i], b = this.r.cars[j];
    if (this.finished(i) && this.finished(j) && a.finishLaps === b.finishLaps) return a.finishTime - b.finishTime;
    const until = this.finished(i) ? a.finishTime : this.t;
    const k = this.lastCp(i, until);
    if (k < 0 || k >= b.cp.length || b.cp[k] > this.t) return NaN;
    return a.cp[k] - b.cp[k];
  }
}
