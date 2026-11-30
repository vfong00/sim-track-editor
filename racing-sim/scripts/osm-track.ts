/**
 * Build the real-map tracks (phase F) from OpenStreetMap ways saved in `tracks/osm/<name>.json`
 * (Overpass answers: `way[highway=raceway]` and `way[raceway]` in a box round the circuit, `out
 * tags geom`). The raw files are data: this script only parses them.
 *
 *   npx tsx scripts/osm-track.ts [name ...]          build src/core/track/maps/<name>.json
 *   npx tsx scripts/osm-track.ts --report [name ...] print lengths, radii, pit joins; write nothing
 *
 * Steps: chain the loop's ways (listed in order below; every one is `oneway`, drawn in the race
 * direction) → metres about the circuit's centre (east = x, north = y) → centripetal
 * Catmull-Rom through the nodes → even 1 m spacing → a light periodic Gaussian (`sigma`, metres)
 * so the kinks at nodes don't read as corners → start the loop at the start line. The pit lane
 * gets the same treatment (open, not periodic) and is stored in the same frame.
 *
 * Projection and smoothing run here, offline, with Math: the core only reads stored metres, so
 * the race stays bit-identical across engines (see HANDOFF → Determinism).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LINE_MARGIN, racingLine } from '../src/core/track/line';
import { Track } from '../src/core/track/track';

type LatLon = { lat: number; lon: number };
type V = { x: number; y: number };
interface OsmWay { type: string; id: number; tags?: Record<string, string>; geometry: LatLon[] }

export interface MapConfig {
  /** Shown in the viewer and on the scenario (`track.name` is the key). */
  title: string;
  /** Turn the map on screen (degrees, + = left / anticlockwise) so it looks the way the circuit is usually drawn; north-up otherwise. */
  rotate?: number;
  /** Loop ways in race order. */
  loop: number[];
  /** Pit lane ways in driving order (entry to exit). */
  pit: number[];
  /** Width in metres when the loop's ways carry no `width` tag, and where it came from. */
  width: number;
  widthSource: string;
  /** Gaussian sigma in metres (after the spline). */
  sigma: number;
  /** Mapping tolerance (m): the centreline is the smoothest path within ±this of the mapped one (0: off). */
  corridor?: number;
  /** Gaussian sigma (m) after the corridor step: the solver's path is smooth at corner scale but zigzags at 1 m. */
  after?: number;
  /** Start line: metres along the loop from the first loop way's first node. */
  start: number;
  startSource: string;
  /** The circuit's real turns: number, name if it has one, metres from the start line to the apex. */
  corners: { turn: string; name?: string; at: number }[];
}

