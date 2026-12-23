import type { Corner } from '../track/corners';
import { makeRng, type Rng } from '../rng';
import { CAR_WIDTH, RUNOFF } from './lanes';
import type { Race, RaceCar } from './race';

/**
 * Marshalling (phase I): flags, the virtual safety car, the safety car called by what happened,
 * the red flag, and debris. The user's rulings (docs/PLAN.md → phase I):
 * - Local yellows at an incident: no passing and a little slower through that stretch; a double
 *   yellow (ready to stop) for a car on the road or marshals at the edge.
 * - A flag goes out FLAGS.show s after the incident and binds a driver FLAGS.bind s after that
 *   (about 2 s in all: safety-car Yas s3, Jovanovic into the spun Hughes 1.2 s after the spin had
 *   nowhere to go, no penalty).
 * - Escalation by what happened: a car stopped at the road edge, three cars spinning on the road
 *   at once (safety-car Yas s4 T5: double yellow, then the VSC) or debris on the line bring the VSC;
 *   a car stopped on the road or two out of one incident, the safety car; three out, a blocked
 *   track or water the wets can't clear, the red flag. A barrier crash parked in the run-off is a
 *   single yellow only.
 * - Red flag: the field stops; the stopped time isn't simulated; a standing restart from grid
 *   slots in the order at the red, behind the safety car when wet.
 */

export const FLAGS = {
  /** From an incident to its flag (s): the marshal's reaction. */
  show: 1.0,
  /** From the flag to binding the driver (s): the driver's reaction (the stewards' grace). */
  bind: 1.0,
  /** A sector stays yellow this long after its last hazard goes (s). */
  linger: 3,
  /** Speed through a single yellow, as a share of the car's plan (a lift). */
  single: 0.95,
  /** …and through a double yellow (ready to stop). */
  double: 0.72,
  /** Share of the car's braking used to slow for a yellow ahead (no emergency stop). */
  brake: 0.55,
  /** Look this far ahead (m) into the next sector for a flag. */
  look: 300,
  /** Shortest marshal sector (m). */
  sectorMin: 150,
  /**
   * Race control waits this long (s) from when an incident first asks for a VSC, a safety car or a
   * red flag, then makes one call, the highest it needs by then (tuning pass I-3: they came out
   * within 3 s of each other). With `show`, about 5 s after the incident; the yellows are out meanwhile.
   */
  decide: 4,
  /** Beyond the road edge (m) that still counts as at the edge (marshals on the verge: double yellow). */
  edge: 2,
};

/** Virtual safety car: every car at `pace` of its plan, slowing at no more than `slew` m/s²; out at least `min` s; `warn` s of "VSC ending". */
export const VSC = { pace: 0.62, slew: 4, min: 20, warn: 10, spinCars: 3 };

/**
 * Red flag: the field slows to `crawl` of its plan for `stop` s (waiting at most `maxWait` s for cars in the pit lane);
 * three cars out of one incident; rain beyond heavy-but-raceable (`rainCap`) with the road under
 * more than `water` mm on average for `waterFor` s (heavy rain settles at about 2.8 mm on the
 * line; the field's tyres keep the line itself shallower, so it's judged over the road). The
 * suspension runs the weather on in WATER.step steps until the rain is back to `rainCap` and the
 * road under `restartWater` mm (at most `maxSuspend` s, else the race ends at the red). In the crawl
 * a car holds station: no closer than `gap` m behind the car ahead (centre to centre), and `back` m/s
 * slower than it when it is.
 */
export const RED = { crawl: 0.4, stop: 8, maxWait: 40, outCars: 3, water: 3, waterFor: 60, rainCap: 1, restartWater: 2.5, maxSuspend: 1800, gap: 9, back: 1.5 };

