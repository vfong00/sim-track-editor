// [slow]: full races on the tracks whose width varies (phase J), read from their logs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CAR_WIDTH, FRAME_STRIDE, loadScenario, parseScenario, Race, RUNOFF, type Scenario, scenarioRaceOptions, STATUS, Track } from '../src/core';

const read = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../scenarios/${name}.json`, import.meta.url)), 'utf8')) as Scenario;
const run = (s: Scenario, seed: number, laps: number) => new Race(loadScenario({ ...s, seed, race: { ...s.race, laps } }).options).run();

describe('phase J: width along the lap, in races [slow]', () => {
  it.each([['f1-constructors-yas', 1, 4], ['mx5-epic-hyperway', 1, 3]] as const)('%s s%i: offs are past the edge where they happen; nobody beyond the barrier there', (name, seed, laps) => {
    const r = run(read(name), seed, laps);
    const t = r.track;
    expect(t.varies).toBe(true);
    const offs = r.events.filter((e) => e.type === 'off');
    for (const e of offs) {
      // The frame the off was logged in: the car's centre is past the road edge on its side, there.
      const f = r.frames[Math.min(r.frames.length - 1, Math.round(e.t / r.dt))];
      const s = f[e.cars[0] * FRAME_STRIDE], d = f[e.cars[0] * FRAME_STRIDE + 1];
      expect(t.offEdge(s, d), `${e.text} at s ${s.toFixed(0)} d ${d.toFixed(2)}`).toBe(true);
    }
    let beyond = 0;
    for (let k = 0; k < r.frames.length; k += 10) {
      const f = r.frames[k];
      for (let i = 0; i < r.cars.length; i++) {
        const st = f[i * FRAME_STRIDE + 4];
        if (st === STATUS.cleared) continue;
        const s = f[i * FRAME_STRIDE];
        if (s < 0) continue; // in the pit lane
        const d = f[i * FRAME_STRIDE + 1];
        if (t.offEdge(s, d, RUNOFF - CAR_WIDTH / 2 + 0.05)) beyond++;
      }
    }
    expect(beyond).toBe(0);
  }, 180_000);
});

describe('phase J: per-point plumbing [slow]', () => {
  it.each([['f1-constructors-yas', 1, 2], ['f1-constructors-yas-long-rain', 1, 4], ['safety-car-yas', 2, 3]] as const)('%s s%i: edges that are all width / 2 race exactly as one width', (name, seed, laps) => {
    const sc = read(name);
    const base = loadScenario({ ...sc, track: { type: 'map', name: 'yas', width: 13.5 } }).track;
    const pts = Array.from({ length: base.n }, (_, i) => ({ x: base.xs[i], y: base.ys[i] }));
    const half = new Array(base.n).fill(6.75);
    const hash = (t: Track) => {
      t.pit = base.pit; t.cornerNames = base.cornerNames;
      // Rain from lap 2 where the scenario has any (its own comes later than a short race), so the water is exercised.
      const weather = sc.weather ? { rain: [{ lap: 2, rain: 0.6 }] } : undefined;
      const opts = scenarioRaceOptions(parseOrThrow({ ...sc, seed, race: { ...sc.race, laps }, ...(weather ? { weather } : {}) }), t);
      const r = new Race(opts).run();
      let h = 0;
      for (const f of r.frames) for (let i = 0; i < f.length; i++) h = (Math.imul(h, 31) + Math.round(f[i] * 1e6)) | 0;
      return `${h} ${r.events.length}`;
    };
    const edges = new Track(pts, 13.5, { left: half, right: half });
    expect(edges.varies).toBe(true);
    expect(hash(edges)).toBe(hash(new Track(pts, 13.5)));
  }, 180_000);
});

function parseOrThrow(s: unknown): Scenario {
  const p = parseScenario(s);
  if (!p.ok) throw new Error(p.errors.map((e) => e.message).join('; '));
  return p.scenario;
}
