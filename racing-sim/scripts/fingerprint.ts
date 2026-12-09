/**
 * Race fingerprints: a hash of everything a race records (frames, orders, events, decisions,
 * logs) for a fixed set of scenarios and seeds. A change that should only make the sim faster
 * must leave every fingerprint as it was.
 *
 *   npx tsx scripts/fingerprint.ts --save [file]    record (default ./fingerprints.json)
 *   npx tsx scripts/fingerprint.ts --check <file>   compare against a saved set; exit 1 on any difference
 *   npx tsx scripts/fingerprint.ts --one <scenario> internal: one scenario, prints JSON
 *
 * Each scenario runs in its own process (in parallel); its seeds run one after another in that
 * process, sharing the track and lanes as `batch` does, so plan caches are exercised too.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { buildTrack, parseScenario, Race, scenarioLanes, scenarioRaceOptions } from '../src/core';
import { decodeDataUrl } from '../src/cli/png-node';
import { installLineStore } from '../src/cli/line-store';

// The line store is on unless RACING_SIM_LINE_STORE=off: check both ways after touching it.
installLineStore(import.meta.url, '../src/core');

const SCENARIOS = [
  'f1-constructors-monza', 'f1-constructors-yas', 'gt3-laguna-seca', 'tests/fixtures/scenarios/gt3-laguna-seca-rolling',
  'mx5-cup-laguna-seca', 'safety-car-yas', 'tests/fixtures/scenarios/multiclass-silverstone',
  'tests/fixtures/scenarios/drying-silverstone', 'f1-constructors-silverstone-wet', 'mx5-cup-laguna-seca-wet', 'f1-constructors-silverstone-storm',
];
const SEEDS = [1, 2];

function hashRace(r: Race): Record<string, string> {
  const h = (feed: (u: (x: string | Uint8Array) => void) => void) => {
    const c = createHash('sha256');
    feed((x) => c.update(x));
    return c.digest('hex').slice(0, 16);
  };
  const bytes = (a: ArrayBufferView) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  return {
    frames: h((u) => r.frames.forEach((f) => u(bytes(f)))),
    orders: h((u) => r.orders.forEach((o) => u(bytes(o)))),
    modes: h((u) => r.modeLog.forEach((o) => u(bytes(o)))),
    tyres: h((u) => r.tyreLog.forEach((o) => u(bytes(o)))),
    events: h((u) => u(JSON.stringify(r.events))),
    decisions: h((u) => u(JSON.stringify(r.decisions))),
    logs: h((u) => u(JSON.stringify([r.scLog, r.gripLog, r.damageLog, r.planLog, r.replans]))),
    // Rain (phase H): only in a race with weather, so dry races keep the same fields.
    ...(r.rainLog.length ? { weather: h((u) => { u(JSON.stringify(r.rainLog)); r.waterLog.forEach((w) => u(w.grid)); }) } : {}),
    // Flags and stewards (phase I): only with flags on.
    ...(r.marshals ? { flags: h((u) => u(JSON.stringify([r.marshals!.log.map((l) => [l.t, l.mode, Array.from(l.levels)]), r.marshals!.debris, r.stewards?.cases ?? []]))) } : {}),
  };
}

function one(name: string) {
  const data = JSON.parse(readFileSync(name.includes("/") ? `${name}.json` : `scenarios/${name}.json`, 'utf8'));
  const res = parseScenario(data);
  if (!res.ok) throw new Error(`${name}: invalid scenario`);
  const png = data.track?.type === 'png' && data.track.image ? decodeDataUrl(data.track.image) : undefined;
  const s = res.scenario;
  const track = buildTrack(s.track, png);
  const lanes = scenarioLanes(s, track);
  const out: Record<string, Record<string, string>> = {};
  for (const seed of SEEDS) out[`${name}#${seed}`] = hashRace(new Race(scenarioRaceOptions({ ...s, seed }, track, lanes)).run());
  process.stdout.write(JSON.stringify(out));
}

function runOne(name: string): Promise<Record<string, Record<string, string>>> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [...process.execArgv, process.argv[1], '--one', name], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    p.stdout.on('data', (d) => (text += d));
    p.on('exit', (code) => (code === 0 ? resolve(JSON.parse(text)) : reject(new Error(`${name} exited ${code}`))));
  });
}

async function all() {
  const t0 = Date.now();
  // At most RACING_SIM_JOBS scenarios at once (default one per core but one), so the machine stays usable.
  const jobs = Math.max(1, Number(process.env.RACING_SIM_JOBS) || cpus().length - 1);
  const parts: Record<string, Record<string, string>>[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, SCENARIOS.length) }, async () => {
    while (next < SCENARIOS.length) { const i = next++; parts[i] = await runOne(SCENARIOS[i]); }
  }));
  const result = Object.assign({}, ...parts) as Record<string, Record<string, string>>;
  return { result, secs: (Date.now() - t0) / 1000 };
}

const args = process.argv.slice(2);
if (args[0] === '--one') one(args[1]);
else if (args[0] === '--save' || args[0] === '--check') {
  const file = args[1] ?? 'fingerprints.json';
  const { result, secs } = await all();
  if (args[0] === '--save') {
    writeFileSync(file, JSON.stringify(result, null, 1));
    console.log(`saved ${Object.keys(result).length} races to ${file} (${secs.toFixed(1)} s)`);
  } else {
    const want = JSON.parse(readFileSync(file, 'utf8')) as typeof result;
    let bad = 0;
    for (const k of Object.keys(want)) {
      const diff = Object.keys(want[k]).filter((f) => want[k][f] !== result[k]?.[f]);
      if (diff.length) { bad++; console.log(`DIFF ${k}: ${diff.join(', ')}`); }
    }
    console.log(bad ? `${bad} of ${Object.keys(want).length} races differ (${secs.toFixed(1)} s)` : `all ${Object.keys(want).length} races identical (${secs.toFixed(1)} s)`);
    process.exit(bad ? 1 : 0);
  }
} else console.log('Usage: npx tsx scripts/fingerprint.ts --save [file] | --check <file>');