/**
 * Debris (the user's idea): a contact closing faster than `contact` m/s leaves 1 + one per `per`
 * m/s over it, up to `max` pieces; a crash into the barrier `crash`. Pieces land within `spreadS`
 * m along and `spreadD` m across. A tyre over a piece punctures with `puncture`; the piece is
 * knocked aside (or away with `knock`). Marshals clear pieces `clearAfter` s after they land, under
 * a yellow; `vsc` pieces on the road in one sector bring the VSC.
 */
export const DEBRIS = { contact: 4, per: 3, max: 6, crash: 4, spreadS: 8, spreadD: 3, puncture: 0.05, knock: 0.5, clearAfter: 40, vsc: 4 };

/** Out-of-the-race cars within this many seconds of each other count as one incident. */
const INCIDENT_WINDOW = 15;

/**
 * Marshal sectors: a boundary halfway between consecutive corners (by apex), sectors shorter than
 * `min` merged; a track with fewer than two corners is cut into ~600 m sectors. Sector k runs from
 * bounds[k] to bounds[k + 1] (the last wraps round to bounds[0]).
 */
export function marshalSectors(L: number, ds: number, corners: Corner[], min = FLAGS.sectorMin): number[] {
  const apex = corners.map((c) => c.apex * ds).sort((a, b) => a - b);
  if (apex.length < 2) {
    const n = Math.max(4, Math.round(L / 600));
    return Array.from({ length: n }, (_, k) => (k * L) / n);
  }
  const b = apex.map((a, k) => (((a + (k + 1 < apex.length ? apex[k + 1] : apex[0] + L)) / 2) % L)).sort((x, y) => x - y);
  const out: number[] = [];
  for (const x of b) if (!out.length || x - out[out.length - 1] >= min) out.push(x);
  if (out.length > 1 && out[0] + L - out[out.length - 1] < min) out.pop();
  return out;
}

/** The marshal sector at lap position s. */
export function sectorAt(bounds: number[], s: number): number {
  if (s < bounds[0]) return bounds.length - 1;
  let lo = 0, hi = bounds.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (bounds[m] <= s) lo = m; else hi = m - 1;
  }
  return lo;
}

export type FlagMode = 'green' | 'vsc' | 'sc' | 'red';

/** A piece of debris on (or beside) the road, from t0 until marshals clear or a car knocks it at t1. */
export interface Debris {
  s: number;
  d: number;
  t0: number;
  t1: number;
  /** The contact or crash event it came from. */
  cause: number;
}

/** What a car must do this tick: no racing (attack or defend), and a speed cap (m/s; Infinity = none). */
export interface FlagLimit {
  neutral: boolean;
  vCap: number;
}

interface RedState {
  since: number;
  why: string;
  /** The order when it came out: the restart's grid (tuning pass I-4). */
  order: number[];
}

export class Marshals {
  /** Start of each marshal sector (track s). */
  readonly bounds: number[];
  /** Flag shown in each sector now: 0 green, 1 yellow, 2 double yellow. */
  readonly level: Uint8Array;
  /** When the current flag in each sector went out (for the stewards' grace), and until when it lingers. */
  readonly shownAt: Float64Array;
  private readonly holdUntil: Float64Array;
  /** Flags over the race for viewers: from t, the level in each sector and the mode. */
  readonly log: { t: number; levels: Uint8Array; mode: FlagMode }[] = [];
  /** Every piece of debris so far (viewers draw those with t0 ≤ t < t1). */
  readonly debris: Debris[] = [];
  /** Counts for the batch: yellow zones, VSCs, safety cars and red flags called. */
  readonly counts = { yellow: 0, double: 0, vsc: 0, sc: 0, red: 0 };
  vsc: { since: number; endAt: number } | null = null;
  red: RedState | null = null;
  /** Since when each car has been a hazard (NaN = not one), by car. */
  private readonly since: Float64Array;
  private readonly raw: Uint8Array;
  private readonly rng: Rng;
  private wetSince = NaN;
  /** Since when race control has needed a higher call than what is out (NaN = it doesn't). */
  private needSince = NaN;
  private mode: FlagMode = 'green';

