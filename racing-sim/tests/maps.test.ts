import { describe, expect, it } from 'vitest';
import { buildTrack, findCorners, geometricLine, MAP_NAMES, polylineSelfIntersects, TRACK_MAPS, type Vec } from '../src/core';
import { buildMap } from '../scripts/osm-track';

/**
 * Real-map tracks (phase F): built from OpenStreetMap ways by scripts/osm-track.ts. Lengths are
 * the circuits' official ones; the pit lane leaves and rejoins the track and the start line sits
 * between its ends, as on every circuit with a pit straight.
 */
const OFFICIAL: Record<string, number> = { monza: 5793, yas: 5281, laguna: 3602, silverstone: 5891 };

describe('real-map tracks', () => {
  it('every map has an official length to check against', () => {
    expect(MAP_NAMES.sort()).toEqual(Object.keys(OFFICIAL).sort());
  });

  it.each(MAP_NAMES)('%s: closed, its official length, not crossing itself', (name) => {
    const t = buildTrack({ type: 'map', name });
    expect(Math.abs(t.length / OFFICIAL[name] - 1)).toBeLessThan(0.003);
    expect(t.ds).toBeGreaterThan(0.95);
    expect(t.ds).toBeLessThan(1.05);
    const coarse: Vec[] = [];
    for (let i = 0; i < t.n; i += 5) coarse.push({ x: t.xs[i], y: t.ys[i] });
    expect(polylineSelfIntersects(coarse)).toBe(false);
    expect(t.clearance()).toBeGreaterThan(t.width);
    expect(Math.hypot(t.xs[0] - t.xs[t.n - 1], t.ys[0] - t.ys[t.n - 1])).toBeLessThan(1.1 * t.ds);
    // No node kinks left: the tightest centreline radius is a real hairpin or chicane, not a corner of the polyline.
    expect(t.minRadius()).toBeGreaterThan(6);
    expect(t.width).toBe(TRACK_MAPS[name].width);
  });

  it.each(MAP_NAMES)('%s: the pit lane joins the track at both ends, beside the start line', (name) => {
    const t = buildTrack({ type: 'map', name });
    const p = t.pit!;
    expect(p.length).toBeGreaterThan(500);
    expect(Math.abs(p.entry.d)).toBeLessThan(t.width / 2);
    expect(Math.abs(p.exit.d)).toBeLessThan(t.width / 2);
    // Entry before the line (late in the lap), exit after it.
    expect(p.entry.s).toBeGreaterThan(t.length / 2);
    expect(p.exit.s).toBeLessThan(t.length / 2);
    // In between it runs beside the track, off the road.
    let off = 0;
    for (let i = 0; i < p.xs.length; i++) if (Math.abs(t.toFrame(p.xs[i], p.ys[i]).d) > t.width / 2) off++;
    expect(off / p.xs.length).toBeGreaterThan(0.7);
  });

  it.each(MAP_NAMES)('%s: every corner the race finds is one of the real turns, listed in lap order', (name) => {
    const t = buildTrack({ type: 'map', name });
    const turns = t.cornerNames!;
    turns.forEach((x, i) => { if (i) expect(x.at, x.turn).toBeGreaterThan(turns[i - 1].at); });
    expect(turns[0].turn).toBe('T1');
    for (const k of findCorners(geometricLine(t))) {
      const near = turns.some((x) => { const g = Math.abs(k.apex * t.ds - x.at); return Math.min(g, t.length - g) < 60; });
      expect(near, `corner at ${(k.apex * t.ds).toFixed(0)} m`).toBe(true);
    }
  });

  // The stored maps are what the script builds from the saved OSM answers (tracks/osm/): change
  // the script or the config, rebuild with `npx tsx scripts/osm-track.ts`.
  it.each(MAP_NAMES)('%s: the stored map is what scripts/osm-track.ts builds', (name) => {
    const m = buildMap(name);
    const stored = TRACK_MAPS[name].points;
    expect(stored.length).toBe(m.points.length * 2);
    let worst = 0;
    m.points.forEach((q, i) => { worst = Math.max(worst, Math.abs(q.x - stored[2 * i]), Math.abs(q.y - stored[2 * i + 1])); });
    expect(worst).toBeLessThanOrEqual(0.006);
  });
});
