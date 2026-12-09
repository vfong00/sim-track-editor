/**
 * Scan races for moments worth a marshal's look (the sprint loop's watch and adjudication lists),
 * read from the race log only: events, frames and orders.
 *
 *   npx tsx scripts/scan.ts [scenario ...] [--seeds 1-4] [--laps N] [--kinds a,b] [--top N] [--json]
 *
 * Scenarios are names in scenarios/ (default: the sprint's watch set); --laps overrides the race
 * length (long races for strategy). Each race runs in its own process, side by side. Kinds:
 *   lead     lead changes: three or more within two minutes, or one on the last lap
 *   abreast  three or more cars overlapped side by side (centres within a car length)
 *   pileup   three or more contacts, spins or crashes within 5 s at one corner
 *   squeeze  a contact where the sim blamed a squeeze (or a car ran out of room)
 *   swapback a pass undone within 30 s by the same car
 *   spin     a spin or crash after contact or a mistake
 *   puncture a puncture (phase E2), and whether the car retired or pushed on
 * Moments are ranked by a rough score (more cars, more incidents, later in the race = higher).
 */
import { execSync, spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readFileSync } from 'node:fs';
import { buildTrack, FRAME_STRIDE, parseScenario, Race, scenarioLanes, scenarioRaceOptions, STATUS } from '../src/core';
import { decodeDataUrl } from '../src/cli/png-node';
import { installLineStore } from '../src/cli/line-store';

installLineStore(import.meta.url, '../src/core');

export const WATCH_SET = ['f1-constructors-monza', 'f1-constructors-yas', 'gt3-laguna-seca', 'mx5-cup-laguna-seca', 'safety-car-yas'];
const KINDS = ['lead', 'abreast', 'pileup', 'squeeze', 'swapback', 'spin', 'puncture'] as const;
type Kind = (typeof KINDS)[number];

export interface Moment {
  scenario: string;
  seed: number;
  kind: Kind;
  /** Race clock, s: start and end of the moment. */
  t0: number;
  t1: number;
  lap: number;
  corner: string;
  cars: string[];
  text: string;
  score: number;
}

/** Load a scenario from scenarios/ and run it once (shared with scripts/decisions.ts). */
export function runScenario(name: string, seed: number, laps?: number): Race {
  const file = name.endsWith('.json') ? name : `scenarios/${name}.json`;
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const res = parseScenario(data);
  if (!res.ok) throw new Error(`${name}: invalid scenario`);
  const s = res.scenario;
  if (laps) s.race = { ...s.race, laps };
  const png = data.track?.type === 'png' && data.track.image ? decodeDataUrl(data.track.image) : undefined;
  const track = buildTrack(s.track, png);
  return new Race(scenarioRaceOptions({ ...s, seed }, track, scenarioLanes(s, track))).run();
}

