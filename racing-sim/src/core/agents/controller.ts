import type { Controls } from '../race/car';
import { clamp, HIT_LEN, HIT_W, type LanePlans, type LaneSet, setHitSize } from '../race/lanes';
import { type CarModel, type Effects, NO_EFFECTS } from '../physics/model';
import type { CarState } from '../race/car';
import { exp } from '../fmath';

/** Another car as seen from one car: path distance ahead (negative = behind) and lateral gap. */
export interface Near {
  j: number;
  /** o.s − me.s, wrapped to [−L/2, L/2). */
  gap: number;
  /** o.d − me.d. */
  dd: number;
  d: number;
  v: number;
  /**
   * Driving normally: running, on the road, at RACING_SHARE or more of its own planned speed where
   * it is. Never a hazard, however slow: a car at the apex of a hairpin is going a third of the
   * speed of one still braking for it, and was taken for a wreck (the follower braked to stop for
   * it, dropped its attack and steered round it, 50 m back).
   */
  racing?: boolean;
  /** Spinning or crashing: out of control, so a hazard at any speed (it won't brake or steer with me). */
  spinning?: boolean;
  /** Its longitudinal acceleration last tick (m/s², negative braking); absent = not braking. */
  aLong?: number;
}

/** Share of its own planned speed above which a running car on the road counts as racing (Near.racing). */
export const RACING_SHARE = 0.7;
/** …or of it while queued behind another car (following it under the gap rule). */
export const QUEUE_SHARE = 0.4;

/** Lateral clearance two cars keep when side by side (centre to centre). */
export let SIDE_GAP = HIT_W + 0.6;
/** Centre-to-centre distance at which a car alongside is leaning in and squeezes a car on the road edge over it. */
export let SQUEEZE = HIT_W + 0.25;
/** How far ahead (s) the side spacing looks, for a racing line that sweeps across the road. */
export const SIDE_LOOK = 0.4;
/** Longitudinal distance within which a car counts as alongside. */
export let ALONGSIDE = HIT_LEN + 2;

/** Set the car size every size-dependent distance comes from (HIT_LEN, HIT_W and the three above). */
export function useCarSize(size: { length: number; width: number }): void {
  if (HIT_LEN === size.length && HIT_W === size.width + 0.2) return;
  setHitSize(size.length, size.width);
  SIDE_GAP = HIT_W + 0.6;
  SQUEEZE = HIT_W + 0.25;
  ALONGSIDE = HIT_LEN + 2;
}

export interface DriverView {
  st: CarState;
  d: number;
  model: CarModel;
  plans: LanePlans;
  lanes: LaneSet;
  dt: number;
  /** Traffic effects on the car now (slipstream, dirty air); clean air if absent. */
  effects?: Effects;
}

export interface TrafficDecision {
  ctl: Controls;
  /** Index of the car this one is queued behind (same lane, within the follow window), or -1. */
  following: number;
}

/**
 * Phase 3 traffic rules, which the Phase 4 race craft builds on:
 *  - lateral: aim for `wantDelta` (racing line = 0) but keep SIDE_GAP from any car alongside,
 *    staying on the side you are already on;
 *  - longitudinal: never close on a car ahead in your lane faster than you could brake to its
 *    speed before reaching it (the same-lane gap rule: you can't drive through a car).
 */
/**
 * Race craft's say in the gap rule, for the car being attacked (entrant index, -1 = none):
 *  - `tow`: closing up in its slipstream to go by. No reaction margin and TOW_ROOM nose to tail,
 *    so the attacker can carry more speed than the leader into the pull-out (the slingshot);
 *  - `commit`: pulling out to pass it. Only where the car is counts, not where it's heading, so
 *    once out of line it brakes for its own line, not the leader's.
 */