export const MAPS: Record<string, MapConfig> = {
  monza: {
    title: 'Monza', rotate: 90,
    loop: [19842206, 179968242, 179968264, 179968220, 179968262, 179968245, 179968263, 179968229, 179968251, 179968230,
      179968252, 179968228, 1443867792, 1443867793, 179968254, 179968226, 179968249, 179968239, 179968257, 179968234],
    pit: [38168747],
    width: 11, widthSource: 'monzanet.it: 10–12 m (no width tags in OSM)',
    sigma: 0, corridor: 1.5, after: 3,
    start: 16, startSource: "the traced track's start line, carried over by fitting the trace onto the OSM loop",
    corners: [
      { turn: 'T1', name: 'Rettifilo', at: 920 },
      { turn: 'T2', at: 953 },
      { turn: 'T3', name: 'Curva Grande', at: 1435 },
      { turn: 'T4', name: 'Roggia', at: 2136 },
      { turn: 'T5', at: 2181 },
      { turn: 'T6', name: 'Lesmo 1', at: 2552 },
      { turn: 'T7', name: 'Lesmo 2', at: 2871 },
      { turn: 'T8', name: 'Ascari', at: 3947 },
      { turn: 'T9', at: 4050 },
      { turn: 'T10', at: 4135 },
      { turn: 'T11', name: 'Parabolica', at: 5166 },
    ],
  },
  yas: {
    title: 'Yas Marina', rotate: -90,
    loop: [168477013, 1469184731, 1469184732, 188337196, 1255169703, 1255169704],
    pit: [176695254, 176695255, 176695253],
    width: 13.5, widthSource: 'OSM area:highway outline (relation 18145580): median 13.5 m, 13–14 m on most of the lap, ~19 m at T5 and T9, ~11 m at T12',
    sigma: 0, corridor: 1.5, after: 3,
    start: 786, startSource: "the traced track's start line, carried over by fitting the trace onto the OSM loop",
    corners: [
      { turn: 'T1', at: 324 },
      { turn: 'T2', at: 566 },
      { turn: 'T3', at: 781 },
      { turn: 'T4', at: 970 },
      { turn: 'T5', name: 'Hairpin', at: 1380 },
      { turn: 'T6', name: 'Chicane', at: 2582 },
      { turn: 'T7', at: 2650 },
      { turn: 'T8', at: 2796 },
      { turn: 'T9', name: 'Banked turn', at: 3621 },
      { turn: 'T10', at: 4037 },
      { turn: 'T11', at: 4171 },
      { turn: 'T12', at: 4303 },
      { turn: 'T13', at: 4411 },
      { turn: 'T14', name: 'Hotel', at: 4534 },
      { turn: 'T15', at: 4834 },
      { turn: 'T16', at: 5054 },
    ],
  },
  laguna: {
    title: 'Laguna Seca', rotate: 90,
    loop: [10464852, 1315957508, 1315957507, 1315957502, 1315957506, 1315957503, 1315957504, 1315957505],
    pit: [109859349],
    width: 12, widthSource: 'no published figure or OSM outline: the FIA minimum for a permanent circuit',
    sigma: 0, corridor: 1.5, after: 3,
    start: 720, startSource: "the traced track's start line, carried over by fitting the trace onto the OSM loop",
    corners: [
      { turn: 'T1', at: 345 },
      { turn: 'T2', name: 'Andretti Hairpin', at: 622 },
      { turn: 'T3', at: 891 },
      { turn: 'T4', at: 1160 },
      { turn: 'T5', at: 1651 },
      { turn: 'T6', at: 2054 },
      { turn: 'T8', name: 'Corkscrew', at: 2571 },
      { turn: 'T8A', at: 2615 },
      { turn: 'T9', name: 'Rainey Curve', at: 2844 },
      { turn: 'T10', at: 3101 },
      { turn: 'T11', at: 3389 },
    ],
  },
  silverstone: {
    title: 'Silverstone', rotate: 90,
    loop: [55224167, 169854842, 169800226, 169800223, 169800225, 169848882, 169800224, 169800222, 169618242, 169618240,
      169618241, 169618245, 169609611, 169730588, 3571477, 169730585, 169730587, 169733768, 169730586, 430075118,
      169733766, 169733769, 169733770, 169848880, 169848884, 169848881, 55224168],
    pit: [227902927],
    width: 15, widthSource: 'OSM width tags (15 m on 3 ways); MotoGP circuit data: 15 m',
    sigma: 0, corridor: 1.5, after: 3,
    start: 74, startSource: "the traced track's start line, carried over by fitting the trace onto the OSM loop",
    corners: [
      { turn: 'T1', name: 'Abbey', at: 415 },
      { turn: 'T2', name: 'Farm', at: 633 },
      { turn: 'T3', name: 'Village', at: 903 },
      { turn: 'T4', name: 'The Loop', at: 1048 },
      { turn: 'T5', name: 'Aintree', at: 1255 },
      { turn: 'T6', name: 'Brooklands', at: 2008 },
      { turn: 'T7', name: 'Luffield', at: 2160 },
      { turn: 'T8', name: 'Woodcote', at: 2553 },
      { turn: 'T9', name: 'Copse', at: 3090 },
      { turn: 'T10', name: 'Maggotts', at: 3615 },
      { turn: 'T11', name: 'Becketts', at: 3724 },
      { turn: 'T12', at: 3889 },
      { turn: 'T13', at: 4027 },
      { turn: 'T14', name: 'Chapel', at: 4187 },
      { turn: 'T15', name: 'Stowe', at: 5072 },
      { turn: 'T16', name: 'Vale', at: 5526 },
      { turn: 'T17', name: 'Club', at: 5596 },
      { turn: 'T18', at: 5779 },
    ],
  },
};

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

