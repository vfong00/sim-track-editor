/**
 * Build the real-map tracks (phase F) from OpenStreetMap ways saved in `tracks/osm/<name>.json`
 * (Overpass answers: `way[highway=raceway]` and `way[raceway]` in a box round the circuit, `out
 * tags geom`). The raw files are data: this script only parses them.
 *
 *   npx tsx scripts/osm-track.ts [name ...]          build src/core/track/maps/<name>.json
 *   npx tsx scripts/osm-track.ts --report [name ...] print lengths, radii, pit joins; write nothing
 *   npx tsx scripts/osm-track.ts --geojson <out> <name>  write a street loop's mapped centreline in lat/lon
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
interface OsmWay { type: string; id: number; tags?: Record<string, string>; nodes?: number[]; geometry: LatLon[] }

export interface MapConfig {
  /** Shown in the viewer and on the scenario (`track.name` is the key). */
  title: string;
  /** Turn the map on screen (degrees, + = left / anticlockwise) so it looks the way the circuit is usually drawn; north-up otherwise. */
  rotate?: number;
  /** The OSM answer in `tracks/osm/` (default: the map's name). */
  osm?: string;
  /** Loop ways in race order (a circuit's ways, each drawn in the race direction). */
  loop?: number[];
  /** Or, for streets: the roads' names in race order, routed node to node by `routeLoop`. */
  route?: string[];
  /** Pit lane ways in driving order (entry to exit); empty for none. */
  pit: number[];
  /**
   * Streets: a divided road raced as one (both carriageways and the island between them are
   * road). The loop runs on the middle where the other carriageway is within `max` metres
   * (centre to centre), on its own carriageway where they're further apart; `oneway` is ignored.
   */
  merge?: { road: string; max: number };
  /** Streets: link one road to the next across a median where they come within this many metres without sharing a node (see `routeLoop`). */
  junctionGap?: number;
  /** Streets: round every corner tighter than this (centreline radius, m) into an arc of it: OSM draws a junction as two centrelines meeting at a point. */
  minRadius?: number;
  /** A pit lane that isn't on the map, placed by hand: from `from` to `to` (metres from the start line, wrapping), `offset` metres to the left (+) or right (−) of the centreline, `ramp` metres to get there. */
  pitLane?: { from: number; to: number; offset: number; ramp: number; source: string };
  /** Width in metres when the loop's ways carry no `width` tag, and where it came from. */
  width: number;
  widthSource: string;
  /**
   * Width along the lap (phase J): `outline` casts each point's normals onto an `area:highway`
   * multipolygon (file in `tracks/osm/`, relation id), each side capped at `maxHalf`; `lanes`
   * takes streets' widths from their lanes (`roadWidth`, merged across a divided road), half each
   * side. Either way each side is then a lower envelope changing by at most `EDGE_TAPER` a metre.
   */
  edges?: { outline?: { osm: string; relation: number; maxHalf: number }; lanes?: true };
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
    edges: { outline: { osm: 'yas-area', relation: 18145580, maxHalf: 11 } },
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
  verona: {
    title: 'Epic Hyperway', osm: 'verona',
    route: ['Hubble Road', 'Milky Way', 'Epic Lane', 'Northern Lights Road'],
    merge: { road: 'Northern Lights Road', max: 30 },
    minRadius: 10,
    pit: [],
    pitLane: { from: 5444, to: 270, offset: -14, ramp: 60, source: 'invented: no pit lane on these streets; placed by hand beside the Epic Lane straight, on the outside' },
    width: 11, widthSource: 'the lap\'s mean road width from OSM lanes (3.6 m a lane, 1.5 m a bike lane; no width tags): 7.2 m on Hubble, Milky Way and Epic (wider at turn lanes), 15–28 m on Northern Lights with both carriageways and the island merged; 11.1 m mean',
    edges: { lanes: true },
    sigma: 0, corridor: 1.5, after: 3,
    start: 3150, startSource: 'chosen: the middle of the Epic Lane straight (the longest), between the invented pit lane\'s ends',
    // Invented numbering (no real circuit): every corner the race counts, in lap order; the
    // junctions named, the rest named by the user (local names, 2026-11-30).
    // Kinks the race also counts as corners take the turn before them and a letter (as Laguna's T8A).
    corners: [
      { turn: 'T18B', at: 285 },
      { turn: 'T18C', at: 434 },
      { turn: 'T1', name: 'Northern Lights', at: 496 },
      { turn: 'T2', name: 'The Split', at: 733 },
      // Phase J: on the real widths (7.2 m where the loop keeps one carriageway) the line finds
      // these bends' apexes further on, and two kinks on Milky Way and one on Epic Lane.
      { turn: 'T2A', at: 856 },
      { turn: 'T3', name: 'Staff Park B', at: 1348 },
      { turn: 'T3A', at: 1632 },
      { turn: 'T4', name: 'Jabberwocky', at: 1909 },
      { turn: 'T4A', at: 2535 },
      { turn: 'T5', name: 'Hubble', at: 2612 },
      { turn: 'T6', name: 'Baby Corkscrew', at: 2879 },
      { turn: 'T6A', at: 2994 },
      { turn: 'T7', name: 'Overflow', at: 3132 },
      { turn: 'T8', at: 3247 },
      { turn: 'T9', name: 'Hubble Bend', at: 3436 },
      { turn: 'T10', name: 'Abyss', at: 3497 },
      { turn: 'T10A', at: 3674 },
      { turn: 'T10B', at: 3945 },
      { turn: 'T11', name: 'Deep Space', at: 4019 },
      { turn: 'T12', name: 'UGM', at: 4328 },
      { turn: 'T13', name: 'Milky Way', at: 4568 },
      { turn: 'T14', at: 4740 },
      { turn: 'T15', name: 'Barn', at: 4871 },
      { turn: 'T16', at: 5008 },
      { turn: 'T17', at: 5107 },
      { turn: 'T18', name: 'Epic', at: 5163 },
      { turn: 'T18A', at: 5422 },
    ],
  },
  // The same loop at the real road limits (F2, the user's ask: a hotlap map): each road's own
  // carriageway as mapped (Northern Lights northbound, not merged), the narrowest real width,
  // real junction corners, no pit lane. One width for the lap, so it's the narrowest everywhere.
  'verona-strict': {
    title: 'Epic Hyperway (road limits)', osm: 'verona',
    route: ['Hubble Road', 'Milky Way', 'Epic Lane', 'Northern Lights Road'],
    junctionGap: 30,
    minRadius: 10,
    pit: [],
    width: 7.2, widthSource: 'each carriageway’s own width from OSM lanes along the lap (phase J; 3.6 m a lane): 3.6 m where Northern Lights Road northbound has one lane, 7.2 m on most streets; the median, 7.2 m, if the scenario sets no width (before J: 3.6 m everywhere, the narrowest)',
    edges: { lanes: true },
    sigma: 0, corridor: 1.5, after: 3,
    start: 3154, startSource: "verona's start line (the middle of the Epic Lane straight), projected onto this loop",
    // Verona's turns where this loop has them; at 3.6 m every wiggle is a corner the race counts,
    // so the extras take the turn before them and a letter (as Laguna's T8A).
    corners: [
      { turn: 'T18B', at: 269 },
      { turn: 'T18C', at: 436 },
      { turn: 'T1', name: 'Northern Lights', at: 514 },
      { turn: 'T2', name: 'The Split', at: 859 },
      { turn: 'T3', name: 'Staff Park B', at: 1364 },
      { turn: 'T3A', at: 1730 },
      { turn: 'T3B', at: 1814 },
      { turn: 'T4', name: 'Jabberwocky', at: 1925 },
      { turn: 'T4A', at: 2564 },
      { turn: 'T5', name: 'Hubble', at: 2627 },
      { turn: 'T6', name: 'Baby Corkscrew', at: 2859 },
      { turn: 'T6A', at: 2934 }, // phase J: found on the carriageway's real width
      { turn: 'T6B', at: 3018 },
      { turn: 'T6C', at: 3045 },
      { turn: 'T6D', at: 3064 },
      { turn: 'T7', name: 'Overflow', at: 3151 },
      { turn: 'T8', at: 3274 },
      { turn: 'T9', name: 'Hubble Bend', at: 3457 },
      { turn: 'T10', name: 'Abyss', at: 3504 },
      { turn: 'T10A', at: 3601 },
      { turn: 'T10B', at: 3686 },
      { turn: 'T10C', at: 3966 },
      { turn: 'T11', name: 'Deep Space', at: 4029 },
      { turn: 'T11A', at: 4129 },
      { turn: 'T12', name: 'UGM', at: 4341 },
      { turn: 'T13', name: 'Milky Way', at: 4591 },
      { turn: 'T14', at: 4776 },
      { turn: 'T15', name: 'Barn', at: 4929 },
      { turn: 'T16', at: 5018 },
      { turn: 'T17', at: 5125 },
      { turn: 'T18', name: 'Epic', at: 5180 },
      { turn: 'T18A', at: 5435 },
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

/**
 * Width in metres of an OSM road way: its `width` tag, or lanes × `LANE_WIDTH` plus `BIKE_LANE`
 * for each painted cycle lane (`lanes` counts this carriageway: both directions on a two-way way,
 * one on a `oneway`; untagged: one lane a direction). Kerb to kerb is a little more (gutters).
 */
export const LANE_WIDTH = 3.6; // 12 ft, the US standard lane
export const BIKE_LANE = 1.5; // 5 ft, the usual US painted bike lane
export function roadWidth(w: OsmWay): { width: number; from: 'width' | 'lanes' | 'default' } {
  const t = w.tags ?? {};
  const tag = Number.parseFloat(t.width ?? '');
  if (Number.isFinite(tag) && tag > 0) return { width: tag, from: 'width' };
  const bikes = t['cycleway:both'] === 'lane' ? 2 : (t['cycleway:left'] === 'lane' ? 1 : 0) + (t['cycleway:right'] === 'lane' ? 1 : 0) + (t.cycleway === 'lane' ? (isOneway(w) ? 1 : 2) : 0);
  const lanes = Number.parseInt(t.lanes ?? '', 10);
  if (Number.isFinite(lanes) && lanes > 0) return { width: lanes * LANE_WIDTH + bikes * BIKE_LANE, from: 'lanes' };
  return { width: (isOneway(w) ? 1 : 2) * LANE_WIDTH + bikes * BIKE_LANE, from: 'default' };
}

function isOneway(w: OsmWay): boolean {
  const o = w.tags?.oneway;
  return o === 'yes' || o === 'true' || o === '1' || o === '-1' || w.tags?.junction === 'roundabout';
}

/** One stretch of a routed loop on one OSM way, in driving order. */
export interface RouteRun { id: number; name: string; from: number; metres: number; /** Index of its first node in the loop. */ node: number }

/**
 * A street loop from named roads (F2): city streets come as many ways sharing nodes, so follow
 * the roads node to node, junction to junction, in the order given, and back to the start. The
 * shortest such loop over the node graph, obeying `oneway` (the race runs on the carriageway
 * traffic uses in that direction). Needs `out body` (node ids). Returns the loop's nodes (not
 * repeating the first) and the ways it uses, in order. `linkCost`: how many times its length a
 * `gap` link counts for: at 1 a link also cuts the corner at a junction the map does draw.
 */
export function routeLoop(ways: OsmWay[], names: string[], twoWay: string[] = [], gap = 0, linkCost = 1): { pts: LatLon[]; nodes: number[]; runs: RouteRun[] } {
  const road = (w: OsmWay) => names.findIndex((n) => n.toLowerCase() === (w.tags?.name ?? '').toLowerCase());
  /** `jump`: a straight link across an intersection the map draws as separate carriageways (from road `jump` to road `road`). */
  type Edge = { to: number; road: number; way: number; len: number; jump?: number };
  const adj = new Map<number, Edge[]>(), pos = new Map<number, LatLon>();
  const add = (a: number, e: Edge) => { if (!adj.has(a)) adj.set(a, []); adj.get(a)!.push(e); };
  const metres = (a: LatLon, b: LatLon) => { const { mx, my } = metresPerDegree(a.lat); return Math.hypot((b.lon - a.lon) * mx, (b.lat - a.lat) * my); };
  for (const w of ways) {
    const r = road(w);
    if (r < 0 || !w.nodes) continue;
    const free = twoWay.some((n) => n.toLowerCase() === (w.tags?.name ?? '').toLowerCase());
    const back = !free && w.tags?.oneway === '-1', fwdOnly = !free && isOneway(w) && !back;
    w.nodes.forEach((n, i) => pos.set(n, w.geometry[i]));
    for (let i = 1; i < w.nodes.length; i++) {
      const a = w.nodes[i - 1], b = w.nodes[i], len = metres(w.geometry[i - 1], w.geometry[i]);
      if (!back) add(a, { to: b, road: r, way: w.id, len });
      if (!fwdOnly) add(b, { to: a, road: r, way: w.id, len });
    }
  }
  const last = names.length - 1;
  // Where a road meets the next across a divided road's median (the map draws the carriageways
  // apart and the crossing isn't a named way): link nodes of one road to the next road's nodes
  // within `gap` metres.
  if (gap > 0) {
    const members: { n: number; r: number; way: number }[] = [];
    for (const w of ways) { const r = road(w); if (r >= 0 && w.nodes) for (const n of w.nodes) members.push({ n, r, way: w.id }); }
    for (const a of members) for (const b of members) {
      if (b.r !== (a.r + 1) % names.length || a.n === b.n) continue;
      const len = metres(pos.get(a.n)!, pos.get(b.n)!);
      if (len <= gap) add(a.n, { to: b.n, road: b.r, way: b.way, len, jump: a.r });
    }
  }
  const roadsAt = (n: number) => new Set((adj.get(n) ?? []).map((e) => e.road));
  // Start where the last road meets the first; Dijkstra over (node, which road we're on), moving
  // on to the next road only at a junction with it.
  const starts = [...adj.keys()].filter((n) => roadsAt(n).has(0) && [...adj.values()].some((es) => es.some((e) => e.to === n && (e.road === last || e.jump === last))));
  let best: { len: number; path: Edge[] } | null = null;
  for (const s0 of starts) {
    const key = (n: number, k: number) => `${n}|${k}`;
    const dist = new Map<string, number>([[key(s0, 0), 0]]);
    const prev = new Map<string, { from: string; e: Edge }>();
    const queue: [number, number, number][] = [[0, s0, 0]];
    while (queue.length) {
      queue.sort((a, b) => a[0] - b[0]);
      const [d, n, k] = queue.shift()!;
      if (d > dist.get(key(n, k))!) continue;
      if (n === s0 && k === last && d > 0) {
        if (!best || d < best.len) {
          const path: Edge[] = [];
          for (let c = key(n, k); prev.has(c); c = prev.get(c)!.from) path.unshift(prev.get(c)!.e);
          best = { len: d, path };
        }
        break;
      }
      for (const e of adj.get(n) ?? []) {
        const k2 = e.jump === undefined && e.road === k ? k : e.road === k + 1 && (e.jump === undefined || e.jump === k) ? k + 1
          : k === last && e.jump === last && e.to === s0 ? last : -1;
        if (k2 < 0) continue;
        const nd = d + e.len * (e.jump === undefined ? 1 : linkCost), kk = key(e.to, k2);
        if (!dist.has(kk) || nd < dist.get(kk)!) { dist.set(kk, nd); prev.set(kk, { from: key(n, k), e }); queue.push([nd, e.to, k2]); }
      }
    }
  }
  if (!best) throw new Error(`no loop along ${names.join(' → ')} in this direction (check oneway tags and junctions)`);
  const nodes = best.path.map((e) => e.to);
  nodes.unshift(nodes.pop()!);
  const byId = new Map(ways.map((w) => [w.id, w]));
  const runs: RouteRun[] = [];
  let run = 0;
  best.path.forEach((e, i) => {
    const r = runs[runs.length - 1];
    if (r && r.id === e.way) r.metres += e.len;
    else runs.push({ id: e.way, name: byId.get(e.way)?.tags?.name ?? '', from: run, metres: e.len, node: i });
    run += e.len;
  });
  return { pts: nodes.map((n) => pos.get(n)!), nodes, runs };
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
  pitEntry: { s: number; d: number } | null;
  pitExit: { s: number; d: number } | null;
  rawLength: number;
  gaps: number[];
  widthTags: { width: number; metres: number }[];
  /** Streets: the road's width at each 1 m point before smoothing (real lanes, or merged across a divided road). */
  widths?: number[];
  /** Phase J: half-widths left and right of each point (race direction), where the map has width data (`MapConfig.edges`). */
  edges?: { left: number[]; right: number[] };
  /** Where each loop way starts, metres along the loop (from the start line). */
  wayStarts: { id: number; name: string; s: number }[];
  /** Map a raw OSM point into this map's frame (projection, rotation and length scaling). */
  place: (p: LatLon) => V;
}

/**
 * Move the loop onto the middle of a divided road (F2): where a point on `road` has the other
 * carriageway (`others`, segments) running beside it in the same line within `max` m, shift it
 * halfway across, fading out over the last 10 m. Returns the points and, per point, the merged
 * width (`sep` + both carriageways' widths averaged) or NaN where unchanged.
 */
function mergeCarriageways(pts: V[], onRoad: boolean[], selfWidth: number[], others: { a: V; b: V; width: number }[], max: number): { pts: V[]; width: number[] } {
  const n = pts.length, fade = 10;
  const width = new Array<number>(n).fill(NaN);
  const out = pts.map((p, i) => {
    if (!onRoad[i]) return p;
    const a = pts[(i - 3 + n) % n], b = pts[(i + 3) % n];
    const hx = b.x - a.x, hy = b.y - a.y, hl = Math.hypot(hx, hy) || 1;
    let best = Infinity, q: V = p, ow = 0;
    for (const s of others) {
      const ex = s.b.x - s.a.x, ey = s.b.y - s.a.y, l = Math.hypot(ex, ey);
      if (l < 1e-6 || Math.abs((ex * hx + ey * hy) / (l * hl)) < 0.9) continue; // not running alongside
      const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * ex + (p.y - s.a.y) * ey) / (l * l)));
      const qx = s.a.x + ex * t, qy = s.a.y + ey * t, d = Math.hypot(p.x - qx, p.y - qy);
      if (d < best) { best = d; q = { x: qx, y: qy }; ow = s.width; }
    }
    const w = Math.max(0, Math.min(1, (max - best) / fade));
    if (w <= 0) return p;
    width[i] = w * (best + (selfWidth[i] + ow) / 2) + (1 - w) * selfWidth[i];
    return { x: p.x + ((q.x - p.x) * w) / 2, y: p.y + ((q.y - p.y) * w) / 2 };
  });
  return { pts: out, width };
}