export interface GapRuleRelax {
  tow?: number;
  commit?: number;
  /**
   * The room rule: a car alongside on my inside into a corner that has earned it (see
   * `owedRoom` in racecraft.ts). I give it the corner: it counts as a car ahead in my lane (my
   * line to the apex crosses its path), so I tuck in behind it instead of turning in on it.
   */
  yieldTo?: number;
  /**
   * Exit room (phase B): a car level beside me on the outside of the corner exit. I keep
   * EXIT_MARGIN more spacing from it and look further ahead for it, instead of running out to the
   * edge on top of it.
   */
  exitRoom?: number;
  /** Extra room (m) kept to a car ahead in my lane: lap 1 (phase C), nobody sure where the car in front will brake. */
  extraRoom?: number;
}
/** Extra side spacing (m) for a car owed exit room. */
export const EXIT_MARGIN = 0.4;
/** Nose-to-tail margin (m) an attacker keeps while closing up in the tow. */
export const TOW_ROOM = 1.5;

export function trafficControls(me: DriverView, near: Near[], wantDelta: number, vPlan: number, brakeGain = 0.97, relax: GapRuleRelax = {}): TrafficDecision {
  const { st, lanes } = me;
  const lineD = lanes.lineD(st.s);
  let lo = -Infinity, hi = Infinity, loBy = -1, hiBy = -1;
  // The same limits SIDE_LOOK seconds on, with both cars holding their offsets from the racing
  // line. Out of a corner the line sweeps across the road faster than a car can steer off it, so
  // a car holding the line beside another leaned into it (and, before the gap rule ignored cars
  // alongside, braked hard to get behind it). Aim for the tighter of now and then.
  let loAim = -Infinity, hiAim = Infinity;
  const lineAhead = lanes.lineD(st.s + st.v * SIDE_LOOK);
  for (const o of near) {
    if (Math.abs(o.gap) >= ALONGSIDE || Math.abs(o.dd) < 1.2) continue;
    // Crawling in a queue, a car stopped behind me with no overlap isn't beside me. Counting it
    // held a car stopped behind a spun one: a car stopped just behind on the open side left "no
    // room" either way, and six cars queued behind the spin. (At speed a car just behind still
    // counts: ignoring it let cars cut across the nose of one a car's length back.)
    if (o.gap <= -HIT_LEN && o.v < 3 && st.v < 8) continue;
    // A car ahead that doesn't overlap me isn't beside me either: if its line crosses mine I lift
    // and tuck in behind (the gap rule), not steer away from it. Steering away put the car a
    // length behind onto the grass, out of a slow corner with half the road empty on the other
    // side (MX-5 at Laguna T13, five cars in a few seconds). A wreck or a crawling car still
    // counts: steering round it, the side spacing is what keeps me clear of it.
    if (o.gap >= HIT_LEN + 0.5 && o.racing) continue;
    // Only a car leaning in (closer than SQUEEZE) squeezes; within the spacing margin the
    // driver holds the edge and lets the other car make room.
    const by = Math.abs(o.dd) < SQUEEZE ? o.j : -1;
    // Only a car driving the road follows the line: a slow one (spun, stopped, crawling back) or
    // one in the run-off is taken where it is.
    const oS = st.s + o.gap;
    const driving = o.v >= Math.max(6, 0.5 * st.v) && lanes.within(oS, o.d);
    const oAhead = driving ? lanes.clampD(oS + o.v * SIDE_LOOK, lanes.lineD(oS + o.v * SIDE_LOOK) + o.d - lanes.lineD(oS)) : o.d;
    // Owed exit room: more spacing, and judged where both will be twice as far on as well.
    const owed = o.j === relax.exitRoom;
    const gapO = owed ? SIDE_GAP + EXIT_MARGIN : SIDE_GAP;
    const far = owed && driving ? lanes.clampD(oS + o.v * 2 * SIDE_LOOK, lanes.lineD(oS + o.v * 2 * SIDE_LOOK) + o.d - lanes.lineD(oS)) : oAhead;
    const lineFar = owed ? lanes.lineD(st.s + st.v * 2 * SIDE_LOOK) : lineAhead;
    if (o.dd > 0) {
      if (o.d - gapO - lineD < hi) { hi = o.d - gapO - lineD; hiBy = by; }
      hiAim = Math.min(hiAim, o.d - gapO - lineD, oAhead - gapO - lineAhead, far - gapO - lineFar);
    } else {
      if (o.d + gapO - lineD > lo) { lo = o.d + gapO - lineD; loBy = by; }
      loAim = Math.max(loAim, o.d + gapO - lineD, oAhead + gapO - lineAhead, far + gapO - lineFar);
    }
  }
  // Aim within the road, but side spacing wins: a car squeezed onto the grass stays there until
  // there's room to come back (steering back into a car alongside would only lean on it).
  const eLo = -lanes.limAt(st.s, -1) - lineD, eHi = lanes.limAt(st.s, 1) - lineD;
  const onRoad = clamp(wantDelta, eLo, eHi);
  // Looking ahead only tightens the aim; with no room either way it falls back to now.
  if (loAim > hiAim) { loAim = lo; hiAim = hi; }
  let deltaTarget = lo > hi ? st.delta : clamp(onRoad, Math.max(lo, Math.min(loAim, eHi)), Math.min(hi, Math.max(hiAim, eLo)));
  deltaTarget = clamp(deltaTarget, -lanes.wallAt(st.s, -1) - lineD, lanes.wallAt(st.s, 1) - lineD);
  // Squeezed: the spacing rule leaves no room on the road on that side.
  const squeezedBy = lo > hi ? -1 : hi < eLo - 1e-9 ? hiBy : lo > eHi + 1e-9 ? loBy : -1;
  const targetD = lineD + deltaTarget;

  let vTarget = vPlan;
  let following = -1;
  const look = 25 + st.v * 2.5;
  // Both cars' real straight-line braking (same model as the integrator); the follower only
  // counts on a share of its own so it keeps a margin for reaction.
  // With the grip the car has now (dirty air costs a winged car braking grip as well).
  const fx = me.effects ?? NO_EFFECTS;
  const b = brakeGain * me.model.maxBrake(st.v, 0, fx);
  // A car far slower than me (spun, stopped, crawling back on): seen from further away, and I
  // plan to stop for it with the braking I really have, which mid-corner is what the cornering
  // leaves over (Phase 5: hitting one is no longer just a bump).
  const slow = Math.max(6, 0.5 * st.v);
  const aCorner = Math.abs(st.v * st.v * lanes.kappa(st.s, st.delta));
  const bHaz = brakeGain * me.model.maxBrake(st.v, Math.min(aCorner, 0.95 * me.model.gripLimit(fx, st.v)), fx);
  for (const o of near) {
    // A car spinning at speed is a hazard too: it will stop somewhere ahead, not brake with me (Monza
    // seed 3, phase B: Hughes spun at 120 km/h and four cars ran into him; the user's ruling).
    const hazard = !o.racing && (o.v < slow || !!o.spinning);
    if (o.gap <= 0 || o.gap > (hazard ? 40 + 4 * st.v : look)) continue;
    // Alongside (overlapping lengthwise) and not touching sideways: a car beside me, not one to
    // queue behind. The side spacing and collisions deal with it. Counting it here (it was within
    // HIT_W + 0.2 across, or my target lane was) made a car level out of a corner brake at full
    // force to tuck in behind one 0.7 m ahead.
    if (!hazard && o.gap < HIT_LEN && Math.abs(o.d - me.d) >= HIT_W && o.j !== relax.yieldTo) continue;
    // A hazard is judged where I'll be when I reach it (my lane and my target lane at its s): the
    // racing line can sweep across the road on the way, so a wreck beside the line further on
    // is in my path even when it's far to the side of me now.
    const attacked = !hazard && (o.j === relax.tow || o.j === relax.commit);
    // A committed attacker counts only where the car it attacks is now, not where it's steering
    // (so it keeps its speed pulling out), but not once that car is braking: then its line to
    // where it's heading counts too. Diving at a car that braked earlier, attackers steered
    // into its path and hit it 80–160 km/h faster (Yas s2 Quinn on Murphy, s6 Nakamura on
    // Jovanovic, both lap 1; the user's phase E ruling: the attacker sees what's in front of him
    // and must be the one not to make contact).
    const brakingAhead = (o.aLong ?? 0) < -3;
    let dist = o.j === relax.commit && !hazard && !brakingAhead ? Math.abs(o.d - me.d) : Math.min(Math.abs(o.d - me.d), Math.abs(o.d - targetD));
    // A car braking ahead too (phase E): lines converge into a corner, and judged only where it
    // is beside me now, a car braking early 3 m to the side was in my path by the time I took it
    // in, 12 m back and 90 km/h faster (Yas s2 lap 1, Olsen into Garcia; rule check: rear-ends).
    if (hazard || brakingAhead) {
      const at = st.s + o.gap;
      dist = Math.min(dist, Math.abs(o.d - lanes.dOf(at, st.delta)), Math.abs(o.d - lanes.dOf(at, deltaTarget)));
    }
    // A car braking ahead that I'm only just clear of sideways is still in my way: any drift back
    // toward it under braking hits it (Monza seed 3, phase B: Jovanovic 2 m to the side of Hughes
    // kept 368 km/h to his clean-lap brake point and ran into him; the user put it mostly on him).
    const overlap = dist < HIT_W + 0.2 + ((o.aLong ?? 0) < -3 && !hazard ? BRAKING_MARGIN : 0);
    if (!overlap) continue;
    // A committed attacker pulling out of the tow keeps the speed it carries: held to the
    // defender's speed until it was clear sideways, it gave the whole tow back on the straight
    // (Monza T5: 358 down to the leader's 340 km/h 200 m before braking, the gap stuck at 10 m).
    // Only while the defender isn't braking, and only if it will be clear before it would reach
    // the defender's gearbox at the speed it is closing.
    if (o.j === relax.commit && !hazard && (o.aLong ?? 0) > -3 && Math.abs(o.d - targetD) >= HIT_W + 0.2) {
      const away = Math.sign(targetD - o.d);
      const vdMax = Math.min(3, 0.5 + 0.08 * st.v);
      const vOut = Math.max(0.3, (Math.max(0, st.vDelta * away) + vdMax) / 2);
      const clearIn = (HIT_W + 0.2 - Math.abs(o.d - me.d)) / vOut;
      const closing = st.v - o.v;
      if (closing <= 0 || clearIn < (o.gap - HIT_LEN - 0.5) / closing) continue;
    }
    const bo = me.model.maxBrake(o.v, 0);
    const room = (attacked ? o.gap - HIT_LEN - TOW_ROOM : o.gap - HIT_LEN - 1.0 - 0.03 * st.v) - (hazard ? 0 : relax.extraRoom ?? 0);
    // Behind a car that is braking, plan my braking at the speed we're both slowing to: a winged
    // car brakes far harder at 360 km/h than at the bottom of the braking zone, and planned at its
    // speed now, an F1 car 50 m behind one braking early for Yas T5 ran into it (phase D).
    // Mid-corner, the braking a follower has is what the cornering leaves over, as for a hazard
    // (phase I: planned with straight-line braking, Murphy queued 11 m behind Petrov in Yas's T5
    // hairpin and ran into him when Petrov braked hard for Olsen; rule check: rear-ends). Only
    // behind a car braking hard at hairpin speeds: applied to any braking car, or flat out through
    // a kink, it held cars back out of the tow (16 seeds: straight braking 51 → 78, rule 5 1 → 9).
    // This way rear-ends 6 → 2 of 16 seeds, the other checks unchanged.
    const turnLimited = (o.aLong ?? 0) < -8 && st.v < 40;
    let bb = hazard ? bHaz : attacked ? (turnLimited ? bHaz : b) / brakeGain : turnLimited ? Math.min(b, bHaz) : b;
    // Not an attacker (it brakes as late as it dares, by the rules for a move), and planned at the
    // middle of the speeds: at the bottom it kept every car so far back that passes halved at Yas.
    if (!hazard && !attacked && (o.aLong ?? 0) < -3) bb = Math.min(bb, brakeGain * me.model.maxBrake((st.v + o.v) / 2, 0, fx));
    // An attacker doesn't hold the tow's lower drag against its braking (that alone kept it
    // ~10 m back at speed, too far to pull out), but does count the grip dirty air costs it: a
    // winged car tucked in at 1.5 m into a 300 km/h braking zone otherwise ran into the leader.
    const ratio = attacked ? Math.min(1, me.model.maxBrake(st.v, 0, { ...fx, drag: 1 }) / bo) : bb / bo;
    // A hazard is (nearly) stopped and won't brake with me: stop for it with the braking I really
    // have all the way down, which falls with speed for a winged car (see hazardSpeed).
    let vAllowed = room > 0
      ? hazard ? hazardSpeed(me.model, fx, HAZARD_RESERVE * bHaz / Math.max(1e-6, me.model.maxBrake(st.v, 0, fx)), o.spinning ? SPIN_END * o.v : o.v, room) : Math.sqrt(o.v * o.v * ratio + 2 * bb * room)
      : Math.max(0, o.v - 2 + room);
    // Stopped behind a car that isn't moving, but heading for a clear line beside it: creep
    // forward so the car can turn out; while still in line with it, only as far as the room left.
    // Already clear of it sideways, the car can creep on even with the two partly alongside.
    const inLine = Math.abs(o.d - me.d) < HIT_W + 0.2;
    if (Math.abs(o.d - targetD) >= HIT_W + 0.2 && (o.gap > HIT_LEN || !inLine)) {
      const creep = inLine ? Math.min(1, Math.sqrt(Math.max(0, 2 * (o.gap - HIT_LEN - 0.2)))) : 3;
      vAllowed = Math.max(vAllowed, Math.min(creep, o.v + 3));
    }
    if (vAllowed < vTarget) {
      vTarget = vAllowed;
      following = o.j;
    }
  }
  return { ctl: squeezedBy >= 0 ? { vTarget, deltaTarget, squeezedBy } : { vTarget, deltaTarget }, following };
}