  constructor(private readonly r: Race, seed: number) {
    const tr = r.track;
    this.bounds = marshalSectors(tr.length, tr.ds, r.corners);
    const n = this.bounds.length;
    this.level = new Uint8Array(n);
    this.raw = new Uint8Array(n);
    this.shownAt = new Float64Array(n).fill(NaN);
    this.holdUntil = new Float64Array(n);
    this.since = new Float64Array(r.cars.length).fill(NaN);
    this.rng = makeRng(((seed >>> 0) * 2654435761 + 0x7f4a7c15) >>> 0);
    this.log.push({ t: 0, levels: new Uint8Array(n), mode: 'green' });
  }

  sector(s: number): number {
    return sectorAt(this.bounds, s);
  }

  /** The corner a sector is named by (the one nearest its middle). */
  sectorName(k: number): string {
    const L = this.r.track.length, a = this.bounds[k], b = k + 1 < this.bounds.length ? this.bounds[k + 1] : this.bounds[0] + L;
    return this.r.cornerName((((a + b) / 2) % L + L) % L);
  }

  /** How dangerous a car is where it is now: 0 none, 1 yellow, 2 double yellow. */
  private hazardLevel(c: RaceCar): number {
    if (c.inPit || c.cleared || c.finished) return 0;
    // The road edge on the car's side, where it is (phase J: the width varies on some tracks).
    const half = this.r.track.half(c.st.s, c.d < 0 ? -1 : 1), ad = Math.abs(c.d);
    const onRoad = ad < half + CAR_WIDTH / 2;
    if (c.status === 'out') return ad < half + FLAGS.edge ? 2 : 1;
    if (c.status === 'spin' || c.status === 'crash' || c.status === 'stopped') return onRoad ? 2 : 1;
    if (c.status === 'retiring') return 1;
    if (c.offEvent >= 0 && c.st.v < 0.5 * c.plans.envelope(c.st.s, c.st.delta)) return 1;
    return 0;
  }