/**
 * Round every corner of a closed 1 m loop tighter than `R` (F2: junctions, where OSM's
 * centrelines meet at a point) into a circular arc of radius R between the straight-ish lines
 * in and out of it. Returns the loop resampled at 1 m.
 */
function filletCorners(pts: V[], R: number): V[] {
  const n = pts.length;
  const k = curvatures(pts, 3);
  const tight = k.map((v) => Math.abs(v) > 1 / R);
  // Clusters of tight points (joined across gaps under 6 m), as [first, last] indices.
  const clusters: [number, number][] = [];
  let s0 = tight.findIndex((t) => !t);
  if (s0 < 0) return pts;
  for (let j = 1; j <= n; j++) {
    const i = (s0 + j) % n;
    if (!tight[i]) continue;
    const last = clusters[clusters.length - 1];
    if (last && (i - last[1] + n) % n <= 6) last[1] = i; else clusters.push([i, i]);
  }
  const at = (i: number) => pts[((i % n) + n) % n];
  const repl: { from: number; to: number; arc: V[] }[] = [];
  for (const [a, b0] of clusters) {
    const b = b0 < a ? b0 + n : b0, c = Math.round((a + b) / 2), L = Math.ceil((b - a) / 2) + 6;
    const pIn = at(c - L - 12), qIn = at(c - L), pOut = at(c + L), qOut = at(c + L + 12);
    let hx = qIn.x - pIn.x, hy = qIn.y - pIn.y; const hl = Math.hypot(hx, hy); hx /= hl; hy /= hl;
    let ox = qOut.x - pOut.x, oy = qOut.y - pOut.y; const ol = Math.hypot(ox, oy); ox /= ol; oy /= ol;
    const cross = hx * oy - hy * ox, theta = Math.atan2(cross, hx * ox + hy * oy);
    if (Math.abs(theta) < (20 * Math.PI) / 180) continue;
    // Intersection of the line in (through qIn) and the line out (through pOut).
    const t1 = ((pOut.x - qIn.x) * oy - (pOut.y - qIn.y) * ox) / cross;
    const X = { x: qIn.x + hx * t1, y: qIn.y + hy * t1 };
    const tl = R * Math.tan(Math.abs(theta) / 2);
    const Tin = { x: X.x - hx * tl, y: X.y - hy * tl }, Tout = { x: X.x + ox * tl, y: X.y + oy * tl };
    const side = Math.sign(theta); // + = left turn: the centre is to the left of the heading
    const C = { x: Tin.x - hy * R * side, y: Tin.y + hx * R * side };
    const a0 = Math.atan2(Tin.y - C.y, Tin.x - C.x), steps = Math.max(2, Math.ceil(R * Math.abs(theta)));
    const arc: V[] = [];
    for (let j = 0; j <= steps; j++) { const u = a0 + (theta * j) / steps; arc.push({ x: C.x + R * Math.cos(u), y: C.y + R * Math.sin(u) }); }
    // The loop points the arc replaces: nearest to its ends, searched around the corner.
    const near = (p: V, lo: number, hi: number) => { let bi = lo, bd = Infinity; for (let i = lo; i <= hi; i++) { const q = at(i), d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; bi = i; } } return bi; };
    repl.push({ from: near(Tin, c - L - 60, c), to: near(Tout, c, c + L + 60), arc });
  }
  // Rebuild the loop: walk once round, splicing each arc in place of the points it replaces.
  repl.sort((p, q) => ((p.from % n) + n) % n - ((q.from % n) + n) % n);
  const out: V[] = [];
  const skip = new Uint8Array(n);
  const startAt = new Map<number, V[]>();
  for (const r of repl) {
    for (let i = r.from; i <= r.to; i++) skip[((i % n) + n) % n] = 1;
    startAt.set(((r.from % n) + n) % n, r.arc);
  }
  for (let i = 0; i < n; i++) {
    const arc = startAt.get(i);
    if (arc) out.push(...arc);
    else if (!skip[i]) out.push(pts[i]);
  }
  return resample(out, true, 1);
}