/** Share of the braking a driver plans a hazard stop with: the rest is kept for steering round it. */
export const HAZARD_RESERVE = 0.9;
/** Extra side clearance (m) under which a braking car ahead counts as in line with me. */
export const BRAKING_MARGIN = 0.6;
/** A spinning car scrubs speed fast: plan to reach it at this share of its speed now. */
export const SPIN_END = 0.5;

/**
 * The fastest I can be going `room` metres short of a hazard and still slow to `vEnd` by it,
 * braking with `share` of the car's straight-line braking all the way. The model's braking is
 * A + B·v² (tire grip with downforce, plus drag), so a winged car brakes far harder at speed than
 * slow: planning the whole stop at today's braking (v² = 2·b·room) left a GT3 13 m short from
 * 50 m/s, and cars ran into wrecks at 15 m/s. Exact for that model: ∫ v dv / (A + B v²) = room.
 */
export function hazardSpeed(model: CarModel, fx: Effects, share: number, vEnd: number, room: number): number {
  const A = share * model.maxBrake(0, 0, fx);
  const B = (share * model.maxBrake(10, 0, fx) - A) / 100;
  if (B < 1e-9) return Math.sqrt(vEnd * vEnd + 2 * A * room);
  return Math.sqrt(Math.max(0, ((A + B * vEnd * vEnd) * exp(2 * B * room) - A) / B));
}

