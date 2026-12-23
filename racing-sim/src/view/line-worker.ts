/** Solves racing lines off the page's main thread (src/view/lines.ts): one track, then a job at a time. */
import { buildTrack, type LineJob, type PhysicsParams, type Scenario, solveLineJob, type Track } from '../core';
import { useLineStore } from '../core/track/linecache';

export interface LineSetup { track: Scenario['track']; image?: ImageData; physics?: Partial<PhysicsParams> }
export type LineRequest = { setup: LineSetup } | { job: LineJob };
/** The lines a job solved, by line-store key. */
export type SolvedLines = [string, Float64Array][];

let track: Track | null = null;
let physics: Partial<PhysicsParams> | undefined;
let solved: SolvedLines = [];
// The geometric line also comes up on the way to the others: `kept` hands it over again when it is the job.
const kept: SolvedLines = [];
useLineStore({
  get: () => undefined,
  set(key, d) { solved.push([key, d]); if (key.startsWith('geo-')) kept.push([key, d]); },
});

onmessage = (e: MessageEvent<LineRequest>) => {
  const m = e.data;
  if ('setup' in m) {
    track = buildTrack(m.setup.track, m.setup.image);
    physics = m.setup.physics;
    return;
  }
  solved = [];
  solveLineJob(track!, m.job, physics);
  postMessage(m.job.car ? solved.filter(([k]) => !k.startsWith('geo-')) : kept);
};
