import { describe, expect, it } from 'vitest';
import { buildTrack, CAR_PRESETS, CAR_WIDTH, type CarSpec, fastLanes, geometricLine, isOffRoad, lineBounds, offShare, TRACK_MAPS } from '../src/core';
import { LaneSet } from '../src/core/race/lanes';
import { EDGE_TAPER } from '../scripts/osm-track';

/**
 * Width along the lap (phase J): Yas from its `area:highway` outline, the Epic Hyperway's two maps
 * from the streets' lanes. Every other track has one width, and must race exactly as before
 * (the fingerprints check that); here, what the width per point is and where it is read.
 */
const VARYING = ['yas', 'verona', 'verona-strict'];
const { label: _l, ...mx5 } = CAR_PRESETS.mx5;
const MX5: CarSpec = { id: 'mx5', ...mx5, preset: 'mx5' };

describe('width along the lap', () => {
  it('maps with width data store a half-width each side of every point; the others none', () => {
    for (const [name, m] of Object.entries(TRACK_MAPS)) {
      expect(!!m.edges, name).toBe(VARYING.includes(name));
      if (m.edges) expect(m.edges.length, name).toBe(m.points.length);
    }
  });

  it('a track with one width reads exactly width / 2 everywhere', () => {
    const t = buildTrack({ type: 'map', name: 'monza' });
    expect(t.varies).toBe(false);
    for (const s of [0, 123.4, 2000, t.length - 0.1]) {
      expect(t.half(s, 1)).toBe(t.width / 2);
      expect(t.half(s, -1)).toBe(t.width / 2);
    }
    expect(t.gridOff).toBe(t.width / 2);
    expect(t.gridSpan).toBe(t.width);
    const lanes = new LaneSet(t);
    expect(lanes.limAt(500, 1)).toBe(lanes.lim);
    expect(lanes.clampD(500, 99)).toBe(lanes.lim);
  });

  it('Yas: 13 m on most of the lap, wider at T5 and T9, narrower around T12–T14; never stepping', () => {
    const t = buildTrack({ type: 'map', name: 'yas' });
    expect(t.varies).toBe(true);
    const w = Array.from({ length: t.n }, (_, i) => t.halfL[i] + t.halfR[i]).sort((a, b) => a - b);
    expect(w[Math.floor(w.length / 2)]).toBeGreaterThan(12.5);
    expect(w[Math.floor(w.length / 2)]).toBeLessThan(14);
    const at = (m: number) => t.widthAt(m);
    expect(at(1370)).toBeGreaterThan(15); // T5 hairpin
    expect(at(3650)).toBeGreaterThan(16); // T9
    expect(at(4350)).toBeLessThan(11); // T12–T13
    // The centreline isn't the middle of the outline: the sides differ by metres in places.
    let maxSkew = 0;
    for (let i = 0; i < t.n; i++) maxSkew = Math.max(maxSkew, Math.abs(t.halfL[i] - t.halfR[i]));
    expect(maxSkew).toBeGreaterThan(3);
  });

  it.each(VARYING)('%s: the road widens and narrows no faster than the taper, its edges move smoothly, and it is at least a lane wide', (name) => {
    const t = buildTrack({ type: 'map', name });
    for (let i = 0; i < t.n; i++) {
      const j = (i + 1) % t.n;
      // Each side stored to 1 cm, resampled onto the track's samples.
      expect(Math.abs(t.halfL[j] + t.halfR[j] - t.halfL[i] - t.halfR[i]) / t.ds).toBeLessThan(2 * EDGE_TAPER + 0.03);
      // An outline's road middle moves too (smoothed): an edge never steps.
      expect(Math.abs(t.halfL[j] - t.halfL[i]) / t.ds).toBeLessThan(0.25);
      expect(Math.abs(t.halfR[j] - t.halfR[i]) / t.ds).toBeLessThan(0.25);
      expect(t.halfL[i] + t.halfR[i]).toBeGreaterThan(3.5);
    }
  });

  it.each(VARYING)('%s: every lane, the geometric line and the class line stay on the road at each point', (name) => {
    const t = buildTrack({ type: 'map', name });
    const lanes = new LaneSet(t, geometricLine(t));
    const eps = 1e-9;
    for (const p of [geometricLine(t), ...lanes.paths]) {
      for (let i = 0; i < t.n; i++) {
        expect(p.d[i]).toBeLessThanOrEqual(t.halfL[i] - CAR_WIDTH / 2 + eps);
        expect(p.d[i]).toBeGreaterThanOrEqual(-(t.halfR[i] - CAR_WIDTH / 2) - eps);
      }
    }
    const fast = fastLanes(t, MX5);
    const b = lineBounds(t);
    for (let i = 0; i < t.n; i++) {
      expect(fast.line.d[i]).toBeLessThanOrEqual(b.hi[i] + 1e-6);
      expect(fast.line.d[i]).toBeGreaterThanOrEqual(b.lo[i] - 1e-6);
    }
  });

  it('off the road is judged by the edge where the car is, on its side', () => {
    const t = buildTrack({ type: 'map', name: 'yas' });
    // The narrowest and the widest left edge on the lap.
    let lo = 0, hi = 0;
    for (let i = 0; i < t.n; i++) { if (t.halfL[i] < t.halfL[lo]) lo = i; if (t.halfL[i] > t.halfL[hi]) hi = i; }
    const d = (t.halfL[lo] + t.halfL[hi]) / 2;
    expect(isOffRoad(t, lo * t.ds, d)).toBe(true);
    expect(isOffRoad(t, hi * t.ds, d)).toBe(false);
    expect(offShare(t, lo * t.ds, d)).toBeGreaterThan(0);
    expect(offShare(t, hi * t.ds, d)).toBe(0);
    // Each side its own: the right edge at the narrow-left point.
    expect(isOffRoad(t, lo * t.ds, -(t.halfR[lo] - 0.1))).toBe(false);
  });

  it('a width given in the scenario makes a map with data one width again', () => {
    const t = buildTrack({ type: 'map', name: 'yas', width: 13.5 });
    expect(t.varies).toBe(false);
    expect(t.half(1370, 1)).toBe(6.75);
  });
});