  /** Once a tick, before the cars move: hazards, the flags in each sector, and race control's call. */
  step(): void {
    const r = this.r, t = r.t;
    if (this.red) return;
    const raw = this.raw;
    raw.fill(0);
    const n = this.bounds.length;
    const shown = (since: number) => t - since >= FLAGS.show;
    const mark = (s: number, lv: number) => {
      const k = this.sector(s);
      if (lv > raw[k]) raw[k] = lv;
      const p = (k + n - 1) % n;
      if (raw[p] < 1) raw[p] = 1;
    };
    const half = (s: number, d: number) => r.track.half(s, d < 0 ? -1 : 1);
    // Race control's view: cars out of the race, spinning on the road, debris on the road.
    let outOnRoad = 0, outEdge = 0, cluster = 0;
    const outTimes: number[] = [];
    const spinIn = new Map<number, number>();
    for (const c of r.cars) {
      const lv = this.hazardLevel(c);
      if (lv === 0) { this.since[c.idx] = NaN; continue; }
      if (Number.isNaN(this.since[c.idx])) this.since[c.idx] = t;
      if (!shown(this.since[c.idx])) continue;
      mark(c.st.s, lv);
      const ad = Math.abs(c.d);
      if (c.status === 'out') {
        outTimes.push(c.outSince);
        const h = half(c.st.s, c.d);
        if (ad < h) outOnRoad++;
        else if (ad < h + FLAGS.edge) outEdge++;
      } else if ((c.status === 'spin' || c.status === 'crash' || c.status === 'stopped') && ad < half(c.st.s, c.d) + CAR_WIDTH / 2) {
        const k = this.sector(c.st.s);
        spinIn.set(k, (spinIn.get(k) ?? 0) + 1);
      }
    }
    outTimes.sort((a, b) => a - b);
    for (let i = 0, j = 0; j < outTimes.length; j++) {
      while (outTimes[j] - outTimes[i] > INCIDENT_WINDOW) i++;
      cluster = Math.max(cluster, j - i + 1);
    }
    let spinMax = 0;
    for (const v of spinIn.values()) spinMax = Math.max(spinMax, v);
    const debrisIn = new Map<number, number>();
    for (const p of this.debris) {
      if (p.t1 <= t) continue;
      if (t - p.t0 >= DEBRIS.clearAfter) { p.t1 = t; continue; }
      if (Math.abs(p.d) > half(p.s, p.d) || !shown(p.t0)) continue;
      mark(p.s, 1);
      const k = this.sector(p.s);
      debrisIn.set(k, (debrisIn.get(k) ?? 0) + 1);
    }
    let debrisMax = 0;
    for (const v of debrisIn.values()) debrisMax = Math.max(debrisMax, v);

    // Sectors: up to the hazards' level at once; green only after the last hazard has gone a while.
    let changed = false;
    for (let k = 0; k < n; k++) {
      const was = this.level[k];
      let now = was;
      if (raw[k] > 0) { now = raw[k]; this.holdUntil[k] = t + FLAGS.linger; }
      else if (was > 0 && t >= this.holdUntil[k]) now = 0;
      if (now === was) continue;
      changed = true;
      this.level[k] = now;
      if (now > was) this.shownAt[k] = t;
      if (now === 0) this.shownAt[k] = NaN;
      // Said in the feed for the incident's sector (a double yellow, or a yellow where a hazard is),
      // not for the warning flag in the sector before it.
      if (now > was && (now === 2 || this.hazardIn(k))) {
        if (now === 2) this.counts.double++; else this.counts.yellow++;
        r.emit('flag', [], `${now === 2 ? 'Double yellow' : 'Yellow flag'} at ${this.sectorName(k)}`);
      }
    }

    // Race control: red > safety car > VSC, by what is on track now.
    // The rain first: the mean sums the whole water grid (a third of a wet race's time, every tick).
    if (r.rainNow() > RED.rainCap && (r.water ? r.water.mean() : 0) > RED.water) { if (Number.isNaN(this.wetSince)) this.wetSince = t; } else this.wetSince = NaN;
    const waterRed = !Number.isNaN(this.wetSince) && t - this.wetSince >= RED.waterFor;
    const lapsLeft = r.laps - r.leaderLap;
    if (!r.leaderFinished) {
      // One call, FLAGS.decide s after something first asks for more than what is out (the water has
      // had RED.waterFor already).
      const scWhy = outOnRoad > 0 ? 'a car stopped on the track' : cluster >= 2 ? `${cluster} cars out` : '';
      const vscWhy = outEdge > 0 ? 'a car stopped at the edge of the track' : spinMax >= VSC.spinCars ? `${spinMax} cars spinning at ${this.sectorName([...spinIn.entries()].find(([, v]) => v === spinMax)![0])}` : debrisMax >= DEBRIS.vsc ? 'debris on the track' : '';
      const redNow = cluster >= RED.outCars;
      const need = redNow ? 3 : scWhy ? 2 : vscWhy ? 1 : 0, out = r.sc ? 2 : this.vsc ? 1 : 0;
      if (need <= out) this.needSince = NaN;
      else if (Number.isNaN(this.needSince)) this.needSince = t;
      const decide = need > out && t - this.needSince >= FLAGS.decide;
      if (decide) this.needSince = NaN;
      if ((redNow && decide) || waterRed) {
        this.callRed(waterRed ? 'standing water, the cars can\'t race' : `${cluster} cars out, the track is blocked`);
        return;
      }
      if (scWhy && (r.sc || decide)) {
        if (!r.sc) {
          if (this.vsc) this.endVsc(false);
          this.counts.sc++;
          r.deploySafetyCar(2, scWhy);
        } else if (r.sc.phase === 'out') r.sc.endLap = Math.max(r.sc.endLap, r.leaderLap + 2);
      } else if (!r.sc && lapsLeft >= 0) {
        if (vscWhy && !this.vsc && decide) {
          this.vsc = { since: t, endAt: NaN };
          this.counts.vsc++;
          r.emit('flag', [], `Virtual safety car: ${vscWhy}`);
        } else if (this.vsc) {
          if (need > 0) this.vsc.endAt = NaN;
          else if (Number.isNaN(this.vsc.endAt) && t - this.vsc.since >= VSC.min) {
            this.vsc.endAt = t + VSC.warn;
            r.emit('flag', [], 'VSC ending');
          } else if (t >= this.vsc.endAt) this.endVsc(true);
        }
      }
    } else {
      this.needSince = NaN;
      if (this.vsc) this.endVsc(true);
    }
    const mode: FlagMode = r.sc ? 'sc' : this.vsc ? 'vsc' : 'green';
    if (mode !== this.mode) { this.mode = mode; changed = true; }
    if (changed) this.log.push({ t, levels: Uint8Array.from(this.level), mode });
  }

