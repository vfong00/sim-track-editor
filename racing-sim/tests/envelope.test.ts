import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAR_PRESETS, CarModel, type CarPreset, DEFAULT_PHYSICS, dirtyEffects, type Effects, fastLanes, generateTrack, loadScenario, makeRng, type PathLike, solveSpeedProfile, type Track } from '../src/core';
import { BlockEnvelope } from '../src/core/physics/envelope';

/** Nodes where the block solver differs from the full one, by even one bit, asked in a scattered order. */
function differs(path: PathLike, model: CarModel, effects: Effects, brakeUse: number, grip: Float64Array): number {
  const { v } = solveSpeedProfile(path, model, { effects, forward: false, brakeUse, grip });
  const e = new BlockEnvelope(path, model, effects, brakeUse, grip);
  let bad = 0;
  for (let k = 0; k < path.n; k++) {
    const i = (k * 7919) % path.n, j = (i + 1) % path.n;
    e.ready(i, j);
    if (e.inv[i] !== 1 / Math.max(v[i] * v[i], 1e-6) || e.inv[j] !== 1 / Math.max(v[j] * v[j], 1e-6)) bad++;
  }
  return bad;
}
const spec = (p: CarPreset) => ({ id: p, preset: p, ...CAR_PRESETS[p] });
const dirty = dirtyEffects(DEFAULT_PHYSICS.dirtyAir, 1);
const EFFECTS: [string, Effects][] = [['clean air', { grip: 0.93, drag: 1 }], ['a tow', { grip: 0.93, drag: 1 - DEFAULT_PHYSICS.slipstream }], ['dirty air', { grip: 0.93 * dirty.grip, aero: dirty.aero, drag: 1 }]];
const scenarioTrack = (name: string): Track => loadScenario(JSON.parse(readFileSync(`scenarios/${name}.json`, 'utf8'))).options.track;

/** The braking envelope solved a block at a time is the full solve's, bit for bit: one bit off is another race. */
describe('block envelopes', () => {
  const tracks: [string, () => Track][] = [
    ['Yas', () => scenarioTrack('f1-constructors-yas')], ['Laguna Seca', () => scenarioTrack('gt3-laguna-seca')], ['Monza', () => scenarioTrack('f1-constructors-monza')],
    ['a generated track', () => generateTrack({ seed: 7, width: 14 })],
  ];
  it.each(tracks)('match the full solve on every lane at %s', (_, make) => {
    const track = make();
    for (const p of ['f1', 'gt3', 'mx5'] as const) {
      const lanes = fastLanes(track, spec(p));
      // Tyres and fuel part-used, as cars re-plan.
      for (const [wear, mass] of [[1, 1], [0.962, 1.043]]) {
        const s = spec(p), model = new CarModel({ ...s, grip: s.grip * wear, downforce: s.downforce * wear }, {}, undefined, mass);
        lanes.paths.forEach((path, k) => {
          for (const [name, f] of EFFECTS) expect(differs(path, model, f, 0.94, lanes.grip(k)), `${p}, lane ${k}, ${name}`).toBe(0);
        });
      }
    }
  });

  it('match on a patchy wet road', () => {
    const track = scenarioTrack('f1-constructors-yas'), rng = makeRng(3);
    const lanes = fastLanes(track, spec('f1')), model = new CarModel(spec('f1'));
    lanes.paths.forEach((path, k) => {
      const wet = Float64Array.from({ length: path.n }, () => 0.5 + 0.5 * rng.next());
      expect(differs(path, model, EFFECTS[0][1], 0.94, wet), `lane ${k}`).toBe(0);
    });
  });

  it('match where nothing slows the car: no node to start from', () => {
    const n = 300, path: PathLike = { n, segLen: new Float64Array(n).fill(3), kappa: new Float64Array(n), closed: true };
    expect(differs(path, new CarModel(spec('f1')), EFFECTS[0][1], 0.94, new Float64Array(n).fill(1))).toBe(0);
  });

  it('solve only around where they are asked', () => {
    const track = scenarioTrack('f1-constructors-monza'), lanes = fastLanes(track, spec('f1')), k = lanes.zero;
    const e = new BlockEnvelope(lanes.paths[k], new CarModel(spec('f1')), EFFECTS[0][1], 0.94, lanes.grip(k));
    e.ready(10, 11);
    expect(e.inv.filter((x) => x > 0).length).toBeLessThan(track.n / 4);
  });
});
