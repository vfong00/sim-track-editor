import { describe, expect, it } from 'vitest';
import { buildTrack, findCorners, geometricLine, MAP_NAMES, polylineSelfIntersects, TRACK_MAPS, type Vec } from '../src/core';
import { readFileSync } from 'node:fs';
import { buildMap, MAPS, routeLoop } from '../scripts/osm-track';

/**
 * Real-map tracks (phase F): built from OpenStreetMap ways by scripts/osm-track.ts. Lengths are
 * the circuits' official ones; the pit lane leaves and rejoins the track and the start line sits
 * between its ends, as on every circuit with a pit straight.
 */
const OFFICIAL: Record<string, number> = {
  monza: 5793, yas: 5281, laguna: 3602, silverstone: 5891,
  // F2, streets: no official length. The Epic Hyperway is its merged centreline as built (the
  // routed nodes are 5,796 m; the middle of Northern Lights cuts its bends a little); at the road
  // limits, the routed carriageway's nodes.
  verona: 5774, 'verona-strict': 5790,
};
const WITH_PIT = MAP_NAMES.filter((n) => TRACK_MAPS[n].pit.points.length > 0);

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

  it('only the Epic Hyperway at its road limits has no pit lane', () => {
    expect(MAP_NAMES.filter((n) => !WITH_PIT.includes(n))).toEqual(['verona-strict']);
  });

  it.each(WITH_PIT)('%s: the pit lane joins the track at both ends, beside the start line', (name) => {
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
    // The first numbered turn is T1 (lettered extras of the last turn may come before it, F2).
    expect(turns.find((x) => /^T\d+$/.test(x.turn))!.turn).toBe('T1');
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

/**
 * Streets (F2): the Epic Hyperway in Verona, Wisconsin, routed from four named roads in
 * tracks/osm/verona.json (an Overpass answer with node ids).
 */
describe('street tracks: the Epic Hyperway', () => {
  const ways = JSON.parse(readFileSync('tracks/osm/verona.json', 'utf8')).elements;
  const names = MAPS.verona.route!;
  const byId = new Map(ways.map((w: { id: number }) => [w.id, w]));

  it('the four roads make one loop in the order given (anticlockwise), each road once', () => {
    const r = routeLoop(ways, names, [], 30);
    const order = r.runs.map((x) => x.name).filter((n, i, a) => n !== a[i - 1]);
    if (order.length > 1 && order[order.length - 1] === order[0]) order.pop(); // the loop starts mid-road
    expect(order).toEqual(names);
    expect(new Set(r.nodes).size).toBe(r.nodes.length);
    // Anticlockwise: positive signed area (east = x, north = y).
    let area = 0;
    r.pts.forEach((p, i) => { const q = r.pts[(i + 1) % r.pts.length]; area += p.lon * q.lat - q.lon * p.lat; });
    expect(area).toBeGreaterThan(0);
  });

  it('at the road limits the loop drives every one-way way its own way (Northern Lights northbound)', () => {
    const r = routeLoop(ways, names, [], 30);
    let wrong = 0, checked = 0;
    r.runs.forEach((run, j) => {
      const w = byId.get(run.id) as { nodes: number[]; tags?: Record<string, string> };
      if (w.tags?.oneway !== 'yes') return;
      const end = j + 1 < r.runs.length ? r.runs[j + 1].node : r.nodes.length;
      for (let i = run.node; i < end; i++) {
        const ia = w.nodes.indexOf(r.nodes[i]), ib = w.nodes.indexOf(r.nodes[(i + 1) % r.nodes.length]);
        if (ia < 0 || ib < 0) continue; // the link across the median
        checked++;
        if (ib < ia) wrong++;
      }
    });
    expect(checked).toBeGreaterThan(100);
    expect(wrong).toBe(0);
    // Without the link across the median the anticlockwise loop has no way from Northern Lights
    // northbound onto Hubble (the map draws no crossing): it can't be routed.
    expect(() => routeLoop(ways, names)).toThrow(/no loop/);
  });

  it('merged, Northern Lights is wide (both carriageways and the island); the width is the lap mean', () => {
    const m = buildMap('verona');
    const w = m.widths!, mean = w.reduce((a, v) => a + v, 0) / w.length;
    expect(Math.abs(mean - m.width)).toBeLessThan(0.5);
    const nl = m.wayStarts.filter((x) => x.name === 'Northern Lights Road');
    expect(nl.length).toBeGreaterThan(0);
    // Most of the lap is 7.2 m streets; the merged road is over 15 m on a fifth of it and more.
    expect(w.filter((v) => v > 15).length / w.length).toBeGreaterThan(0.2);
    expect(byId.size).toBe(ways.length);
  });

  it('at the road limits each carriageway has its own width along the lap (phase J; one lane at the narrowest)', () => {
    const m = buildMap('verona-strict');
    expect(Math.min(...m.widths!)).toBe(3.6);
    const t = buildTrack({ type: 'map', name: 'verona-strict' });
    expect(t.varies).toBe(true);
    let narrow = 0;
    for (let i = 0; i < t.n; i++) if (t.halfL[i] + t.halfR[i] < 3.7) narrow++;
    // Northern Lights northbound's single lane, and no narrower anywhere.
    expect(narrow / t.n).toBeGreaterThan(0.1);
    for (let i = 0; i < t.n; i++) expect(t.halfL[i] + t.halfR[i]).toBeGreaterThanOrEqual(3.6 - 1e-9);
    // Without data a scenario's width still makes it one width everywhere.
    expect(buildTrack({ type: 'map', name: 'verona-strict', width: 3.6 }).varies).toBe(false);
  });

  it('every junction corner is rounded to a real radius, not left as two centrelines meeting at a point', () => {
    for (const name of ['verona', 'verona-strict']) expect(buildTrack({ type: 'map', name }).minRadius()).toBeGreaterThan(10);
  });
});