export const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** The build: last commit and whether racing-sim has uncommitted changes (the viewer shows the same). */
export function buildId(): string {
  try {
    const hash = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = execSync('git status --porcelain -- .', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return hash + (dirty ? ' +changes' : '');
  } catch { return 'unknown build'; }
}

function scan(name: string, seed: number, laps?: number): Moment[] {
  const r = runScenario(name, seed, laps);
  const out: Moment[] = [];
  const nm = (i: number) => r.name(i);
  const lastLap = r.laps;
  const add = (m: Omit<Moment, 'scenario' | 'seed'>) => out.push({ scenario: name, seed, ...m });
  const lateness = (lap: number) => 1 + 0.5 * (lap / lastLap);

  // Lead changes.
  const leads = r.events.filter((e) => e.type === 'pass' && /^P1 /.test(e.text));
  for (let k = 0; k < leads.length; ) {
    let j = k;
    while (j + 1 < leads.length && leads[j + 1].t - leads[j].t <= 120) j++;
    const run = leads.slice(k, j + 1);
    const onLast = run.filter((e) => e.lap >= lastLap);
    if (run.length >= 3 || onLast.length) {
      const cars = [...new Set(run.flatMap((e) => e.cars))].map(nm);
      add({ kind: 'lead', t0: run[0].t, t1: run[run.length - 1].t, lap: run[0].lap, corner: '', cars,
        text: `${run.length} lead change${run.length > 1 ? 's' : ''}${onLast.length ? ` (${onLast.length} on the last lap)` : ''}: ${run.map((e) => `${clock(e.t)} ${e.text}`).join('; ')}`,
        score: (run.length + 2 * onLast.length) * lateness(run[run.length - 1].lap) });
    }
    k = j + 1;
  }

  // Side by side: three or more cars overlapped (centres within a car length along the track).
  const n = r.cars.length, L = r.track.length, every = Math.max(1, Math.round(0.1 / r.dt));
  let open: { t0: number; t1: number; max: number; cars: Set<number>; s: number; at: number[] } | null = null;
  const close = () => {
    if (open && open.t1 - open.t0 >= 0.3) {
      const lap = leaderLap(r, open.t0);
      add({ kind: 'abreast', t0: open.t0, t1: open.t1, lap, corner: r.cornerName(open.s), cars: open.at.map(nm),
        text: `${open.max} abreast (${open.at.map(nm).join(', ')})${open.cars.size > open.max ? `, ${open.cars.size} cars involved` : ''}`,
        score: (open.max - 1.5) * 2 * lateness(lap) });
    }
    open = null;
  };
  for (let k = 0; k < r.frames.length; k += every) {
    const f = r.frames[k], t = k * r.dt;
    let best: number[] = [];
    for (let i = 0; i < n; i++) {
      if (f[i * FRAME_STRIDE + 4] >= STATUS.spin || f[i * FRAME_STRIDE] < 0) continue; // spun, or in the pit lane (phase G)
      const group = [i];
      for (let j = 0; j < n; j++) {
        if (j === i || f[j * FRAME_STRIDE + 4] >= STATUS.spin || f[j * FRAME_STRIDE] < 0) continue;
        let ds = f[j * FRAME_STRIDE] - f[i * FRAME_STRIDE];
        if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L;
        // j overlaps i, and every car already in the group.
        if (Math.abs(ds) < 5 && group.every((g) => g === i || Math.abs(f[g * FRAME_STRIDE + 1] - f[j * FRAME_STRIDE + 1]) > 1.5)) {
          const fits = group.every((g) => { let d = f[j * FRAME_STRIDE] - f[g * FRAME_STRIDE]; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; return Math.abs(d) < 5; });
          if (fits) group.push(j);
        }
      }
      if (group.length > best.length) best = group;
    }
    if (best.length >= 3) {
      if (!open || t - open.t1 > 0.5) { close(); open = { t0: t, t1: t, max: 0, cars: new Set(), s: f[best[0] * FRAME_STRIDE], at: best }; }
      open.t1 = t;
      best.forEach((i) => open!.cars.add(i));
      if (best.length > open.max) { open.max = best.length; open.at = best; open.s = f[best[0] * FRAME_STRIDE]; }
    } else if (open && t - open.t1 > 0.5) close();
  }
  close();

  // Pile-ups: incidents chained within 5 s at the same corner.
  const inc = r.events.filter((e) => e.type === 'contact' || e.type === 'spin' || e.type === 'crash');
  const where = (e: (typeof inc)[number]) => / (?:at|into|out of) (T\d+\w*)/.exec(e.text)?.[1] ?? '';
  const used = new Set<number>();
  for (let k = 0; k < inc.length; k++) {
    if (used.has(k)) continue;
    const run = [k];
    const cars = new Set(inc[k].cars);
    for (let j = k + 1; j < inc.length && inc[j].t - inc[run[run.length - 1]].t <= 5; j++) {
      if (inc[j].cars.some((c) => cars.has(c)) || (where(inc[j]) && where(inc[j]) === where(inc[k]))) { run.push(j); inc[j].cars.forEach((c) => cars.add(c)); }
    }
    // Its tail can't start a pile-up of its own (it would be part of this one).
    run.forEach((j) => used.add(j));
    if (run.length >= 3) {
      const ev = run.map((j) => inc[j]);
      const crashes = ev.filter((e) => e.type === 'crash').length;
      add({ kind: 'pileup', t0: ev[0].t, t1: ev[ev.length - 1].t, lap: ev[0].lap, corner: where(ev.find(where) ?? ev[0]), cars: [...cars].map(nm),
        text: `${ev.length} incidents, ${cars.size} cars${crashes ? `, ${crashes} crashed out` : ''}: ${ev.map((e) => e.text).join('; ')}`,
        score: (ev.length + 2 * crashes) * lateness(ev[0].lap) });
    }
  }

  // Squeezes and spins after something.
  for (const e of r.events) {
    if (e.type === 'contact' && /squeezes|runs out of room/.test(e.text)) {
      add({ kind: 'squeeze', t0: e.t, t1: e.t, lap: e.lap, corner: where(e), cars: e.cars.map(nm),
        text: `${e.text}${e.blame !== undefined ? ` (blame: ${nm(e.blame)})` : ''}`, score: 2 * lateness(e.lap) });
    }
    if ((e.type === 'spin' || e.type === 'crash') && e.cause !== undefined) {
      const c = r.events[e.cause];
      add({ kind: 'spin', t0: c.t, t1: e.t, lap: e.lap, corner: where(e), cars: [...new Set([...c.cars, ...e.cars])].map(nm),
        text: `${c.text} → ${e.text}`, score: (e.type === 'crash' ? 3 : 1.5) * lateness(e.lap) });
    }
  }

  // Punctures.
  for (const e of r.events.filter((x) => x.type === 'puncture')) {
    const pos = r.orders[Math.min(r.orders.length - 1, Math.floor(e.t / r.dt))].indexOf(e.cars[0]) + 1;
    add({ kind: 'puncture', t0: e.t, t1: e.t, lap: e.lap, corner: where(e), cars: e.cars.map(nm), text: `P${pos} ${e.text}`, score: 3 * lateness(e.lap) });
  }

  // Swap-backs: B passes A, then A passes B back within 30 s.
  const passes = r.events.filter((e) => e.type === 'pass' && !/ after /.test(e.text));
  for (let k = 0; k < passes.length; k++) {
    const [a, b] = passes[k].cars;
    const back = passes.find((p, j) => j > k && p.t - passes[k].t <= 30 && p.cars[0] === b && p.cars[1] === a);
    if (back) add({ kind: 'swapback', t0: passes[k].t, t1: back.t, lap: passes[k].lap, corner: '', cars: [nm(a), nm(b)],
      text: `${passes[k].text}, then ${back.text} (${(back.t - passes[k].t).toFixed(1)} s later)`, score: 1.5 * lateness(passes[k].lap) });
  }
  return out;
}

/** The leader's lap at time t (from the orders log and crossing times). */
function leaderLap(r: Race, t: number): number {
  const k = Math.min(r.orders.length - 1, Math.floor(t / r.dt));
  const ct = r.cars[r.orders[k][0]].crossTimes;
  let n = 0;
  while (n < ct.length && ct[n] <= t) n++;
  return Math.max(1, n);
}

function parseSeeds(x: string): number[] {
  return x.split(',').flatMap((p) => { const [a, b] = p.split('-').map(Number); return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a]; });
}