/** An invented pit lane beside the loop (F2): the centreline offset sideways, easing out and back over `ramp` metres. */
function inventPit(pts: V[], lane: NonNullable<MapConfig['pitLane']>): V[] {
  const n = pts.length;
  const span = (((lane.to - lane.from) % n) + n) % n;
  const out: V[] = [];
  const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : (1 - Math.cos(Math.PI * u)) / 2);
  for (let j = 0; j <= span; j++) {
    const i = Math.round(lane.from + j) % n;
    const a = pts[(i - 2 + n) % n], b = pts[(i + 2) % n];
    const hx = b.x - a.x, hy = b.y - a.y, hl = Math.hypot(hx, hy);
    const d = lane.offset * Math.min(ease(j / lane.ramp), ease((span - j) / lane.ramp));
    out.push({ x: pts[i].x - (hy / hl) * d, y: pts[i].y + (hx / hl) * d });
  }
  return out;
}

export function buildMap(name: string, override: Partial<MapConfig> = {}): BuiltMap {
  const cfg = { ...MAPS[name], ...override };
  const raw = JSON.parse(readFileSync(join(ROOT, 'tracks/osm', `${cfg.osm ?? name}.json`), 'utf8')) as { elements: OsmWay[] };
  const ways = new Map(raw.elements.filter((e) => e.type === 'way').map((w) => [w.id, w]));
  const routed = cfg.route ? routeLoop([...ways.values()], cfg.route, cfg.merge ? [cfg.merge.road] : [], cfg.junctionGap ?? 0) : null;
  const loop = routed ? { pts: routed.pts, gaps: [0] } : chain(ways, cfg.loop ?? [], true);
  const pit = cfg.pit.length ? chain(ways, cfg.pit, false) : null;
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
  const widthTags = routed
    ? routed.runs.map((r) => ({ width: roadWidth(ways.get(r.id)!).width, metres: r.metres }))
    : (cfg.loop ?? []).flatMap((id) => {
      const w = ways.get(id)!;
      const v = Number(w.tags?.width);
      return Number.isFinite(v) && v > 0 ? [{ width: v, metres: length(w.geometry.map(xy), false) }] : [];
    });
  let pts = gauss(resample(centripetal(nodes, true), true, 1), cfg.sigma, true);
  let widths: number[] | undefined;
  let widthPts: V[] = [];
  if (routed) {
    // Each 1 m point's way: the nearest node's run.
    const runAt: number[] = [];
    routed.runs.forEach((r, j) => { const end = j + 1 < routed.runs.length ? routed.runs[j + 1].node : nodes.length; for (let i = r.node; i < end; i++) runAt[i] = j; });
    const wayOf = pts.map((p) => { let bi = 0, bd = Infinity; nodes.forEach((q, i) => { const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (d < bd) { bd = d; bi = i; } }); return ways.get(routed.runs[runAt[bi]].id)!; });
    widths = wayOf.map((w) => roadWidth(w).width);
    if (cfg.merge) {
      const m = cfg.merge, on = (w: OsmWay) => (w.tags?.name ?? '').toLowerCase() === m.road.toLowerCase();
      const used = new Set(routed.runs.map((r) => r.id));
      const others = [...ways.values()].filter((w) => on(w) && !used.has(w.id)).flatMap((w) => {
        const g = w.geometry.map(xy), width = roadWidth(w).width;
        return g.slice(1).map((b, i) => ({ a: g[i], b, width }));
      });
      const merged = mergeCarriageways(pts, wayOf.map(on), widths, others, m.max);
      widths = merged.width.map((v, i) => (Number.isNaN(v) ? widths![i] : v));
      pts = resample(gauss(merged.pts, 4, true), true, 1); // the shift fades in over 10 m: smooth its ends
    }
    widthPts = pts;
    if (cfg.minRadius) pts = filletCorners(pts, cfg.minRadius);
  }
  const before = routed ? length(pts, true) : length(resample(centripetal(nodes, true), true, 1), true);
  if (cfg.corridor) pts = gauss(smoothest(pts, cfg.corridor), cfg.after ?? 0, true);
  // The smoothest path cuts each corner's inside by up to the tolerance, so the lap comes out a
  // little short (0.2–0.6%): scale it back to the mapped length, about the centre (radii move
  // by the same fraction). The pit lane and way positions get the same scaling.
  const k = before / length(pts, true);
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
  const pitPts = pit ? gauss(resample(centripetal(pit.pts.map(xy), false), false, 1), 2, false).map(scale)
    : cfg.pitLane ? inventPit(pts, cfg.pitLane) : [];
  const hasPit = pitPts.length > 1;
  let edges: { left: number[]; right: number[] } | undefined;
  if (cfg.edges?.outline) {
    const o = cfg.edges.outline;
    const area = JSON.parse(readFileSync(join(ROOT, 'tracks/osm', `${o.osm}.json`), 'utf8')) as { elements: { id: number; members?: { geometry?: LatLon[] }[] }[] };
    const rel = area.elements.find((e) => e.id === o.relation);
    if (!rel?.members) throw new Error(`${name}: no outline relation ${o.relation} in ${o.osm}.json`);
    const segs = rel.members.flatMap((mm) => { const g = (mm.geometry ?? []).map((p) => scale(xy(p))); return g.slice(1).map((b, i) => ({ a: g[i], b })); });
    const raw = outlineEdges(pts, segs, o.maxHalf);
    // The width tapers; the road's middle (the OSM centreline wanders inside the outline by
    // metres) is only smoothed. Each side is then the middle ± half the width.
    const L = runningMedian(raw.left, OUTLINE_MEDIAN), R = runningMedian(raw.right, OUTLINE_MEDIAN);
    const width = taperEnvelope(L.map((l, i) => l + R[i]), 2 * EDGE_TAPER);
    const mid = runningMean(L.map((l, i) => (l - R[i]) / 2), OUTLINE_MID);
    edges = { left: width.map((w, i) => round2(w / 2 + mid[i])), right: width.map((w, i) => round2(w / 2 - mid[i])) };
  } else if (cfg.edges?.lanes && widths) {
    // Each final point takes the width of the nearest point the widths were worked out on.
    const src = widthPts.map(scale), w = widths;
    const half = pts.map((p) => { let bi = 0, bd = Infinity; for (let i = 0; i < src.length; i++) { const d = (src[i].x - p.x) ** 2 + (src[i].y - p.y) ** 2; if (d < bd) { bd = d; bi = i; } } return w[bi] / 2; });
    edges = { left: taperEnvelope(half), right: taperEnvelope(half) };
  }
  return {
    widths, edges,
    name, title: cfg.title, width: cfg.width, length: length(pts, true), points: pts, pit: pitPts,
    pitEntry: hasPit ? project(pts, pitPts[0]) : null, pitExit: hasPit ? project(pts, pitPts[pitPts.length - 1]) : null,
    rawLength, gaps: loop.gaps, widthTags,
    wayStarts: routed
      ? routed.runs.map((r) => ({ id: r.id, name: r.name, s: project(pts, scale(xy(loop.pts[r.node]))).s }))
      : (cfg.loop ?? []).map((id) => { const w = ways.get(id)!; return { id, name: w.tags?.name ?? '', s: project(pts, scale(xy(w.geometry[0]))).s }; }),
    place: (p) => scale(xy(p)),
  };
}

