import { hypot } from '../fmath';
import { type CarModel, NO_EFFECTS } from '../physics/model';
import type { Track } from '../track/track';

/**
 * Pit lanes (phase G): F's mapped lane (`Track.pit`) as a road of its own. A car in the pits
 * drives along the lane's polyline, apart from the cars on the track (no contact with them),
 * under the speed limit through the limited zone, stops at its team's box and rejoins.
 *
 * The lane leaves the track at its first point and rejoins at its last, both near the centre of
 * the road (that's how OSM draws the join). A car switches to the lane where the lane is clear of
 * the road edge (`pIn`), and back to the track where it meets the edge again (`pOut`), so it never
 * jumps across the road: on the track it holds that side's edge on the way in and out.
 */
export const PIT = {
  /** Speed limit (m/s) by class: F1 80 km/h, the rest 60. */
  limit: { f1: 80 / 3.6, other: 60 / 3.6 },
  /** Length of the limited zone along the garages (m; real lanes ~350–450), and the least room left at either end of the lane. */
  zone: 400,
  /** Metres before the limit line the car is already held to the limit. */
  limitEarly: 5,
  limitIn: 80,
  limitOut: 40,
  /** Box spacing (m) and the lateral offset of the box lane from the fast lane (m, display only). */
  boxGap: 14,
  boxSide: 4,
  /** Gap (m) a car in the fast lane keeps to the one ahead. */
  queueGap: 10,
  /** Braking (m/s²) a driver plans with in the lane: well under the car's limit. */
  brake: 8,
  /** Share of the car's grip used for the lane's bends. */
  grip: 0.8,
  /** A car approaching the pits holds the pit side's edge from this far before it leaves the road (m). */
  approach: 450,
  /** Leaving the pits it holds that edge for this far (m): the pit exit line. */
  exitHold: 150,
};

export interface PitGeometry {
  /** Lane points every metre: x, y and the lane's curvature (1/m). */
  n: number;
  xs: Float64Array;
  ys: Float64Array;
  kappa: Float64Array;
  /** Unit left normal of each lane point (the box lane is drawn beside the fast lane). */
  nx: Float64Array;
  ny: Float64Array;
  length: number;
  /** Lane metres where the lane clears the road edge (the car leaves the track) and meets it again. */
  pIn: number;
  pOut: number;
  /** Track position (s, side of the road: +1 left / -1 right) at pIn and pOut. */
  sIn: number;
  sOut: number;
  sideIn: 1 | -1;
  sideOut: 1 | -1;
  /** Lap distance from sIn to sOut along the track (what the lane replaces). */
  between: number;
  /** The limited zone, lane metres. */
  limitFrom: number;
  limitTo: number;
  /** Middle of the box zone (lane metres); boxes spread back from the exit end of it. */
  boxEnd: number;
}

const geomCache = new WeakMap<Track, PitGeometry | null>();

/** The pit lane of a real-map track as a road, or null for a track without one. */
export function pitGeometry(track: Track): PitGeometry | null {
  if (geomCache.has(track)) return geomCache.get(track)!;
  const lane = track.pit;
  if (!lane) { geomCache.set(track, null); return null; }
  // Resample to 1 m.
  const cum = [0];
  for (let i = 1; i < lane.xs.length; i++) cum.push(cum[i - 1] + hypot(lane.xs[i] - lane.xs[i - 1], lane.ys[i] - lane.ys[i - 1]));
  const length = cum[cum.length - 1];
  const n = Math.floor(length) + 1;
  const xs = new Float64Array(n), ys = new Float64Array(n);
  for (let k = 0, j = 0; k < n; k++) {
    const at = Math.min(k, length);
    while (j < cum.length - 2 && cum[j + 1] < at) j++;
    const t = (at - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    xs[k] = lane.xs[j] + (lane.xs[j + 1] - lane.xs[j]) * t;
    ys[k] = lane.ys[j] + (lane.ys[j + 1] - lane.ys[j]) * t;
  }
  // Curvature over ±4 m (the lane is drawn from OSM nodes; a 1 m stencil is noise).
  const kappa = new Float64Array(n);
  const h = 4;
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - h), b = Math.min(n - 1, k + h);
    if (b - a < 2 * h) continue;
    const ax = xs[k] - xs[a], ay = ys[k] - ys[a], bx = xs[b] - xs[k], by = ys[b] - ys[k];
    const cr = ax * by - ay * bx;
    const den = hypot(ax, ay) * hypot(bx, by) * hypot(xs[b] - xs[a], ys[b] - ys[a]);
    kappa[k] = den === 0 ? 0 : (2 * cr) / den;
  }
  // Unit left normals (display: the box lane beside the fast lane).
  const nx = new Float64Array(n), ny = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
    const tx = xs[b] - xs[a], ty = ys[b] - ys[a], l = hypot(tx, ty) || 1;
    nx[k] = -ty / l; ny[k] = tx / l;
  }
  // Where the lane clears the road edge, from each end (near the ends the lane is beside the road,
  // so the nearest point on the centreline is the right one).
  // (Phase J: the edge where the lane is, on its side.)
  const clear = (f: { s: number; d: number }) => track.half(f.s, f.d < 0 ? -1 : 1) + 1.5;
  let kIn = 0, fIn = track.toFrame(xs[0], ys[0]);
  while (kIn < n - 1 && Math.abs(fIn.d) < clear(fIn)) fIn = track.toFrame(xs[++kIn], ys[kIn], fIn.s);
  let kOut = n - 1, fOut = track.toFrame(xs[kOut], ys[kOut]);
  while (kOut > kIn && Math.abs(fOut.d) < clear(fOut)) fOut = track.toFrame(xs[--kOut], ys[kOut], fOut.s);
  const L = track.length;
  const between = (((fOut.s - fIn.s) % L) + L) % L;
  // The limited zone: PIT.zone metres along the garages, which face the start line, so centred on
  // the lane point nearest it, and kept inside the lane's own road.
  const x0 = track.xs[0], y0 = track.ys[0];
  let kZero = kIn, best = Infinity;
  for (let k = kIn; k <= kOut; k++) { const dd = hypot(xs[k] - x0, ys[k] - y0); if (dd < best) { best = dd; kZero = k; } }
  const limitFrom = Math.max(kIn + PIT.limitIn, Math.min(kZero - PIT.zone / 2, kOut - PIT.limitOut - PIT.zone));
  const limitTo = Math.min(kOut - PIT.limitOut, limitFrom + PIT.zone);
  const g: PitGeometry = {
    n, xs, ys, kappa, nx, ny, length: n - 1, pIn: kIn, pOut: kOut, sIn: fIn.s, sOut: fOut.s,
    sideIn: fIn.d >= 0 ? 1 : -1, sideOut: fOut.d >= 0 ? 1 : -1, between,
    limitFrom, limitTo, boxEnd: limitTo - 30,
  };
  geomCache.set(track, g);
  return g;
}