  /** A hazard (not just the warning flag) in sector k. */
  private hazardIn(k: number): boolean {
    for (const c of this.r.cars) if (!Number.isNaN(this.since[c.idx]) && this.sector(c.st.s) === k) return true;
    return this.debris.some((p) => p.t1 > this.r.t && this.sector(p.s) === k);
  }

  private endVsc(green: boolean): void {
    this.vsc = null;
    if (green) this.r.emit('flag', [], 'Green flag: the VSC ends');
  }

  private callRed(why: string): void {
    const r = this.r;
    this.red = { since: r.t, why, order: r.order() };
    this.needSince = NaN;
    r.reds.push({ from: r.t, to: Infinity });
    this.counts.red++;
    if (this.vsc) this.vsc = null;
    r.sc = null;
    r.emit('flag', [], `Red flag: ${why}`);
    this.mode = 'red';
    this.log.push({ t: r.t, levels: Uint8Array.from(this.level), mode: 'red' });
  }

  /** The red flag's stopping time is up and the pit lane is empty (or we've waited long enough). */
  redReady(): boolean {
    const red = this.red!, r = this.r;
    const waited = r.t - red.since;
    return waited >= RED.stop && (waited >= RED.maxWait || !r.cars.some((c) => c.inPit));
  }

  /** After the suspension: flags, hazards and debris cleared, the race restarts. */
  restarted(): void {
    const r = this.r;
    this.red = null;
    r.reds[r.reds.length - 1].to = r.t;
    this.level.fill(0);
    this.shownAt.fill(NaN);
    this.since.fill(NaN);
    this.wetSince = NaN;
    for (const p of this.debris) if (p.t1 > r.t) p.t1 = r.t;
    this.mode = r.sc ? 'sc' : 'green';
    this.log.push({ t: r.t, levels: new Uint8Array(this.bounds.length), mode: this.mode });
  }

  /**
   * What car c must do now: under the red flag stop; under the VSC run at VSC.pace of its plan,
   * slowing gently; in or approaching a yellow sector, no racing and that flag's share of its plan
   * (braking for it at FLAGS.brake of what the car has).
   */
  limit(c: RaceCar): FlagLimit {
    const r = this.r, dt = r.dt;
    const env = c.plans.envelope(c.st.s, c.st.delta);
    // Red flag: slow to a crawl in order (stopping dead on the road, cars ran into each other).
    if (this.red) return { neutral: true, vCap: Math.max(RED.crawl * env, c.st.v - VSC.slew * dt) };
    if (this.vsc) return { neutral: true, vCap: Math.max(VSC.pace * env, c.st.v - VSC.slew * dt) };
    const k = this.sector(c.st.s), n = this.bounds.length, L = r.track.length;
    let neutral = false, vCap = Infinity;
    const lv = this.level[k];
    if (lv > 0) { neutral = true; vCap = (lv === 2 ? FLAGS.double : FLAGS.single) * env; }
    const nk = (k + 1) % n, ln = this.level[nk];
    if (ln > 0) {
      const x = ((this.bounds[nk] - c.st.s) % L + L) % L;
      if (x < FLAGS.look) {
        neutral = true;
        const at = c.plans.envelope(this.bounds[nk], c.st.delta) * (ln === 2 ? FLAGS.double : FLAGS.single);
        vCap = Math.min(vCap, Math.sqrt(at * at + 2 * FLAGS.brake * c.model.maxBrake(c.st.v, 0) * x));
      }
    }
    return { neutral, vCap };
  }