/**
 * Most a road edge moves in or out per metre along the lap as the road widens or narrows (phase
 * J): 1 m in 20 m (the width at twice that). An outline's road middle moves by its smoothing alone.
 */
export const EDGE_TAPER = 0.05;

/**
 * Distance from each point of a closed loop to the outline along its left and right normals,
 * capped at `maxHalf` (where the outline opens into run-off, a pit lane or another layout).
 */
export function outlineEdges(pts: V[], segs: { a: V; b: V }[], maxHalf: number): { left: number[]; right: number[] } {
  const n = pts.length, left: number[] = [], right: number[] = [];
  const ray = (p: V, dx: number, dy: number) => {
    let best = maxHalf;
    for (const { a, b } of segs) {
      const ex = b.x - a.x, ey = b.y - a.y, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den, u = ((a.x - p.x) * dy - (a.y - p.y) * dx) / den;
      if (t > 0 && u >= 0 && u <= 1 && t < best) best = t;
    }
    return best;
  };
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const l = Math.hypot(b.x - a.x, b.y - a.y), tx = (b.x - a.x) / l, ty = (b.y - a.y) / l;
    left.push(ray(pts[i], -ty, tx));
    right.push(ray(pts[i], ty, -tx));
  }
  return { left, right };
}

/** Half-window (points, 1 m apart) of the running median taken over an outline's rays: a single ray through a gap or onto a stray node is noise. */
export const OUTLINE_MEDIAN = 10;