/** Metres per degree at a latitude (WGS84 meridional and prime-vertical radii). */
function metresPerDegree(lat: number): { mx: number; my: number } {
  const a = 6378137, e2 = 6.69437999014e-3, p = (lat * Math.PI) / 180;
  const s = Math.sin(p), w = Math.sqrt(1 - e2 * s * s);
  const M = (a * (1 - e2)) / (w * w * w), N = a / w;
  return { mx: (N * Math.cos(p) * Math.PI) / 180, my: (M * Math.PI) / 180 };
}

function chain(ways: Map<number, OsmWay>, ids: number[], closed: boolean): { pts: LatLon[]; gaps: number[] } {
  const pts: LatLon[] = [];
  const gaps: number[] = [];
  for (const id of ids) {
    const w = ways.get(id);
    if (!w) throw new Error(`way ${id} is not in the OSM file`);
    const g = w.geometry;
    if (pts.length) {
      const a = pts[pts.length - 1], b = g[0];
      gaps.push(Math.hypot((a.lat - b.lat) * 111_000, (a.lon - b.lon) * 111_000 * Math.cos((a.lat * Math.PI) / 180)));
      pts.push(...g.slice(1));
    } else pts.push(...g);
  }
  if (closed) {
    const a = pts[pts.length - 1], b = pts[0];
    gaps.push(Math.hypot((a.lat - b.lat) * 111_000, (a.lon - b.lon) * 111_000 * Math.cos((a.lat * Math.PI) / 180)));
    pts.pop();
  }
  return { pts, gaps };
}

