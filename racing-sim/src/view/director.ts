import { FRAME_STRIDE, type Race } from '../core';
import { RaceAt } from './at';

/**
 * The auto-director (phase K): which car the Director camera shows, and why, read only from the
 * race logs (frames, orders, events, decisions, pit stops). No DOM, so it can be tested.
 *
 * It plans shots in ticks of `tick` s of race time. At each tick it looks `look` s ahead in the
 * logs (the race is computed ahead of the viewer), so it cuts to an incident `lead` s before it
 * happens and you see it happen. The plan only reaches as far as the logs allow, and a shot once
 * planned never changes: rewinding shows the same shots, and a race planned while it was being
 * computed gets the same plan as one planned after it finished.
 *
 * Choices made without the user (phase K's opening questions, to adjudicate after the sprint; see
 * docs/HANDOFF.md → "Phase K: decisions to adjudicate"):
 * - K-Q1: a battle is two cars next to each other in the running order within `battleGap` s; its
 *   score is (closeness + action) × a place weight, so a close fight for P8 beats a 0.9 s gap for
 *   the lead.
 * - K-Q2: hold a battle at least `minHold` s; from then until `longHold` s switch only for a battle
 *   scoring `switchRatio` × as much, after `longHold` s for any better one; an incident cuts in at
 *   once and holds `holdAfter` s after it.
 * - K-Q3: cut `lead` s before an incident (the race is computed ahead), not after it.
 */
export const DIRECTOR = {
  /** Planning step (s). */
  tick: 0.5,
  /** Cut this long before an incident (s). */
  lead: 3,
  /** How far ahead of a tick the plan reads the logs (s): the lead, plus time to see what came of a contact. */
  look: 6,
  /** An incident shot holds this long after the incident (s). */
  holdAfter: 6,
  /** A contact is worth a cut if something comes of it within this long (s): a spin, an off, a crash, a puncture or a case. */
  consequence: 3,
  /** Battles: within this gap (s) to start, until this gap (s) to end. */
  battleGap: 1.0,
  endGap: 1.2,
  /** A battle shot holds at least this long (s); after `longHold` s any better battle may take over. */
  minHold: 8,
  longHold: 30,
  /** Between minHold and longHold, another battle must score this many times the current one. */
  switchRatio: 1.5,
  /** Racecraft decisions and passes between the two cars this recent (s) count as action. */
  action: 10,
  /** Place weight 1 / (1 + (P − 1) / placeScale): P1 1, P7 0.5, P13 0.33. */
  placeScale: 6,
};

/** Incidents the director cuts to, by priority (a higher one takes over a lower one's shot). */
export const INCIDENT_PRIORITY = { crash: 100, finish: 90, spin: 80, contact: 70, puncture: 60, lead: 60 } as const;

export type ShotKind = 'battle' | 'incident' | 'leader';

export interface Shot {
  kind: ShotKind;
  /** From when (s); until when (s; the next shot's start, or Infinity for the last one). */
  t0: number;
  t1: number;
  /** The car the camera centres on, and the cars the shot is about (the battle cam frames them). */
  car: number;
  cars: number[];
  /** Incident: the event it cuts to (index into race.events), its priority and when the shot ends. */
  event: number;
  prio: number;
  until: number;
  /** Battle: its score when the shot started. */
  score: number;
}

export interface Battle {
  ahead: number;
  behind: number;
  /** The place fought for (the car ahead's position, 1-based). */
  pos: number;
  /** Gap of the car behind (s, by distance over its speed) and in metres. */
  gap: number;
  gapM: number;
  closeness: number;
  action: number;
  score: number;
}

/** The place weight for a battle for P`pos`. */
export const placeWeight = (pos: number) => 1 / (1 + (pos - 1) / DIRECTOR.placeScale);

/** A battle's score from its gap (s), action (0–1) and place. Zero beyond `battleGap`. */
export function battleScore(gap: number, action: number, pos: number): number {
  const closeness = Math.max(0, 1 - gap / DIRECTOR.battleGap);
  return placeWeight(pos) * (closeness + action);
}

