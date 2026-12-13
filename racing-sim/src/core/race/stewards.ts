import { HIT_LEN } from './lanes';
import { FLAGS, type Marshals, VSC } from './marshal';
import type { Race, RaceCar } from './race';

/**
 * The stewards (phase I): each incident judged from the blame the race already records and the
 * flags, about `delay` s after it happens, when its consequences are known. The user's rulings
 * (docs/PLAN.md → phase I): 5 s or 10 s added at the flag; a drive-through for the worst (a car
 * put out of the race); a black flag for a driver with `black` penalties; track limits: a place
 * gained off the road and not given back within a lap is 5 s, keeping speed off the road three
 * warnings then 5 s. Safety-car Yas s4 T5: Kowalski into the back of Hughes, both spin: 10 s.
 */
export const STEWARDS = {
  /** Decision this long after the incident (s). */
  delay: 30,
  /** A contact closing slower than this (m/s) with no consequence isn't investigated. */
  minClosing: 3,
  /** Nose to tail (a rear-end) when the cars are this share of a length or more apart. */
  rearShare: 0.6,
  /** Side by side: the car moving toward the other this much faster (m/s) is the one that moved. */
  moved: 0.5,
  /** A car that rejoined (off the road, or after a spin) this recently is to blame for a contact (s). */
  rejoin: 2,
  /** A give-back is due within this long (s; at least a lap). */
  giveBack: 30,
  /** Track limits: off the road for less than `limitsTime` s at `limitsSpeed` of the plan or more counts; `limitsWarnings` warnings, then 5 s. */
  limitsTime: 2,
  limitsSpeed: 0.85,
  limitsWarnings: 3,
  /** Too fast through a double yellow: `speedOver` × the cap plus 1 m/s for `speedFor` s. */
  speedOver: 1.1,
  speedFor: 0.5,
  /** A car under this share of its plan (or punctured, or heading for the pits) is in trouble: it may be passed under a yellow. */
  slowShare: 0.6,
  /** A car must be that slow this long (s) before a place taken from it needn't be given back. */
  slowFor: 2,
  /** Penalties (not warnings) before a black flag. */
  black: 3,
  /** A drive-through that can't be served (no pit lane, too few laps): this much time instead (s). */
  driveTime: 20,
  /** A drive-through is served within this many laps. */
  driveLaps: 3,
};

export type Offence = 'collision' | 'squeeze' | 'rejoin' | 'release' | 'yellow-pass' | 'yellow-speed' | 'track-limits' | 'gain-off';
export type Penalty = 0 | 5 | 10 | 20 | 'drive' | 'warning';

/** One case in the stewards' room. */
export interface StewardCase {
  /** When it happened, and the event it is about (contact, release, pass, rejoin…). */
  t: number;
  event: number;
  offence: Offence;
  /** The car under investigation (-1: a racing incident between `cars`), and the others involved. */
  car: number;
  cars: number[];
  /** When decided (NaN while under investigation). */
  decidedAt: number;
  penalty: Penalty;
  /** The verdict in words ("10 s: causing a collision with Hughes", "No further action: racing incident"). */
  verdict: string;
}

interface GiveBack {
  car: number;
  other: number;
  /** Since when the other car has been slow (NaN: it isn't). */
  slowSince: number;
  until: number;
  offence: Offence;
  pen: 5 | 10;
  event: number;
}

const OFFENCE_WORDS: Record<Offence, string> = {
  collision: 'causing a collision',
  squeeze: 'forcing a car off the track',
  rejoin: 'an unsafe rejoin',
  release: 'an unsafe release',
  'yellow-pass': 'overtaking under yellow flags',
  'yellow-speed': 'not slowing for a double yellow',
  'track-limits': 'track limits',
  'gain-off': 'gaining a place off the track',
};