function centripetal(pts: V[], closed: boolean, perMetre = 4): V[] {
  const n = pts.length;
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const knot = (a: V, b: V) => Math.max(Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)), 1e-6);
  const out: V[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
    const steps = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) * perMetre));
    for (let k = 0; k < steps; k++) {
      const t = t1 + ((t2 - t1) * k) / steps;
      const L = (a: V, b: V, ta: number, tb: number): V => {
        const u = tb === ta ? 0 : (t - ta) / (tb - ta);
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      };
      const A1 = L(p0, p1, 0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
      const B1 = L(A1, A2, 0, t2), B2 = L(A2, A3, t1, t3);
      out.push(L(B1, B2, t1, t2));
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

function resample(pts: V[], closed: boolean, step = 1): V[] {
  const m = pts.length;
  const segs = closed ? m : m - 1;
  const cum = [0];
  for (let i = 0; i < segs; i++) {
    const b = pts[(i + 1) % m];
    cum.push(cum[i] + Math.hypot(b.x - pts[i].x, b.y - pts[i].y));
  }
  const total = cum[segs];
  const n = Math.max(4, Math.round(total / step));
  const h = total / n;
  const out: V[] = [];
  let seg = 0;
  for (let k = 0; k < (closed ? n : n + 1); k++) {
    const target = Math.min(k * h, total);
    while (seg < segs - 1 && cum[seg + 1] < target) seg++;
    const a = pts[seg], b = pts[(seg + 1) % m];
    const t = (target - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

function gauss(pts: V[], sigma: number, closed: boolean): V[] {
  if (sigma <= 0) return pts;
  const n = pts.length, r = Math.ceil(sigma * 3);
  const w: number[] = [];
  for (let k = -r; k <= r; k++) w.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  return pts.map((_, i) => {
    let x = 0, y = 0, s = 0;
    for (let k = -r; k <= r; k++) {
      let j = i + k;
      if (closed) j = ((j % n) + n) % n;
      else if (j < 0 || j >= n) continue;
      x += pts[j].x * w[k + r]; y += pts[j].y * w[k + r]; s += w[k + r];
    }
    return { x: x / s, y: y / s };
  });
}

/** The minimum-curvature path within ±eps of a closed 1 m polyline (the racing-line solver on a road 2·eps wide). */
function smoothest(pts: V[], eps: number): V[] {
  const t = new Track(pts, 2 * (eps + LINE_MARGIN));
  const p = racingLine(t, LINE_MARGIN);
  return Array.from({ length: p.n }, (_, i) => ({ x: p.xs[i], y: p.ys[i] }));
}

function length(pts: V[], closed: boolean): number {
  let L = 0;
  for (let i = 0; i < (closed ? pts.length : pts.length - 1); i++) {
    const b = pts[(i + 1) % pts.length];
    L += Math.hypot(b.x - pts[i].x, b.y - pts[i].y);
  }
  return L;
}

/** Curvature (1/m) at each sample of an evenly spaced closed loop, three-point circle over ±h samples. */
export function curvatures(pts: V[], h = 3): number[] {
  const n = pts.length;
  return pts.map((b, i) => {
    const a = pts[(i - h + n) % n], c = pts[(i + h) % n];
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const d = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y) * Math.hypot(c.x - a.x, c.y - a.y);
    return d > 0 ? (2 * cross) / d : 0;
  });
}

/** Nearest point on a closed loop: its arc length and signed offset (left positive). */
export function project(loop: V[], p: V): { s: number; d: number } {
  const n = loop.length, L = length(loop, true);
  let best = Infinity, bs = 0, bd = 0, run = 0;
  for (let i = 0; i < n; i++) {
    const a = loop[i], b = loop[(i + 1) % n];
    const ex = b.x - a.x, ey = b.y - a.y, l2 = ex * ex + ey * ey, l = Math.sqrt(l2);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / l2));
    const qx = a.x + ex * t, qy = a.y + ey * t, dist = Math.hypot(p.x - qx, p.y - qy);
    if (dist < best) { best = dist; bs = run + l * t; bd = (ex * (p.y - a.y) - ey * (p.x - a.x)) / l; }
    run += l;
  }
  return { s: ((bs % L) + L) % L, d: bd };
}

export interface BuiltMap {
  name: string;
  title: string;
  width: number;
  length: number;
  points: V[];
  pit: V[];
  pitEntry: { s: number; d: number };
  pitExit: { s: number; d: number };
  rawLength: number;
  gaps: number[];
  widthTags: { width: number; metres: number }[];
  /** Where each loop way starts, metres along the loop (from the start line). */
  wayStarts: { id: number; name: string; s: number }[];
  /** Map a raw OSM point into this map's frame (projection, rotation and length scaling). */
  place: (p: LatLon) => V;
}

export function buildMap(name: string, override: Partial<MapConfig> = {}): BuiltMap {
  const cfg = { ...MAPS[name], ...override };
  const raw = JSON.parse(readFileSync(join(ROOT, 'tracks/osm', `${name}.json`), 'utf8')) as { elements: OsmWay[] };
  const ways = new Map(raw.elements.filter((e) => e.type === 'way').map((w) => [w.id, w]));
  const loop = chain(ways, cfg.loop, true);
  const pit = chain(ways, cfg.pit, false);
  const lat0 = loop.pts.reduce((a, p) => a + p.lat, 0) / loop.pts.length;
  const lon0 = loop.pts.reduce((a, p) => a + p.lon, 0) / loop.pts.length;
  const { mx, my } = metresPerDegree(lat0);
  const rot = ((cfg.rotate ?? 0) * Math.PI) / 180, cr = Math.cos(rot), sr = Math.sin(rot);
  const xy = (p: LatLon): V => {
    const x = (p.lon - lon0) * mx, y = (p.lat - lat0) * my;
    return { x: x * cr - y * sr, y: x * sr + y * cr };
  };
  const nodes = loop.pts.map(xy);
  const rawLength = length(nodes, true);
  const widthTags = cfg.loop.flatMap((id) => {
    const w = ways.get(id)!;
    const v = Number(w.tags?.width);
    return Number.isFinite(v) && v > 0 ? [{ width: v, metres: length(w.geometry.map(xy), false) }] : [];
  });
  let pts = gauss(resample(centripetal(nodes, true), true, 1), cfg.sigma, true);
  if (cfg.corridor) pts = gauss(smoothest(pts, cfg.corridor), cfg.after ?? 0, true);
  // The smoothest path cuts each corner's inside by up to the tolerance, so the lap comes out a
  // little short (0.2–0.6%): scale it back to the mapped length, about the centre (radii move
  // by the same fraction). The pit lane and way positions get the same scaling.
  const k = length(resample(centripetal(nodes, true), true, 1), true) / length(pts, true);
  const scale = (p: V): V => ({ x: p.x * k, y: p.y * k });
  pts = pts.map(scale);
  // Start at the start line.
  const L0 = length(pts, true);
  const start = ((cfg.start % L0) + L0) % L0;
  let i0 = 0;
  for (let i = 0, run = 0; i < pts.length; i++) {
    if (run >= start) { i0 = i; break; }
    const b = pts[(i + 1) % pts.length];
    run += Math.hypot(b.x - pts[i].x, b.y - pts[i].y);
  }
  pts = [...pts.slice(i0), ...pts.slice(0, i0)];
  // Nobody races on the pit lane yet (phase G): a light Gaussian is enough to take the node kinks out.
  const pitPts = gauss(resample(centripetal(pit.pts.map(xy), false), false, 1), 2, false).map(scale);
  return {
    name, title: cfg.title, width: cfg.width, length: length(pts, true), points: pts, pit: pitPts,
    pitEntry: project(pts, pitPts[0]), pitExit: project(pts, pitPts[pitPts.length - 1]),
    rawLength, gaps: loop.gaps, widthTags,
    wayStarts: cfg.loop.map((id) => { const w = ways.get(id)!; return { id, name: w.tags?.name ?? '', s: project(pts, scale(xy(w.geometry[0]))).s }; }),
    place: (p) => scale(xy(p)),
  };
}

function round2(v: number): number { return Math.round(v * 100) / 100; }

function writeMap(m: BuiltMap): void {
  const cfg = MAPS[m.name];
  const flat = (a: V[]) => a.flatMap((p) => [round2(p.x), round2(p.y)]);
  const body = {
    name: m.name,
    title: m.title,
    attribution: '© OpenStreetMap contributors (ODbL)',
    source: { loopWays: cfg.loop, pitWays: cfg.pit, corridor: cfg.corridor, after: cfg.after, rotate: cfg.rotate ?? 0, width: cfg.widthSource, start: cfg.startSource },
    width: m.width,
    points: flat(m.points),
    pit: { points: flat(m.pit) },
    corners: cfg.corners,
  };
  const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12);
  const dir = join(ROOT, 'src/core/track/maps');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${m.name}.json`), JSON.stringify({ hash, ...body }) + '\n');
}

function report(m: BuiltMap): void {
  const k = curvatures(m.points);
  let kmax = 0;
  for (const v of k) kmax = Math.max(kmax, Math.abs(v));
  const tagged = m.widthTags.reduce((a, t) => a + t.metres, 0);
  console.log(`${m.name}: ${m.length.toFixed(0)} m (nodes ${m.rawLength.toFixed(0)} m), width ${m.width}, tightest ${(1 / kmax).toFixed(1)} m,` +
    ` chain gaps max ${Math.max(...m.gaps).toFixed(2)} m, width tags on ${tagged.toFixed(0)} m` +
    (tagged ? ` (avg ${(m.widthTags.reduce((a, t) => a + t.width * t.metres, 0) / tagged).toFixed(1)} m)` : ''));
  console.log(`  pit ${length(m.pit, false).toFixed(0)} m: entry s=${m.pitEntry.s.toFixed(0)} d=${m.pitEntry.d.toFixed(1)}, exit s=${m.pitExit.s.toFixed(0)} d=${m.pitExit.d.toFixed(1)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const dry = args.includes('--report');
  const names = args.filter((a) => !a.startsWith('--'));
  for (const name of names.length ? names : Object.keys(MAPS)) {
    const m = buildMap(name);
    report(m);
    if (!dry) writeMap(m);
  }
}
