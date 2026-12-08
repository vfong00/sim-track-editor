import type { Penalty, Race, StewardCase } from '../core';

/**
 * "You be the steward" (phase K): the stewards' cases as a game, read only from the race logs.
 * No DOM, so it can be tested.
 *
 * Choices made without the user (phase K's opening questions, to adjudicate after the sprint; see
 * docs/HANDOFF.md → "Phase K: decisions to adjudicate"):
 * - K-Q4: a call is no further action, or a penalty on the ladder (warning, 5 s, 10 s,
 *   drive-through) for one of the cars involved. Out of 100: the stewards' call exactly 100; the
 *   right car, `STEP` off for each rung away; the wrong car 0; no further action against a
 *   penalty (or the other way round) by the penalty's size alone.
 * - K-Q5: every case with a driver under investigation, light touches included; cases within
 *   `GROUP` s of each other are one replay, judged one after the other. A racing incident (nobody
 *   under investigation) isn't in the game: it is only kept if something came of it, which the
 *   stewards know 30 s later, so it can't be scheduled from the logs before it happens.
 */
export const STEWARD_GAME = {
  /** Replay from this long before the (first) case (s) to this long after the (last) one. */
  pre: 6,
  post: 3,
  /** Replay speed. */
  speed: 0.5,
  /** Cases this close together (s) are one replay. */
  group: 2,
};

/** The ladder: no further action, a warning, 5 s, 10 s, a drive-through (or the 20 s that stands in for one). */
export const RUNGS = ['No further action', 'Warning', '5 s', '10 s', 'Drive-through'] as const;
/** Points off for each rung away from the stewards' call. */
export const STEP = 35;

/** A penalty's rung on the ladder. */
export function rung(p: Penalty): number {
  if (p === 0) return 0;
  if (p === 'warning') return 1;
  if (p === 5) return 2;
  if (p === 10) return 3;
  return 4; // 20 s or a drive-through
}

/** The player's call: no further action (rung 0, car −1), or a rung for one car. */
export interface Call {
  car: number;
  rung: number;
}

/** A call's score out of 100 against the stewards' verdict (their car and penalty). */
export function scoreCall(call: Call, verdict: { car: number; penalty: Penalty }): number {
  const v = rung(verdict.penalty);
  if (v === 0 || call.rung === 0) return Math.max(0, 100 - STEP * Math.abs(call.rung - v));
  if (call.car !== verdict.car) return 0;
  return Math.max(0, 100 - STEP * Math.abs(call.rung - v));
}

/** A call in words ("5 s for Walsh", "No further action"). */
export function callText(call: Call, name: (i: number) => string): string {
  if (call.rung === 0) return RUNGS[0];
  return `${RUNGS[call.rung]} for ${name(call.car)}`;
}

/** The stewards' own call on a case. */
export const verdictCall = (c: StewardCase): Call => (rung(c.penalty) === 0 ? { car: -1, rung: 0 } : { car: c.car, rung: rung(c.penalty) });

export interface GameCase {
  /** Index into race.stewards.cases. */
  idx: number;
  /** The "Under investigation" event (index into race.events): the case is known from it. */
  event: number;
  t: number;
  /** The cars involved, in entrant order (not the stewards' order, which puts the car under investigation first). */
  cars: number[];
}

/** One replay: one case, or several close together. */
export interface CaseGroup {
  cases: GameCase[];
  /** Replay from (s) and pause at (s). */
  from: number;
  to: number;
}

/**
 * The game's cases known from the logs up to time `upTo` (the race's computed time): each opened
 * with a driver under investigation, grouped.
 */
export function gameCases(r: Race, upTo = r.t): CaseGroup[] {
  const S = r.stewards;
  if (!S) return [];
  const cases: GameCase[] = [];
  const evs = r.events;
  for (let k = 0; k < evs.length && evs[k].t <= upTo; k++) {
    const e = evs[k];
    if (e.type !== 'stewards' || !e.text.startsWith('Under investigation')) continue;
    const idx = S.cases.findIndex((c) => c.t === e.t && c.car === e.cars[0] && (e.cause === undefined || c.event === e.cause));
    if (idx < 0) continue;
    cases.push({ idx, event: k, t: e.t, cars: [...new Set(S.cases[idx].cars)].sort((a, b) => a - b) });
  }
  const groups: CaseGroup[] = [];
  for (const c of cases) {
    const g = groups[groups.length - 1];
    if (g && c.t - g.cases[g.cases.length - 1].t <= STEWARD_GAME.group) {
      g.cases.push(c);
      g.to = c.t + STEWARD_GAME.post;
    } else groups.push({ cases: [c], from: Math.max(0, c.t - STEWARD_GAME.pre), to: c.t + STEWARD_GAME.post });
  }
  return groups;
}

/** The running score: points, the most there were, exact calls, cases judged. */
export interface Tally {
  points: number;
  max: number;
  exact: number;
  judged: number;
}

export function tally(scores: number[]): Tally {
  return { points: scores.reduce((a, b) => a + b, 0), max: 100 * scores.length, exact: scores.filter((x) => x === 100).length, judged: scores.length };
}

export const tallyText = (t: Tally) => (t.judged ? `${t.points} / ${t.max} · ${t.exact} of ${t.judged} exact` : 'No cases judged yet');