/**
 * A car ahead that is much slower than me (spun, stopped, crawling back from the run-off, or
 * retired on the road) is something to steer round, not to queue behind: pick the side of it
 * with room, nearest where I wanted to be. Returns the wanted offset (unchanged if there is no
 * such car or no room either side, in which case the gap rule brakes behind it). Rule 6: the
 * same side-spacing and gap rules then do the rest.
 */
export function avoidSlowCar(me: DriverView, near: Near[], wantDelta: number): { delta: number; hazard: number } {
  const { st, lanes } = me;
  const look = 30 + st.v * 3;
  // The nearest slow car ahead in my path, else the nearest one close beside it. In a pile-up
  // two wrecks can sit side by side: steering round the nearer one when it's the other that
  // blocks my lane would send me across behind the first. (One already alongside me isn't in my
  // path going forward, wherever my lane runs: the side spacing keeps me off it.)
  let haz: Near | null = null, hazIn: Near | null = null;
  for (const o of near) {
    if (o.gap <= -HIT_LEN || o.gap > look) continue;
    if (o.v > Math.max(6, 0.5 * st.v) || o.racing) continue;
    // In my way now, or where my lane (or the one I want) will be when I get there.
    const at = st.s + Math.max(0, o.gap);
    const dd = Math.min(Math.abs(o.dd), Math.abs(o.d - lanes.dOf(at, st.delta)), Math.abs(o.d - lanes.dOf(at, wantDelta)));
    if (dd > SIDE_GAP + 1) continue;
    if (!haz || o.gap < haz.gap) haz = o;
    // In my path: for a car partly alongside, only where it is beside me now counts.
    const inPath = (o.gap >= HIT_LEN ? dd : Math.abs(o.dd)) < HIT_W + 0.2;
    if (o.gap > 0 && inPath && (!hazIn || o.gap < hazIn.gap)) hazIn = o;
  }
  haz = hazIn ?? haz;
  if (!haz) return { delta: wantDelta, hazard: -1 };
  // Offsets are relative to the racing line at the hazard (where the clearance matters).
  const lineAt = lanes.lineD(st.s + Math.max(0, haz.gap));
  const want = lineAt + wantDelta;
  // Either side of the hazard. If both are shut, either side of any other slow car lying beside
  // it: two wrecks side by side block one side of each other, and the way through is past both
  // (only trying the nearer one's sides left a queue stopped behind them for good).
  const slowCar = (o: Near) => o.v < Math.max(6, 0.5 * st.v) && !o.racing;
  const sides = (o: Near) => [o.d + SIDE_GAP + 0.4, o.d - SIDE_GAP - 0.4];
  let best = pickSide(sides(haz));
  if (Number.isNaN(best)) {
    const others = near.filter((o) => o !== haz && slowCar(o) && o.gap > haz!.gap - HIT_LEN && o.gap < haz!.gap + 15);
    best = pickSide(others.flatMap(sides));
  }
  if (Number.isNaN(best)) return { delta: wantDelta, hazard: haz.j };
  return { delta: best - lineAt, hazard: haz.j };

  function pickSide(cands: number[]): number {
    let best = NaN;
    for (const d of cands) {
      if (!lanes.within(st.s + Math.max(0, haz!.gap), d)) continue;
      // Another slow car (or a car alongside) blocking that side? A slow car only blocks it if it
      // reaches up beside or ahead of me: one wholly behind (another wreck I've already passed)
      // isn't in the way going forward.
      const blocked = near.some((o) => o !== haz && o.gap < haz!.gap + 15 && Math.abs(o.d - d) < HIT_W + 0.3 &&
        (o.v < Math.max(6, 0.5 * st.v) && !o.racing ? o.gap > -HIT_LEN : Math.abs(o.gap) < ALONGSIDE));
      if (blocked) continue;
      if (Number.isNaN(best) || Math.abs(d - want) < Math.abs(best - want)) best = d;
    }
    return best;
  }
}