/** Half-window (points) of the running mean over the road's middle (an outline's): its offset from the centreline changes smoothly. */
export const OUTLINE_MID = 15;

/** Running mean over ±`half` points of a closed loop's profile. */
export function runningMean(h: number[], half: number): number[] {
  const n = h.length, out: number[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = -half; k <= half; k++) s += h[(i + k + n) % n];
    out.push(s / (2 * half + 1));
  }
  return out;
}

/** Running median over ±`half` points of a closed loop's profile. */
export function runningMedian(h: number[], half: number): number[] {
  const n = h.length, out: number[] = [];
  for (let i = 0; i < n; i++) {
    const w: number[] = [];
    for (let k = -half; k <= half; k++) w.push(h[(i + k + n) % n]);
    w.sort((a, b) => a - b);
    out.push(w[half]);
  }
  return out;
}

/**
 * The largest profile under `h` (closed loop, 1 m points) whose slope is at most `EDGE_TAPER`:
 * narrow points stay, and the road widens no faster than the taper (an outline opening into
 * run-off over a few metres only widens it gradually), so a lane never steps sideways.
 */
export function taperEnvelope(h: number[], taper = EDGE_TAPER): number[] {
  const n = h.length, e = h.slice();
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 2 * n; i++) { const k = i % n, p = (k - 1 + n) % n; e[k] = Math.min(e[k], e[p] + taper); }
    for (let i = 2 * n; i >= 0; i--) { const k = i % n, q = (k + 1) % n; e[k] = Math.min(e[k], e[q] + taper); }
  }
  return e.map(round2);
}