export class Stewards {
  readonly cases: StewardCase[] = [];
  /** Time added at the flag (s), penalties given, track-limit warnings and black flags, by car. */
  readonly time: Float64Array;
  readonly count: Uint8Array;
  readonly warnings: Uint8Array;
  readonly black: boolean[];
  /** Drive-throughs to serve: by car, the lap they must be served by (NaN = none). */
  readonly drive: Float64Array;
  private readonly giveBacks: GiveBack[] = [];
  /** When each car last came back onto the road (rejoin or restart after a spin). */
  private readonly rejoinT: Float64Array;
  /** Too fast through a double yellow since when, and the sector already penalised, by car. */
  private readonly fastSince: Float64Array;
  private readonly fastFlag: Float64Array;
  private nextCheck = 0;
  /** The marshal sector each car is in, and when it entered it. */
  private readonly sec: Int32Array;
  private readonly enterT: Float64Array;

  constructor(private readonly r: Race, private readonly m: Marshals) {
    const n = r.cars.length;
    this.time = new Float64Array(n);
    this.count = new Uint8Array(n);
    this.warnings = new Uint8Array(n);
    this.black = Array.from({ length: n }, () => false);
    this.drive = new Float64Array(n).fill(NaN);
    this.rejoinT = new Float64Array(n).fill(-Infinity);
    this.fastSince = new Float64Array(n).fill(NaN);
    this.fastFlag = new Float64Array(n).fill(NaN);
    this.sec = new Int32Array(n).fill(-1);
    this.enterT = new Float64Array(n).fill(-Infinity);
  }

  /**
   * A double yellow binds a driver who passed its marshal post (entered the sector) at least
   * FLAGS.bind s after it went out: one already inside when it went out couldn't see it.
   */
  private bound(c: RaceCar): { cap: number; shownAt: number } | null {
    const dc = this.m.doubleCap(c);
    return dc && this.enterT[c.idx] >= dc.shownAt + FLAGS.bind ? dc : null;
  }

  private open(event: number, offence: Offence, car: number, cars: number[]): StewardCase {
    const c: StewardCase = { t: this.r.t, event, offence, car, cars, decidedAt: NaN, penalty: 0, verdict: '' };
    this.cases.push(c);
    if (car >= 0) this.r.emit('stewards', cars, `Under investigation: ${this.r.name(car)}, ${OFFENCE_WORDS[offence]}${cars.length > 1 ? ` (${cars.filter((x) => x !== car).map((x) => this.r.name(x)).join(', ')})` : ''}`, event);
    return c;
  }

  /** A car came back onto the road (from an off, or moving off after a spin). */
  rejoined(c: RaceCar): void {
    this.rejoinT[c.idx] = this.r.t;
  }

  /** A car is racing: running on the road, not spinning, stopped, retiring or crawling back from an off. */
  private racing(c: RaceCar): boolean {
    return c.status === 'run' && c.offEvent < 0 && !c.dnf;
  }

  /**
   * A contact (event `ev`) between cars a and b, closing at `closing` m/s, judged now from where
   * they are; `prevD` gives each car's lateral position a tick ago.
   */
  contact(ev: number, a: number, b: number, closing: number, prevD: (i: number) => number): void {
    const r = this.r, A = r.cars[a], B = r.cars[b], t = r.t;
    const ra = this.racing(A), rb = this.racing(B);
    // Into a car that wasn't racing (spun, stopped, crawling): only a driver the double yellow
    // already bound, still too fast, is to blame. Otherwise nowhere to go (the user's ruling).
    if (ra !== rb) {
      const hitter = ra ? A : B, other = ra ? B : A;
      const dc = this.bound(hitter);
      if (dc && hitter.st.v > STEWARDS.speedOver * dc.cap + 1) {
        this.open(ev, 'yellow-speed', hitter.idx, [hitter.idx, other.idx]);
      }
      return;
    }
    if (!ra) return;
    // Just back on the road: the rejoining car's fault.
    const ja = t - this.rejoinT[a] <= STEWARDS.rejoin, jb = t - this.rejoinT[b] <= STEWARDS.rejoin;
    if (ja !== jb) { const j = ja ? a : b; this.open(ev, 'rejoin', j, [j, j === a ? b : a]); return; }
    const g = r.track.gap(A.st.s, B.st.s);
    if (Math.abs(g) >= STEWARDS.rearShare * HIT_LEN) {
      // Nose to tail: the car behind sees the one in front (the user's phase E ruling).
      const rear = g > 0 ? a : b, front = rear === a ? b : a;
      if (closing >= 1) this.open(ev, 'collision', rear, [rear, front]);
      else this.open(ev, 'collision', -1, [a, b]);
      return;
    }
    // Side by side: whoever moved across into the other.
    const side = Math.sign(B.d - A.d) || 1;
    const va = ((A.d - prevD(a)) / r.dt) * side, vb = ((prevD(b) - B.d) / r.dt) * side;
    if (va - vb > STEWARDS.moved) this.open(ev, 'collision', a, [a, b]);
    else if (vb - va > STEWARDS.moved) this.open(ev, 'collision', b, [b, a]);
    else this.open(ev, 'collision', -1, [a, b]);
  }

