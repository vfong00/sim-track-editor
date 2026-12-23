import type { CarSpec, PhysicsParams } from '../physics/model';
import { DEFAULT_PHYSICS } from '../physics/model';
import { fastLanes, geometricLine, lineShape } from '../race/lanes';
import { LEVELS } from '../race/weather';
import { wetOffsets } from '../race/wetline';
import type { Track } from '../track/track';
import { carSpecs, lineCar } from './build';
import type { Scenario } from './schema';

/** One racing line to solve: a car's at a line level (LEVELS; 0 = dry) and track grip, or with no car the geometric line. */
export interface LineJob { car: CarSpec | null; level: number; grip: number }

/**
 * Every racing line a race of this scenario can ask for, each once, so they can be solved before it
 * starts (the viewer does, in workers). Dry lines are per class (`lineCar`), wet ones per car, as
 * the race asks for them; with weather, every wet level is listed, reached or not.
 */
export function lineJobs(s: Scenario): LineJob[] {
  const used = new Set((s.drivers ?? []).map((d) => d.car));
  if (s.field) used.add(s.field.car);
  const jobs = new Map<string, LineJob>([['geo', { car: null, level: 0, grip: 1 }]]);
  const add = (car: CarSpec, level: number, grip: number) => {
    const j = { car, level, grip }, key = lineJobKey(j);
    if (!jobs.has(key)) jobs.set(key, j);
  };
  const cars = [...carSpecs(s).values()].filter((c) => used.has(c.id));
  const start = s.physics?.gripLevel ?? DEFAULT_PHYSICS.gripLevel;
  for (const c of cars) add(lineCar(c), 0, start);
  // A scripted grip change moves the grip later wet lines are solved at.
  const grips = [start, ...(s.events ?? []).flatMap((e) => (e.type === 'grip' ? [e.value] : []))];
  if (s.weather) for (const g of grips) for (let lv = 1; lv < LEVELS.ref.length; lv++) for (const c of cars) add(c, lv, g);
  return [...jobs.values()];
}

/** What tells one job's line from another's on the same track and physics. */
export const lineJobKey = (j: LineJob): string => (j.car ? JSON.stringify([lineShape(j.car), j.level, j.grip]) : 'geo');

/** Solve a job's line, which leaves it in the line store (`useLineStore`). */
export function solveLineJob(track: Track, j: LineJob, physics: Partial<PhysicsParams> = {}): void {
  if (!j.car) geometricLine(track);
  else if (j.level === 0) fastLanes(track, j.car, physics); // dry lines are only solved at the starting grip
  else wetOffsets(track, j.car, { ...DEFAULT_PHYSICS, ...physics, gripLevel: j.grip }, j.level);
}
