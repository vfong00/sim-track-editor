/**
 * A batch's seeds spread over worker threads (Node only). Each race depends only on its options,
 * so the results are the same as one after another (`runBatch`); they come back in seed order.
 * Each worker builds the scenario's track and lanes once and runs its share of the seeds.
 */
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { buildTrack, runOne, scenarioLanes, scenarioRaceOptions, summarize, type BatchSummary, type RunResult, type Scenario } from '../core';
import { decodeGrayPngBytes } from './png-node';

interface Job { scenario: Scenario; image?: string; seeds: number[] }
type Msg = { k: number; r: RunResult };

/** Worker threads to use for `runs` races: one per core but one, at most one per race. */
/** Worker threads: one per core but one, or RACING_SIM_JOBS (keeps the machine usable while batches run). */
export const maxJobs = () => Number(process.env.RACING_SIM_JOBS) || availableParallelism() - 1;
export const defaultJobs = (runs: number) => Math.max(1, Math.min(runs, maxJobs()));

function trackOf(s: Scenario, image?: string) {
  const png = image?.startsWith('data:image/png;base64,') ? decodeGrayPngBytes(Buffer.from(image.slice(22), 'base64')) : undefined;
  const track = buildTrack(s.track, png);
  return { track, lanes: scenarioLanes(s, track) };
}

/**
 * Run `scenario` once per seed on `jobs` threads; `entry` is the module that calls
 * `workerMain()` at load (the CLI). `onRun` reports progress as races finish (in finishing order).
 */
export function runBatchParallel(entry: string, scenario: Scenario, image: string | undefined, seeds: number[], jobs: number, onRun?: (done: number, r: RunResult) => void): Promise<{ sum: BatchSummary; results: RunResult[] }> {
  const t0 = Date.now();
  const results: RunResult[] = new Array(seeds.length);
  let done = 0;
  const parts = Array.from({ length: Math.min(jobs, seeds.length) }, (_, w) => seeds.map((_, k) => k).filter((k) => k % jobs === w));
  return Promise.all(parts.map((ks) => new Promise<void>((resolve, reject) => {
    const job: Job & { ks: number[] } = { scenario, image, seeds: ks.map((k) => seeds[k]), ks };
    const w = new Worker(fileURLToPath(entry), { workerData: { __batchJob: job } });
    w.on('message', ({ k, r }: Msg) => { results[k] = r; onRun?.(++done, r); });
    w.on('error', reject);
    w.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`batch worker exited ${code}`))));
  }))).then(() => ({ sum: summarize(results, Date.now() - t0), results }));
}

/** In a batch worker: run its seeds and post each result. Returns false on the main thread. */
export function workerMain(): boolean {
  if (isMainThread || !workerData?.__batchJob) return false;
  const job = workerData.__batchJob as Job & { ks: number[] };
  const { track, lanes } = trackOf(job.scenario, job.image);
  job.seeds.forEach((seed, i) => {
    const r = runOne(scenarioRaceOptions({ ...job.scenario, seed }, track, lanes));
    parentPort!.postMessage({ k: job.ks[i], r } satisfies Msg);
  });
  return true;
}