  /** The cap a double yellow sets on car c where it is (Infinity outside one), for the stewards. */
  doubleCap(c: RaceCar): { cap: number; shownAt: number } | null {
    const k = this.sector(c.st.s);
    if (this.level[k] !== 2) return null;
    return { cap: FLAGS.double * c.plans.envelope(c.st.s, c.st.delta), shownAt: this.shownAt[k] };
  }

  /** The flag where car c is: 0 green, 1 yellow, 2 double; 3 under the VSC. */
  flagAt(s: number): { level: number; shownAt: number } {
    if (this.vsc) return { level: 3, shownAt: this.vsc.since };
    const k = this.sector(s);
    return { level: this.level[k], shownAt: this.shownAt[k] };
  }

  /** Debris from a contact closing at `closing` m/s, or a barrier crash (`crash`), around (s, d). */
  drop(s: number, d: number, closing: number, cause: number, crash = false): void {
    const n = crash ? DEBRIS.crash : Math.min(DEBRIS.max, 1 + Math.floor((closing - DEBRIS.contact) / DEBRIS.per));
    if (!crash && closing < DEBRIS.contact) return;
    const tr = this.r.track, L = tr.length;
    // Pieces land between the barriers (each side's, where the piece lands: phase J).
    const lim = (at: number, side: number) => tr.half(at, side) + RUNOFF - 0.5;
    for (let i = 0; i < n; i++) {
      const ps = s + (this.rng.next() - 0.5) * 2 * DEBRIS.spreadS;
      const pd = Math.max(-lim(ps, -1), Math.min(lim(ps, 1), d + (this.rng.next() - 0.5) * 2 * DEBRIS.spreadD));
      this.debris.push({ s: ((ps % L) + L) % L, d: pd, t0: this.r.t, t1: Infinity, cause });
    }
  }

  /**
   * Car c drove from s0 to its position this tick: any piece under its wheels may puncture a tyre
   * (returns the piece's cause event, or -2 for none), and is knocked aside or away.
   */
  runOver(c: RaceCar, s0: number): number {
    const r = this.r, t = r.t, L = r.track.length, s1 = c.st.s;
    const span = ((s1 - s0) % L + L) % L;
    if (span > 50) return -2;
    let hit = -2;
    const n = this.debris.length;
    for (let i = 0; i < n; i++) {
      const p = this.debris[i];
      if (p.t1 <= t || p.t0 > t) continue;
      const ahead = ((p.s - s0) % L + L) % L;
      if (ahead > span || Math.abs(p.d - c.d) > CAR_WIDTH / 2 + 0.1) continue;
      p.t1 = t;
      if (this.rng.next() >= DEBRIS.knock) {
        const side = p.d >= c.d ? 1 : -1;
        const limL = r.track.half(p.s, 1) + RUNOFF - 0.5, limR = r.track.half(p.s, -1) + RUNOFF - 0.5;
        this.debris.push({ s: p.s, d: Math.max(-limR, Math.min(limL, p.d + side * (1.5 + 1.5 * this.rng.next()))), t0: t, t1: Infinity, cause: p.cause });
      }
      if (hit === -2 && c.punctureRng.next() < DEBRIS.puncture) hit = p.cause;
    }
    return hit;
  }
}