  /** A squeeze over the edge already blamed by the race (event `ev`, blame = squeezer). */
  squeeze(ev: number, squeezer: number, victim: number): void {
    this.open(ev, 'squeeze', squeezer, [squeezer, victim]);
  }

  /** G's unsafe release (event `ev`). */
  release(ev: number, car: number, into: number): void {
    this.open(ev, 'release', car, [car, into]);
  }

  /** A pass (event `ev`): under a yellow (or the VSC) on a racing car, it has to be given back. */
  pass(ev: number, passer: number, passed: number, why: string): void {
    const r = this.r;
    if (why === ' after a spin' || why === ' after an off') return;
    const P = r.cars[passer];
    if (this.inTrouble(r.cars[passed])) return;
    const f = this.m.flagAt(P.st.s);
    if (f.level === 0 || r.t - f.shownAt < FLAGS.show) return;
    // Giving a place back isn't a new pass to give back.
    const i = this.giveBacks.findIndex((x) => x.car === passed && x.other === passer);
    if (i >= 0) return;
    this.giveBacks.push({ car: passer, other: passed, until: r.t + Math.max(STEWARDS.giveBack, P.plans.lapTime), offence: 'yellow-pass', pen: f.level === 2 ? 10 : 5, event: ev, slowSince: NaN });
    r.emit('stewards', [passer, passed], `${r.name(passer)} passes ${r.name(passed)} under ${f.level === 3 ? 'the VSC' : 'yellow flags'}: must give the place back`, ev);
  }

  /**
   * Back on the road after an off (event `off`): places gained over cars still racing must be
   * given back; an off at speed counts against track limits.
   */
  offEnded(c: RaceCar, off: number, aheadBefore: number[], minShare: number, offTime: number, ownFault: boolean): void {
    const r = this.r;
    this.rejoined(c);
    const ord = r.order(), me = ord.indexOf(c.idx);
    for (const j of aheadBefore) {
      const o = r.cars[j];
      if (o.dnf || o.inPit || o.finished || !this.racing(o) || ord.indexOf(j) < me) continue;
      this.giveBacks.push({ car: c.idx, other: j, until: r.t + Math.max(STEWARDS.giveBack, c.plans.lapTime), offence: 'gain-off', pen: 5, event: off, slowSince: NaN });
      r.emit('stewards', [c.idx, j], `${r.name(c.idx)} gains a place on ${r.name(j)} off the track: must give it back`, off);
    }
    if (ownFault && offTime < STEWARDS.limitsTime && minShare >= STEWARDS.limitsSpeed) {
      const w = ++this.warnings[c.idx];
      if (w <= STEWARDS.limitsWarnings) r.emit('stewards', [c.idx], `Track limits: ${r.name(c.idx)} warned (${w} of ${STEWARDS.limitsWarnings})`, off);
      else this.decideNow(this.open(off, 'track-limits', c.idx, [c.idx]), 5, `${w - 1} times off the track at speed`);
    }
  }

  /** Slow, punctured or heading for the pits: passing it under a yellow is allowed. */
  private inTrouble(o: RaceCar): boolean {
    return !this.racing(o) || !!o.tyre?.punctured || !!o.strat?.boxing || this.slow(o);
  }

  /** Under the share of its plan the stewards call slow (of the VSC's pace under the VSC: everyone runs at 0.62 then). */
  private slow(o: RaceCar): boolean {
    return o.st.v < STEWARDS.slowShare * (this.m.vsc ? VSC.pace : 1) * o.plans.envelope(o.st.s, o.st.delta);
  }

  /** The car owes car `other` a place: lift and let it by. -1 when it owes nobody near. */
  yieldTo(c: RaceCar): number {
    for (const g of this.giveBacks) if (g.car === c.idx) return g.other;
    return -1;
  }