function round2(v: number): number { return Math.round(v * 100) / 100; }

function writeMap(m: BuiltMap): void {
  const cfg = MAPS[m.name];
  const flat = (a: V[]) => a.flatMap((p) => [round2(p.x), round2(p.y)]);
  const body = {
    name: m.name,
    title: m.title,
    attribution: '© OpenStreetMap contributors (ODbL)',
    source: { loopWays: cfg.loop, route: cfg.route, merge: cfg.merge, minRadius: cfg.minRadius, inventedPit: cfg.pitLane?.source, pitWays: cfg.pit, corridor: cfg.corridor, after: cfg.after, rotate: cfg.rotate ?? 0, width: cfg.widthSource, start: cfg.startSource },
    width: m.width,
    points: flat(m.points),
    pit: { points: flat(m.pit) },
    corners: cfg.corners,
    // Phase J: left and right half-widths per point, interleaved (only maps with width data).
    ...(m.edges ? { edges: m.edges.left.flatMap((l, i) => [round2(l), round2(m.edges!.right[i])]) } : {}),
  };
  const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12);
  const dir = join(ROOT, 'src/core/track/maps');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${m.name}.json`), JSON.stringify({ hash, ...body }) + '\n');
}

/**
 * A street loop's centreline in WGS84, for tools that need real-world positions: the routed OSM
 * nodes (linked across a median only where no mapped way crosses it) through the same spline, a point a metre from the start line in race order, each with its
 * way's id, road, lanes and oneway. Not the race's loop: no rounded junctions, smoothing or length
 * scaling (that scaling moves points by metres). `link` marks a `junctionGap` crossing, which isn't mapped road.
 */
export function centrelineGeoJson(name: string): object {
  const cfg = MAPS[name];
  if (!cfg?.route) throw new Error(`${name}: --geojson needs a map with a \`route\``);
  if (cfg.merge) throw new Error(`${name}: --geojson can't export a merged road`);
  const raw = JSON.parse(readFileSync(join(ROOT, 'tracks/osm', `${cfg.osm ?? name}.json`), 'utf8')) as { elements: OsmWay[] };
  const ways = new Map(raw.elements.filter((e) => e.type === 'way').map((w) => [w.id, w]));
  const { pts, nodes, runs } = routeLoop([...ways.values()], cfg.route, [], cfg.junctionGap ?? 0, 10);
  const { lat: lat0, lon: lon0 } = pts[0], { mx, my } = metresPerDegree(lat0);
  const local = pts.map((p) => ({ x: (p.lon - lon0) * mx, y: (p.lat - lat0) * my }));
  const dense = centripetal(local, true), even = resample(dense, true, 1), step = length(dense, true) / even.length;
  // Metres along the spline to each node (the spline passes through them in order).
  const nodeAt: number[] = [];
  dense.forEach((p, i, a) => { const q = local[nodeAt.length]; if (q && Math.hypot(p.x - q.x, p.y - q.y) < 1e-6) nodeAt.push(length(a.slice(0, i + 1), false)); });
  if (nodeAt.length !== local.length) throw new Error(`${name}: lost a node on the spline`);
  const all = even.map((p, i) => {
    let seg = nodeAt.length - 1;
    while (nodeAt[seg] > i * step + 1e-6) seg--;
    const way = ways.get(runs.filter((r) => r.node <= seg).pop()!.id)!, t = way.tags ?? {};
    const link = ![nodes[seg], nodes[(seg + 1) % nodes.length]].every((n) => way.nodes!.includes(n));
    return { p: { lat: lat0 + p.y / my, lon: lon0 + p.x / mx }, way: way.id, road: t.name ?? '', lanes: Number.parseInt(t.lanes ?? '', 10) || null, oneway: isOneway(way), width: roadWidth(way).width, link };
  });
  const m = buildMap(name), i0 = Math.round(project(all.map((q) => m.place(q.p)), m.points[0]).s / step) % all.length;
  return {
    type: 'FeatureCollection',
    properties: { name, title: cfg.title, attribution: '© OpenStreetMap contributors (ODbL)', closed: true, step, length: step * all.length, raceLength: m.length },
    features: [...all.slice(i0), ...all.slice(0, i0)].map(({ p, ...rest }, i) => ({
      type: 'Feature', properties: { s: Math.round(i * step * 1000) / 1000, ...rest },
      geometry: { type: 'Point', coordinates: [Number(p.lon.toFixed(8)), Number(p.lat.toFixed(8))] },
    })),
  };
}

