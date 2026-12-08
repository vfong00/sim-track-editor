// A wet race's story (phase H): rain and water, line levels, compounds and stops, lap times, incidents.
// npx tsx scripts/wet-report.ts <scenario.json> [seed] [weather JSON to override] [laps]
import { readFileSync } from 'node:fs';
import { COMPOUNDS, loadScenario, Race, type Scenario } from '../src/core';
import { installLineStore } from '../src/cli/line-store';
installLineStore(import.meta.url, '../src/core');
const [file, seedS, weatherJson, lapsS] = process.argv.slice(2);
const scn = JSON.parse(readFileSync(file, 'utf8')) as Scenario;
if (weatherJson) (scn as any).weather = JSON.parse(weatherJson);
if (lapsS) scn.race.laps = Number(lapsS);
const t0 = Date.now();
const r = new Race(loadScenario({ ...scn, seed: Number(seedS ?? 1) }).options).run();
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(0).padStart(2, '0')}`;
console.log(`${scn.name} seed ${seedS} · ${r.cars.length} cars · ran in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (const x of r.rainLog.filter((_, i) => i % 4 === 0)) console.log(`  ${clock(x.t)} rain ${x.rain.toFixed(2)} line ${x.line.toFixed(2)} mm road ${x.road.toFixed(2)} mm`);
for (const e of r.events) if (['weather', 'aquaplane', 'pit', 'crash', 'spin', 'safety-car', 'retire', 'puncture'].includes(e.type)) console.log(`  ${clock(e.t)} L${e.lap} ${e.type}: ${e.text}`);
const counts: Record<string, number> = {};
for (const e of r.events) counts[e.type] = (counts[e.type] ?? 0) + 1;
console.log('  events', JSON.stringify(counts));
const order = r.cars.map((c) => c.idx).sort((a, b) => (r.cars[a].finishTime || 1e9) - (r.cars[b].finishTime || 1e9));
for (const i of order.slice(0, 20)) {
  const c = r.cars[i];
  const comp = r.stratLog.filter((x) => x.car === i && (x.why === 'start' || x.why === 'stop')).map((x) => COMPOUNDS[x.stints[0].compound].letter).join('');
  const stops = r.pitStops.filter((p) => p.car === i).map((p) => `L${p.lap ?? '?'}:${p.reason}`).join(', ');
  console.log(`  ${r.name(i).padEnd(10)} ${comp.padEnd(4)} laps ${c.lapTimes.map((t) => t.toFixed(1)).join(' ')}  ${stops}`);
}