  /** After the race: decide every case still open (one made in the last `delay` s), on what followed it so far. */
  closeOut(): void {
    for (const c of [...this.cases]) if (Number.isNaN(c.decidedAt)) this.decide(c);
  }

  /** Once a tick: due decisions, give-backs, speed through double yellows. */
  step(): void {
    const r = this.r, t = r.t;
    for (const c of this.cases) if (Number.isNaN(c.decidedAt) && t - c.t >= STEWARDS.delay) this.decide(c);
    for (const c of r.cars) {
      const k = this.m.sector(c.st.s);
      if (k !== this.sec[c.idx]) { this.sec[c.idx] = k; this.enterT[c.idx] = t; }
    }
    // Too fast through a double yellow that already binds the driver.
    for (const c of r.cars) {
      const dc = this.racing(c) ? this.bound(c) : null;
      if (!dc || c.st.v <= STEWARDS.speedOver * dc.cap + 1 || this.fastFlag[c.idx] === dc.shownAt) { this.fastSince[c.idx] = NaN; continue; }
      if (Number.isNaN(this.fastSince[c.idx])) this.fastSince[c.idx] = t;
      else if (t - this.fastSince[c.idx] >= STEWARDS.speedFor) {
        this.fastFlag[c.idx] = dc.shownAt;
        this.fastSince[c.idx] = NaN;
        this.open(-1, 'yellow-speed', c.idx, [c.idx]);
      }
    }
    if (t < this.nextCheck) return;
    this.nextCheck = t + 0.25;
    for (let i = this.giveBacks.length - 1; i >= 0; i--) {
      const g = this.giveBacks[i], C = r.cars[g.car], O = r.cars[g.other];
      // Slow only counts once it lasts: a car braking for a moment behind the one lifting to let it by isn't in trouble.
      const slowOnly = !O.dnf && !O.inPit && !C.dnf && this.racing(O) && !O.tyre?.punctured && !O.strat?.boxing;
      if (slowOnly && this.slow(O)) { if (Number.isNaN(g.slowSince)) g.slowSince = t; }
      else g.slowSince = NaN;
      if (O.dnf || O.inPit || C.dnf || (slowOnly ? t - g.slowSince >= STEWARDS.slowFor : this.inTrouble(O))) {
        this.giveBacks.splice(i, 1);
        if (!C.dnf) r.emit('stewards', [g.car, g.other], `${r.name(g.car)} needn't give the place back: ${r.name(g.other)} ${O.dnf ? 'is out' : O.inPit || O.strat?.boxing ? 'is pitting' : O.tyre?.punctured ? 'has a puncture' : !this.racing(O) ? 'is off' : 'is too slow'}`, g.event);
        continue;
      }
      if (O.st.dist > C.st.dist + HIT_LEN && !C.finished) {
        this.giveBacks.splice(i, 1);
        r.emit('stewards', [g.car, g.other], `${r.name(g.car)} gives the place back to ${r.name(g.other)}`, g.event);
        continue;
      }
      if (t >= g.until || C.finished) {
        this.giveBacks.splice(i, 1);
        this.decideNow(this.open(g.event, g.offence, g.car, [g.car, g.other]), g.pen, `kept the place from ${r.name(g.other)}`);
      }
    }
    // Drive-throughs not served in time: the black flag.
    for (const c of r.cars) {
      const by = this.drive[c.idx];
      if (!Number.isNaN(by) && c.crossings >= by && !c.dnf && !c.finished && !c.inPit) {
        this.drive[c.idx] = NaN;
        this.blackFlag(c, 'the drive-through not served');
      }
    }
  }

  /** The consequences for car `victim` of event `ev`: what followed from it (its cause chain) within the delay. */
  private worst(ev: number, victim: number): 'none' | 'off' | 'hurt' | 'out' {
    const r = this.r, from = new Set([ev]);
    let worst: 'none' | 'off' | 'hurt' | 'out' = 'none';
    for (let k = ev + 1; k < r.events.length; k++) {
      const e = r.events[k];
      if (e.cause === undefined || !from.has(e.cause)) continue;
      from.add(k);
      if (e.cars[0] !== victim) continue;
      if (e.type === 'crash' || e.type === 'retire') return 'out';
      if (e.type === 'spin' || e.type === 'puncture') worst = 'hurt';
      else if (e.type === 'off' && worst === 'none') worst = 'off';
    }
    return worst;
  }