function report(m: BuiltMap): void {
  const k = curvatures(m.points);
  let kmax = 0;
  for (const v of k) kmax = Math.max(kmax, Math.abs(v));
  const tagged = m.widthTags.reduce((a, t) => a + t.metres, 0);
  console.log(`${m.name}: ${m.length.toFixed(0)} m (nodes ${m.rawLength.toFixed(0)} m), width ${m.width}, tightest ${(1 / kmax).toFixed(1)} m,` +
    ` chain gaps max ${Math.max(...m.gaps).toFixed(2)} m, width tags on ${tagged.toFixed(0)} m` +
    (tagged ? ` (avg ${(m.widthTags.reduce((a, t) => a + t.width * t.metres, 0) / tagged).toFixed(1)} m)` : ''));
  if (m.pitEntry && m.pitExit) console.log(`  pit ${length(m.pit, false).toFixed(0)} m: entry s=${m.pitEntry.s.toFixed(0)} d=${m.pitEntry.d.toFixed(1)}, exit s=${m.pitExit.s.toFixed(0)} d=${m.pitExit.d.toFixed(1)}`);
  if (m.widths) {
    const w = [...m.widths].sort((a, b) => a - b), q = (f: number) => w[Math.floor(f * (w.length - 1))].toFixed(1);
    console.log(`  road width: mean ${(w.reduce((a, v) => a + v, 0) / w.length).toFixed(1)} m, median ${q(0.5)}, 10–90% ${q(0.1)}–${q(0.9)}, min ${q(0)}, max ${q(1)}`);
  }
  if (m.edges) {
    const e = m.edges, w = e.left.map((l, i) => l + e.right[i]).sort((a, b) => a - b), q = (f: number) => w[Math.floor(f * (w.length - 1))].toFixed(1);
    console.log(`  edges (phase J): width median ${q(0.5)} m, 10–90% ${q(0.1)}–${q(0.9)}, min ${q(0)}, max ${q(1)}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const geo = args.indexOf('--geojson');
  if (geo >= 0) {
    const [out, name] = args.slice(geo + 1);
    writeFileSync(out, JSON.stringify(centrelineGeoJson(name)) + '\n');
    process.exit(0);
  }
  const dry = args.includes('--report');
  const names = args.filter((a) => !a.startsWith('--'));
  for (const name of names.length ? names : Object.keys(MAPS)) {
    const m = buildMap(name);
    report(m);
    if (!dry) writeMap(m);
  }
}