/** Where team slot `slot` (0 = nearest the exit) has its box, in lane metres. */
export function boxAt(g: PitGeometry, slot: number, gap = PIT.boxGap): number {
  return Math.max(g.limitFrom + 20, g.boxEnd - slot * gap);
}

/** The class's speed limit in the pit lane (m/s). */
export const pitLimit = (preset?: string) => (preset === 'f1' ? PIT.limit.f1 : PIT.limit.other);

/**
 * A car's speed cap along the lane (m/s per lane metre): the bends at PIT.grip of its grip, the
 * limit through the limited zone, and braking at PIT.brake into each. Accelerating out is left to
 * the car (its drive limit). No stop in it: the box comes on top, per car.
 */
export function laneCaps(g: PitGeometry, model: CarModel, limit: number): Float64Array {
  const cap = new Float64Array(g.n);
  for (let k = 0; k < g.n; k++) {
    const kap = Math.abs(g.kappa[k]);
    let v = 100;
    // Downforce raises the grip with speed: a few fixed-point steps.
    if (kap > 1e-4) for (let it = 0; it < 6; it++) v = Math.min(100, Math.sqrt((PIT.grip * model.gripLimit(NO_EFFECTS, v)) / kap));
    // From a few metres early: the car is down to the limit when it crosses the line.
    if (k >= g.limitFrom - PIT.limitEarly && k <= g.limitTo) v = Math.min(v, limit);
    cap[k] = v;
  }
  // Brake into each cap (backward pass).
  for (let k = g.n - 2; k >= 0; k--) cap[k] = Math.min(cap[k], Math.sqrt(cap[k + 1] * cap[k + 1] + 2 * PIT.brake));
  return cap;
}

/** Lane cap at lane metre p (interpolated). */
export function capAt(cap: Float64Array, p: number): number {
  const k = Math.max(0, Math.min(cap.length - 1, Math.floor(p)));
  const j = Math.min(cap.length - 1, k + 1);
  return cap[k] + (cap[j] - cap[k]) * (p - k);
}

/**
 * The state log keeps a car in the pit lane as s = -1 - p (p: lane metres; a track position is
 * never negative) and d = its offset from the fast lane (the box lane is PIT.boxSide to one side).
 */
export const pitS = (p: number) => -1 - p;
export const laneOfS = (s: number) => -1 - s;

/** Map position of lane metre p, `side` metres to the left of the lane (interpolated), and the lane's direction there (dx, dy per metre; the viewer takes the angle: core has no atan2). */
export function laneXY(g: PitGeometry, p: number, side = 0): { x: number; y: number; dx: number; dy: number } {
  const q = Math.max(0, Math.min(g.n - 1, p));
  const k = Math.min(g.n - 2, Math.floor(q)), t = q - k;
  const x = g.xs[k] + (g.xs[k + 1] - g.xs[k]) * t + g.nx[k] * side;
  const y = g.ys[k] + (g.ys[k + 1] - g.ys[k]) * t + g.ny[k] * side;
  return { x, y, dx: g.xs[k + 1] - g.xs[k], dy: g.ys[k + 1] - g.ys[k] };
}
