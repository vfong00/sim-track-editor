/**
 * One car's race around a moment, from the race log: what it decided, what happened, and where
 * it was, to check a scan moment (scripts/scan.ts) before it goes on an adjudication list.
 *
 *   npx tsx scripts/decisions.ts <scenario> <seed> <car> [car ...] [--from m:ss] [--to m:ss] [--every 0.5] [--laps N]
 *
 * Cars by driver name (case-insensitive, a prefix is enough) or entrant index. The window
 * defaults to the whole race. Prints, in time order:
 *   - racecraft decisions (role, plan or cover, against whom, corner);
 *   - mode changes (line / attack / defend);
 *   - events the car is in (passes, contacts, mistakes, offs, spins), with blame;
 *   - every --every seconds (default 0.5): position, corner, s, d (m off the racing line),
 *     speed, status, gap ahead and behind, and the tyres (°C, % worn, grip) when they're logged.
 */
import { FRAME_STRIDE, MODE, STATUS, TYRE_LOG_EVERY, type Race } from '../src/core';
import { buildId, clock, runScenario } from './scan';

const STATUS_NAME = Object.fromEntries(Object.entries(STATUS).reverse().map(([k, v]) => [v, k])) as Record<number, string>;
const MODE_NAME = Object.fromEntries(Object.entries(MODE).map(([k, v]) => [v, k])) as Record<number, string>;

function parseClock(x: string | undefined, fallback: number): number {
  if (!x) return fallback;
  const [a, b] = x.split(':');
  return b === undefined ? Number(a) : Number(a) * 60 + Number(b);
}

function findCar(r: Race, key: string): number {
  if (/^\d+$/.test(key)) return Number(key);
  const k = r.cars.findIndex((c) => c.entrant.driver.name.toLowerCase().startsWith(key.toLowerCase()));
  if (k < 0) throw new Error(`no driver ${key} (field: ${r.cars.map((c) => c.entrant.driver.name).join(', ')})`);
  return k;
}

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const valued = new Set(['--from', '--to', '--every', '--laps']);
const pos = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
if (pos.length < 3) {
  console.log('Usage: npx tsx scripts/decisions.ts <scenario> <seed> <car> [car ...] [--from m:ss] [--to m:ss] [--every s] [--laps N]');
  process.exit(1);
}
const [name, seedText, ...carKeys] = pos;
const r = runScenario(name, Number(seedText), opt('laps') ? Number(opt('laps')) : undefined);
const cars = carKeys.map((k) => findCar(r, k));
const from = parseClock(opt('from'), 0), to = parseClock(opt('to'), r.t);
const every = Number(opt('every') ?? 0.5);
const nm = (i: number) => r.name(i);
const L = r.track.length;

type Line = { t: number; order: number; text: string };
const lines: Line[] = [];
const push = (t: number, order: number, text: string) => { if (t >= from && t <= to) lines.push({ t, order, text }); };

for (const d of r.decisions) {
  if (!cars.includes(d.car)) continue;
  push(d.t, 1, `${nm(d.car)} decides: ${d.role} ${d.kind} vs ${nm(d.other)}${d.corner >= 0 ? ` (corner ${r.corners[d.corner]?.name ?? d.corner})` : ''}`);
}
for (const e of r.events) {
  if (!e.cars.some((c) => cars.includes(c))) continue;
  push(e.t, 0, `EVENT ${e.type}: ${e.text}${e.blame !== undefined ? ` (blame: ${nm(e.blame)})` : ''}`);
}
for (const i of cars) {
  let last = -1;
  r.modeLog.forEach((m, k) => {
    if (m[i] !== last) { if (last >= 0) push(k * r.dt, 2, `${nm(i)} mode ${MODE_NAME[last]} → ${MODE_NAME[m[i]]}`); last = m[i]; }
  });
}
const step = Math.max(1, Math.round(every / r.dt));
for (let k = Math.ceil(from / r.dt / step) * step; k < r.frames.length && k * r.dt <= to; k += step) {
  const f = r.frames[k], t = k * r.dt, order = r.orders[k];
  for (const i of cars) {
    const p = order.indexOf(i);
    const o = i * FRAME_STRIDE;
    const gap = (j: number | undefined) => {
      if (j === undefined) return '   —  ';
      let ds = f[j * FRAME_STRIDE] - f[o];
      if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L;
      return `${nm(j).slice(0, 8).padEnd(8)} ${ds >= 0 ? '+' : ''}${ds.toFixed(1)}m d${(f[j * FRAME_STRIDE + 1] - f[o + 1]).toFixed(1)}`;
    };
    const tl = r.tyreLog[Math.floor(k / TYRE_LOG_EVERY)];
    const tyre = tl ? ` tyre ${tl[i * 4].toFixed(0)}°C ${(tl[i * 4 + 1] * 100).toFixed(0)}% ${(tl[i * 4 + 3] * 100).toFixed(1)}%` : '';
    push(t, 3, `  ${nm(i).padEnd(10)} P${String(p + 1).padEnd(2)} ${r.cornerName(f[o]).padEnd(4)} s ${f[o].toFixed(0).padStart(5)} d ${f[o + 1].toFixed(1).padStart(5)} ${(f[o + 2] * 3.6).toFixed(0).padStart(3)} km/h ${STATUS_NAME[f[o + 4]].padEnd(7)} ahead ${gap(order[p - 1])} | behind ${gap(order[p + 1])}${tyre}`);
  }
}

console.log(`Build ${buildId()} · ${name} seed ${seedText} · ${cars.map(nm).join(', ')} · ${clock(from)}–${clock(Math.min(to, r.t))}`);
lines.sort((a, b) => a.t - b.t || a.order - b.order);
for (const l of lines) console.log(`${clock(l.t).padStart(7)} ${l.text}`);