  private decide(c: StewardCase): void {
    const r = this.r;
    if (c.event < 0) { this.decideNow(c, 10, ''); return; }
    const e = r.events[c.event];
    const victim = c.cars.find((x) => x !== c.car) ?? -1;
    if (c.car < 0) {
      // Between two cars with nobody to blame: only on record if something came of it.
      const hurt = c.cars.some((x) => this.worst(c.event, x) !== 'none');
      if (!hurt) { this.cases.splice(this.cases.indexOf(c), 1); return; }
      c.decidedAt = r.t;
      c.verdict = 'No further action: racing incident';
      r.emit('stewards', c.cars, `No further action: ${c.cars.map((x) => r.name(x)).join(' and ')}, racing incident`, c.event);
      return;
    }
    const w = victim >= 0 ? this.worst(c.event, victim) : 'none';
    if (c.offence === 'collision' && w === 'none' && e.type === 'contact') {
      // A touch that cost nobody anything, slow: no case.
      const closing = this.closingOf(c.event);
      if (closing < STEWARDS.minClosing) {
        c.decidedAt = r.t;
        c.penalty = 0;
        c.verdict = 'No further action: a light touch';
        r.emit('stewards', c.cars, `No further action: ${r.name(c.car)}, a light touch on ${r.name(victim)}`, c.event);
        return;
      }
    }
    // A squeeze is the off itself (5 s); a collision that puts the other car off the road, or either
    // that spins it or punctures it, 10 s; one that puts it out of the race, a drive-through.
    const hurt = w === 'hurt' || (w === 'off' && c.offence !== 'squeeze');
    const pen: Penalty = c.offence === 'release' ? 5 : c.offence === 'yellow-speed' ? 10 : w === 'out' ? 'drive' : hurt ? 10 : 5;
    this.decideNow(c, pen, w === 'out' ? `${r.name(victim)} out of the race` : '');
  }

  /** Closing speed logged with a contact (the race keeps it per event). */
  private closingOf(ev: number): number {
    return this.r.contactClosing.get(ev) ?? 0;
  }

  /** Give the penalty now. */
  private decideNow(c: StewardCase, pen: Penalty, why: string): void {
    const r = this.r, car = r.cars[c.car];
    c.decidedAt = r.t;
    let p = pen;
    if (p === 'drive') {
      const lapsLeft = r.laps - Math.max(0, car.crossings);
      if (!r.canDriveThrough(car) || lapsLeft <= STEWARDS.driveLaps) p = STEWARDS.driveTime as 20;
    }
    c.penalty = p;
    const other = c.cars.filter((x) => x !== c.car).map((x) => r.name(x));
    const words = `${OFFENCE_WORDS[c.offence]}${other.length ? ` (${other.join(', ')})` : ''}${why ? `, ${why}` : ''}`;
    c.verdict = `${p === 'drive' ? 'Drive-through' : `${p} s`}: ${words}`;
    if (typeof p === 'number') this.time[c.car] += p;
    if (p === 'drive') {
      this.drive[c.car] = Math.max(0, car.crossings) + STEWARDS.driveLaps;
      r.serveDriveThrough(car);
    }
    r.emit('stewards', c.cars, `Stewards: ${p === 'drive' ? 'drive-through' : `${p} s penalty`} for ${r.name(c.car)}, ${words}`, c.event >= 0 ? c.event : undefined);
    if (++this.count[c.car] >= STEWARDS.black && !car.dnf && !car.finished) this.blackFlag(car, `${this.count[c.car]} penalties`);
  }

  /** A drive-through has been served. */
  served(c: RaceCar): void {
    this.drive[c.idx] = NaN;
  }

  private blackFlag(c: RaceCar, why: string): void {
    if (this.black[c.idx]) return;
    this.black[c.idx] = true;
    this.r.emit('stewards', [c.idx], `Black flag: ${this.r.name(c.idx)} is disqualified (${why})`);
    this.r.retire(c.idx, false, 'under the black flag');
  }
}