function child(name: string, seed: number, laps?: number): Promise<Moment[]> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [...process.execArgv, process.argv[1], '--one', name, String(seed), String(laps ?? 0)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    p.stdout.on('data', (d) => (text += d));
    p.on('exit', (code) => (code === 0 ? resolve(JSON.parse(text)) : reject(new Error(`${name} seed ${seed} exited ${code}`))));
  });
}

async function main(args: string[]) {
  const opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
  const valued = new Set(['--seeds', '--laps', '--kinds', '--top']);
  const names = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
  const scenarios = names.length ? names : WATCH_SET;
  const seeds = parseSeeds(opt('seeds') ?? '1-4');
  const laps = opt('laps') ? Number(opt('laps')) : undefined;
  const kinds = new Set((opt('kinds') ?? KINDS.join(',')).split(','));
  const top = Number(opt('top') ?? 8);
  const jobs = scenarios.flatMap((s) => seeds.map((seed) => ({ s, seed })));
  const width = Math.max(1, Number(process.env.RACING_SIM_JOBS) || availableParallelism() - 1);
  const results: Moment[][] = new Array(jobs.length);
  const t0 = Date.now();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, async () => {
    while (next < jobs.length) { const k = next++; results[k] = await child(jobs[k].s, jobs[k].seed, laps); }
  }));
  const all = results.flat().filter((m) => kinds.has(m.kind));
  if (args.includes('--json')) { process.stdout.write(JSON.stringify(all, null, 1) + '\n'); return; }
  console.log(`Build ${buildId()} · ${jobs.length} races in ${((Date.now() - t0) / 1000).toFixed(0)} s · seeds ${seeds.join(',')}${laps ? ` · ${laps} laps` : ''}`);
  for (const s of scenarios) {
    const ms = all.filter((m) => m.scenario === s);
    const count = KINDS.filter((k) => kinds.has(k)).map((k) => `${k} ${ms.filter((m) => m.kind === k).length}`).join(', ');
    console.log(`\n== ${s} (${count})`);
    for (const m of ms.sort((a, b) => b.score - a.score).slice(0, top)) {
      const span = m.t1 > m.t0 + 0.05 ? `${clock(m.t0)}–${clock(m.t1)}` : clock(m.t0);
      console.log(`  s${m.seed} ${span} lap ${m.lap}${m.corner ? ` ${m.corner}` : ''} [${m.kind}] ${m.text}`);
    }
  }
}

const argv = process.argv.slice(2);
if (argv[0] === '--one') process.stdout.write(JSON.stringify(scan(argv[1], Number(argv[2]), Number(argv[3]) || undefined)));
else if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/scan.ts')) await main(argv);