/** First index in a time-sorted list with t > x. */
function after<T extends { t: number }>(xs: readonly T[], x: number): number {
  let lo = 0, hi = xs.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (xs[m].t <= x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export class Director {
  readonly shots: Shot[] = [];
  /** Next tick to plan. */
  private tau = 0;
  /** Next event to consider as an incident. */
  private evNext = 0;

  constructor(readonly r: Race) {}

  /** Planned up to (s): shots cover [0, plannedTo). */
  get plannedTo(): number {
    return this.tau;
  }

  /**
   * Plan up to time t, as far as the logs allow: each tick needs the race computed `look` s past it
   * (or finished). Returns how far it planned.
   */
  update(t: number): number {
    const r = this.r;
    while (this.tau <= t && this.tau <= r.t && (r.finished || r.t >= this.tau + DIRECTOR.look)) {
      this.step(this.tau);
      this.tau += DIRECTOR.tick;
    }
    return this.tau;
  }

  /** The shot at time t (null before anything is planned). */
  at(t: number): Shot | null {
    const s = this.shots;
    let lo = 0, hi = s.length - 1, best = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (s[m].t0 <= t) { best = m; lo = m + 1; } else hi = m - 1;
    }
    return best >= 0 ? s[best] : null;
  }

  private get cur(): Shot | null {
    return this.shots.length ? this.shots[this.shots.length - 1] : null;
  }

  private start(shot: Omit<Shot, 't1'>): void {
    const c = this.cur;
    if (c) c.t1 = shot.t0;
    this.shots.push({ ...shot, t1: Infinity });
  }

  private step(tau: number): void {
    const r = this.r;
    // Incidents whose cut time (lead s before) has come.
    const evs = r.events;
    while (this.evNext < evs.length && evs[this.evNext].t - DIRECTOR.lead <= tau) {
      const k = this.evNext++;
      const prio = this.incidentPrio(k);
      if (!prio) continue;
      const e = evs[k];
      const c = this.cur;
      const busy = c && c.kind === 'incident' && c.until > tau;
      if (busy && c.cars.some((x) => e.cars.includes(x))) {
        // The same incident going on: hold longer, frame the new cars too.
        c.until = Math.max(c.until, e.t + DIRECTOR.holdAfter);
        for (const x of e.cars) if (!c.cars.includes(x)) c.cars.push(x);
        if (prio > c.prio) c.prio = prio;
        continue;
      }
      if (busy && prio <= c.prio) continue;
      this.start({ kind: 'incident', t0: tau, car: e.cars[0], cars: [...e.cars], event: k, prio, until: e.t + DIRECTOR.holdAfter, score: 0 });
    }
    const c = this.cur;
    if (c && c.kind === 'incident' && c.until > tau) return;

    const at = new RaceAt(r, tau);
    // The current battle, if it goes on.
    // Within its minimum hold a battle shot only ends if a car drops out of it (out, pitting,
    // finished); a gap that opens for a moment (braking stretches it) doesn't end it.
    const age = c ? tau - c.t0 : Infinity;
    let curScore = -1;
    if (c && c.kind === 'battle') {
      const b = this.battle(at, c.cars[0], c.cars[1]);
      if (b && (b.gap <= DIRECTOR.endGap || age < DIRECTOR.minHold)) curScore = b.score;
    }
    if (curScore >= 0 && age < DIRECTOR.minHold) return;
    // A shot of the leader (or of the field coming home) holds half as long.
    if (c && c.kind === 'leader' && age < DIRECTOR.minHold / 2 && !this.battles(at).length) return;
    let best: Battle | null = null;
    for (const b of this.battles(at)) if (!best || b.score > best.score) best = b;
    const same = (b: Battle) => !!c && c.kind === 'battle' && c.cars.includes(b.ahead) && c.cars.includes(b.behind);
    if (curScore >= 0) {
      if (!best || same(best)) return;
      const need = age < DIRECTOR.longHold ? curScore * DIRECTOR.switchRatio : curScore;
      if (best.score <= need) return;
    }
    if (best && best.score > 0) {
      if (same(best)) return;
      this.start({ kind: 'battle', t0: tau, car: best.behind, cars: [best.ahead, best.behind], event: -1, prio: 0, until: tau, score: best.score });
      return;
    }
    // Nobody racing: follow the leader.
    const lead = this.leader(at);
    if (lead < 0) return;
    if (c && c.kind === 'leader' && c.car === lead) return;
    this.start({ kind: 'leader', t0: tau, car: lead, cars: [lead], event: -1, prio: 0, until: tau, score: 0 });
  }

  /** An event's incident priority (0: not worth a cut). */
  incidentPrio(k: number): number {
    const e = this.r.events[k];
    if (!e.cars.length) return 0;
    switch (e.type) {
      case 'crash': return INCIDENT_PRIORITY.crash;
      case 'spin': return INCIDENT_PRIORITY.spin;
      case 'puncture': return INCIDENT_PRIORITY.puncture;
      case 'finish': return / wins/.test(e.text) ? INCIDENT_PRIORITY.finish : 0;
      case 'pass': return /^P1 /.test(e.text) ? INCIDENT_PRIORITY.lead : 0;
      case 'contact': return this.majorContact(k) ? INCIDENT_PRIORITY.contact : 0;
      default: return 0;
    }
  }

  /** A contact something came of within `consequence` s: a spin, off, crash or puncture it caused, or a stewards' investigation. */
  private majorContact(k: number): boolean {
    const evs = this.r.events, t = evs[k].t;
    const from = new Set([k]);
    for (let j = k + 1; j < evs.length && evs[j].t <= t + DIRECTOR.consequence; j++) {
      const e = evs[j];
      if (e.cause === undefined || !from.has(e.cause)) continue;
      from.add(j);
      if (e.type === 'spin' || e.type === 'off' || e.type === 'crash' || e.type === 'puncture') return true;
      if (e.type === 'stewards' && e.text.startsWith('Under investigation')) return true;
    }
    return false;
  }

  /** The running order at time t, cars still racing (not out, finished or in the pit lane). */
  private racing(at: RaceAt): number[] {
    const r = this.r;
    const k = Math.min(r.orders.length - 1, Math.floor(at.t / r.dt + 1e-6));
    return [...r.orders[k]].filter((i) => !at.out(i) && !at.finished(i) && !at.inPit(i));
  }

  /** The leader; once the leader has finished, the first car still running (the field coming home). */
  private leader(at: RaceAt): number {
    const r = this.r;
    const k = Math.min(r.orders.length - 1, Math.floor(at.t / r.dt + 1e-6));
    const order = [...r.orders[k]].filter((i) => !at.out(i));
    return order.find((i) => !at.finished(i)) ?? order[0] ?? -1;
  }

  /** Every battle now: neighbours in the running order within `battleGap` s. */
  battles(at: RaceAt): Battle[] {
    const order = this.racing(at);
    const out: Battle[] = [];
    const r = this.r, soon = at.t + DIRECTOR.look;
    // A car about to take the flag would end the shot within seconds: leave its battle out.
    const ending = (i: number) => r.cars[i].finished && r.cars[i].finishTime <= soon;
    for (let p = 1; p < order.length; p++) {
      if (ending(order[p - 1]) || ending(order[p])) continue;
      const b = this.battle(at, order[p - 1], order[p]);
      if (b && b.gap < DIRECTOR.battleGap) out.push(b);
    }
    return out;
  }

  /** Cars a and b's battle now (either order), or null if either is out of it. */
  battle(at: RaceAt, a: number, b: number): Battle | null {
    const r = this.r;
    const k = at.k;
    const f = r.frames[k], L = r.opts.track.length;
    const k2 = Math.min(r.orders.length - 1, Math.floor(at.t / r.dt + 1e-6));
    const order = r.orders[k2];
    for (const i of [a, b]) if (at.out(i) || at.finished(i) || at.inPit(i) || f[i * FRAME_STRIDE] < 0) return null;
    const pa = order.indexOf(a), pb = order.indexOf(b);
    const [ahead, behind] = pa < pb ? [a, b] : [b, a];
    const gapM = (((f[ahead * FRAME_STRIDE] - f[behind * FRAME_STRIDE]) % L) + L) % L;
    if (gapM > L / 2) return null;
    const gap = gapM / Math.max(5, f[behind * FRAME_STRIDE + 2]);
    // Action: attacks between the two, passes between them, side by side.
    let n = 0;
    const ds = r.decisions;
    for (let j = after(ds, at.t - DIRECTOR.action); j < ds.length && ds[j].t <= at.t; j++) {
      const d = ds[j];
      if (d.role === 'attack' && ((d.car === a && d.other === b) || (d.car === b && d.other === a))) n++;
    }
    const evs = r.events;
    for (let j = after(evs, at.t - DIRECTOR.action); j < evs.length && evs[j].t <= at.t; j++) {
      const e = evs[j];
      if (e.type === 'pass' && e.cars.includes(a) && e.cars.includes(b)) n += 2;
    }
    if (gapM < 1.2 * r.size.length) n += 2;
    const action = Math.min(1, 0.5 * n);
    const pos = Math.min(pa, pb) + 1;
    const closeness = Math.max(0, 1 - gap / DIRECTOR.battleGap);
    return { ahead, behind, pos, gap, gapM, closeness, action, score: placeWeight(pos) * (closeness + action) };
  }

  /** The shot's caption at time t ("Battle for P4: Hughes 0.3 s behind Laurent"). */
  caption(shot: Shot, t: number): string {
    const r = this.r;
    // An incident cut to before it happens: who to watch, not what is about to happen.
    if (shot.kind === 'incident') return t < r.events[shot.event].t ? `Watch ${shot.cars.map((i) => r.name(i)).join(' and ')}` : r.events[shot.event].text;
    if (shot.kind === 'leader') return new RaceAt(r, t).leaderFinished ? `Coming home: ${r.name(shot.car)}` : `Leading: ${r.name(shot.car)}`;
    const b = this.battle(new RaceAt(r, t), shot.cars[0], shot.cars[1]);
    if (!b) return `${r.name(shot.cars[0])} and ${r.name(shot.cars[1])}`;
    return `Battle for P${b.pos}: ${r.name(b.behind)} ${b.gap.toFixed(1)} s behind ${r.name(b.ahead)}`;
  }
}
