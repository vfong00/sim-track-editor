/**
 * Racing lines for the viewer. Solving one takes about a second, and a wet race with ten teams asks
 * for thirty, ten at a time in the middle of a step: on the page's own thread that froze it for ten
 * seconds and more. So before a race is built, every line it can ask for (`lineJobs`) is read from
 * the browser's database, or solved in workers and saved there. If either fails, the race still
 * runs, solving its lines as it goes.
 */
import version from 'virtual:line-code';
import { type LineJob, lineJobKey, lineJobs, type Scenario, type Track } from '../core';
import { geometryKey, useLineStore } from '../core/track/linecache';
import type { LineRequest, SolvedLines } from './line-worker';

/** Lines at hand, by line-store key: where the race looks for them. */
const lines = new Map<string, Float64Array>();
useLineStore({ get: (key, n) => { const d = lines.get(key); return d?.length === n ? d : undefined; }, set: (key, d) => { lines.set(key, d); } });

/** Workers at once: half the machine's threads at most, so it stays usable. */
const WORKERS = Math.max(1, Math.min(6, Math.floor((navigator.hardwareConcurrency || 4) / 2)));

/** Put every line the scenario's race can ask for at hand. `stale` true gives up (another scenario was picked). */
export async function prepareLines(s: Scenario, track: Track, image: ImageData | undefined, stale: () => boolean, progress: (done: number, of: number) => void): Promise<void> {
  const base = `${version}/${geometryKey(track)}/`;
  const jobs = lineJobs(s), id = (j: LineJob) => base + lineJobKey(j);
  const saved = await readLines(jobs.map(id));
  const todo = jobs.filter((_, i) => {
    for (const [key, d] of saved[i] ?? []) lines.set(key, d);
    return !saved[i];
  });
  if (!todo.length || stale()) return;
  let next = 0, done = 0;
  progress(0, todo.length);
  const work = () => new Promise<void>((resolve) => {
    const w = new Worker(new URL('./line-worker.ts', import.meta.url), { type: 'module' });
    const send = (m: LineRequest) => w.postMessage(m);
    const end = () => { w.terminate(); clearInterval(watch); resolve(); };
    // A newer scenario stops the work at once, not at the end of a line.
    const watch = setInterval(() => { if (stale()) end(); }, 100);
    let job: LineJob | undefined;
    const take = () => { job = stale() ? undefined : todo[next++]; if (job) send({ job }); else end(); };
    w.onmessage = (e: MessageEvent<SolvedLines>) => {
      for (const [key, d] of e.data) lines.set(key, d);
      void saveLines(id(job!), e.data);
      if (!stale()) progress(++done, todo.length);
      take();
    };
    w.onerror = (e) => { console.warn('[racing-sim] line worker failed; the race will solve its own lines:', e.message); end(); };
    send({ setup: { track: s.track, image, physics: s.physics } });
    take();
  });
  await Promise.all(Array.from({ length: Math.min(WORKERS, todo.length) }, work));
}

// ---- the browser's database ----------------------------------------------------------------

interface Saved { id: string; at: number; lines: SolvedLines }
/** Lines kept, newest first (a line is 25–150 kB). */
const KEEP = 400;
const DAY = 24 * 3600e3;

const settle = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  return (db ??= (async () => {
    const r = indexedDB.open('racing-sim-lines', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('lines', { keyPath: 'id' }).createIndex('at', 'at');
    const d = await settle(r);
    void tidy(d).catch(() => {});
    return d;
  })());
}

/** Drop lines past KEEP, and those of other versions of the solver once a day old. */
async function tidy(d: IDBDatabase): Promise<void> {
  const st = d.transaction('lines', 'readwrite').objectStore('lines');
  let n = 0;
  const r = st.index('at').openKeyCursor(null, 'prev');
  r.onsuccess = () => {
    const c = r.result;
    if (!c) return;
    const other = !String(c.primaryKey).startsWith(`${version}/`);
    if (++n > KEEP || (other && (c.key as number) < Date.now() - DAY)) st.delete(c.primaryKey);
    c.continue();
  };
}

async function readLines(ids: string[]): Promise<(SolvedLines | undefined)[]> {
  try {
    const st = (await open()).transaction('lines').objectStore('lines');
    return (await Promise.all(ids.map((id) => settle<Saved | undefined>(st.get(id))))).map((x) => x?.lines);
  } catch { return []; }
}

async function saveLines(id: string, solved: SolvedLines): Promise<void> {
  try {
    await settle((await open()).transaction('lines', 'readwrite').objectStore('lines').put({ id, at: Date.now(), lines: solved } satisfies Saved));
  } catch { /* private window or full disk: solved again next time */ }
}
