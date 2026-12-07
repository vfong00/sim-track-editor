/**
 * What each driver push level (phase G, `PUSH` in strategy.ts) does to tyre wear and lap time: an
 * average driver alone (consistency 1, so the scatter doesn't hide it), held at one level for a
 * stint on the hard, against level 0. The team plans with these (`PUSH.wear`, `PUSH.lap`).
 *
 *   npx tsx scripts/push-levels.ts [laps]
 */
import { AVERAGE_DRIVER, CAR_PRESETS, type CarSpec, identicalField, Race, trackFromMap, type CarPreset, NEUTRAL_STYLE } from '../src/core';
import { installLineStore } from '../src/cli/line-store';

installLineStore(import.meta.url, '../src/core');
const laps = Number(process.argv[2] ?? 6);
const car = (p: CarPreset): CarSpec => { const { label: _l, ...rest } = CAR_PRESETS[p]; return { id: p, ...rest, preset: p }; };
for (const [preset, map] of [['f1', 'monza'], ['gt3', 'laguna']] as [CarPreset, string][]) {
  const track = trackFromMap(map);
  const rows: { p: number; wear: number; lap: number; temp: number }[] = [];
  for (const p of [-2, -1, 0, 1, 2]) {
    const [e] = identicalField(1, { ...AVERAGE_DRIVER, consistency: 1 });
    e.car = car(preset);
    e.driver = { ...e.driver, style: NEUTRAL_STYLE };
    const r = new Race({ track, entrants: [e], laps, seed: 1, tyres: { fuel: 10 } });
    // Hold the level from lap 2 (the private fields: a tool, not the race's own logic).
    const c = r.cars[0] as unknown as { push: number; crossings: number; tyre: { wear: number; temp: number } };
    let w1 = 0, t1 = 0, temps = 0, n = 0, held = false;
    while (!r.finished && r.t < 3600) {
      r.step();
      if (c.crossings === 1 && !held) { held = true; c.push = p; (r as unknown as { replan(c: unknown): void }).replan(c); w1 = c.tyre.wear; t1 = r.t; }
      if (c.crossings >= 1 && r.tick % 60 === 0) { temps += c.tyre.temp; n++; }
    }
    const done = laps - 1;
    rows.push({ p, wear: (c.tyre.wear - w1) / done, lap: (r.cars[0].finishTime - t1) / done, temp: temps / n });
  }
  const base = rows.find((x) => x.p === 0)!;
  console.log(`${preset} at ${map}, ${laps - 1} laps per level (lap 1 on the start plan):`);
  for (const x of rows) console.log(`  push ${x.p >= 0 ? '+' : ''}${x.p}: wear ${(x.wear * 100).toFixed(2)}%/lap (×${(x.wear / base.wear).toFixed(3)}), lap ${x.lap.toFixed(3)} s (×${(x.lap / base.lap).toFixed(4)}), ${x.temp.toFixed(0)} °C`);
}
