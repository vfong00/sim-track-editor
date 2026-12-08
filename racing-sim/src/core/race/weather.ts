import { sin as fsin } from '../fmath';
import { CELL, KERB_WIDTH, Surface, TYRE_WIDTH, WHEEL_TRACK } from '../track/surface';
import type { TrackPath } from '../track/line';
import type { Track } from '../track/track';
import { makeRng } from '../rng';
import { type Compound, COMPOUNDS, tempGrip, TYRE } from './tyres';

/**
 * Rain (phase H). Not a flat slowdown: water lies on the road cell by cell (A's surface grid, two
 * of its cells per water cell), and grip comes from the water under each tyre and what the road is
 * there. In the wet the rubbered racing line is slipperier than the asphalt beside it, and paint
 * and kerbs lose most of their grip, so the fast line moves off the dry one. Rain adds water,
 * drainage and evaporation take it away, and every car's tyres push water off the cells they
 * drive over, so a drying line forms wherever the field actually drives. A few slow-draining spots
 * per track hold standing water.
 *
 * The user's rulings (2026-12-06): heavy rain soaks the track in about 5 minutes; once it stops a
 * line dries in 10–15 minutes of racing, off the line later; rain tops out at "heavy, still
 * raceable" (red flags for water are phase I).
 */
export const WATER = {
  /** Water cell width across the road (m): two surface cells. */
  cell: 2 * CELL,
  /** Rain at strength 1 (heavy): mm of water per second (29 mm/h). */
  rate: 0.008,
  /**
   * Drainage: a film drains slowly (1/s, times the depth), deeper water runs off much faster
   * (`runoff`, times the depth squared). Heavy rain settles at 2.8 mm off the line, a wet track
   * (1 mm) within about 2 minutes of it starting, standing water within about 5. The film drains
   * slowly enough that once it stops, off the line stays wet well after the cars have dried a line
   * (the user's ruling: a line in 10–15 minutes of racing).
   */
  drain: 1 / 1200,
  runoff: 0.0006,
  /** Evaporation once it stops (mm/s, times 1 − rain): the last film goes faster than drainage alone. */
  evap: 0.0004,
  /** Share of a cell's water one tyre passing at clearSpeed or faster pushes off it. */
  clear: 0.015,
  clearSpeed: 40,
  /** Standing water: drainage times `puddleDrain`, rain times `puddleCatch` (water runs in). */
  puddleDrain: 0.25,
  puddleCatch: 1.6,
  /** Deepest water anywhere (mm). */
  max: 6,
  /** Seconds between water updates, and how long a change of rain takes to arrive. */
  step: 1,
  ramp: 60,
};

/** Water depths (mm) the grip table is given at. */
const H = [0, 0.1, 0.25, 0.5, 1, 2, 3, 5];
/**
 * Grip of each tyre family by water depth, as a share of a hard slick on a dry road (the compound's
 * own `grip` multiplies the slick's). Slicks fall off fast; the inter is best on a damp road; the
 * wet is slowest in the dry and keeps the most in standing water. Crossovers: slick and inter about
 * 0.06 mm (before temperature: a slick on a damp road is also cold), inter and wet about 1.2 mm.
 */
export const WET_GRIP: Record<TyreFamily, number[]> = {
  slick: [1, 0.86, 0.74, 0.62, 0.5, 0.38, 0.3, 0.22],
  inter: [0.88, 0.87, 0.84, 0.79, 0.7, 0.57, 0.47, 0.35],
  wet: [0.82, 0.81, 0.8, 0.78, 0.74, 0.68, 0.62, 0.5],
};
export type TyreFamily = 'slick' | 'inter' | 'wet';
export const familyOf = (c: Compound | undefined): TyreFamily => (c === 'inter' ? 'inter' : c === 'wet' ? 'wet' : 'slick');
export const FAMILIES: TyreFamily[] = ['slick', 'inter', 'wet'];

/** Grip of a tyre family on h mm of water (table above, linear between). */
export function wetGrip(f: TyreFamily, h: number): number {
  const g = WET_GRIP[f];
  if (h <= 0) return g[0];
  for (let k = 1; k < H.length; k++) if (h < H[k]) return g[k - 1] + ((g[k] - g[k - 1]) * (h - H[k - 1])) / (H[k] - H[k - 1]);
  return g[H.length - 1];
}

/**
 * What the road is, cell by cell, and what water does to it: `wet` is the grip share once the
 * cell is fully wet (at WET_FULL mm), times the dry share (the kerb's KERB_GRIP is in the base grid).
 */
export const ROAD = {
  /** The rubbered line: this wide either side of the geometric racing line (m). */
  rubberWidth: 1.2,
  rubberWet: 0.9,
  /** Painted edge lines (the outermost surface cell where there is no kerb). */
  paintWet: 0.6,
  /** Kerbs, wet (on top of the dry kerb's KERB_GRIP: 0.9 × 0.62 ≈ 0.55). */
  kerbWet: 0.62,
  /** Water depth at which a cell counts as fully wet for the above (mm). */
  full: 0.3,
};
export const KIND = { asphalt: 0, rubber: 1, paint: 2, kerb: 3 } as const;

/** Aquaplaning: above `depth` mm (by family) and `speed` m/s, grip falls away (to `floor` of it). */
export const AQUA = {
  depth: { slick: 0.8, inter: 2, wet: 3.5 } as Record<TyreFamily, number>,
  speed: 55,
  /** m/s over `speed`, and mm over `depth`, for the full loss. */
  dv: 20,
  dh: 1.5,
  floor: 0.45,
};

/** Spray (phase H, the user's ruling: following within a second in heavy rain costs ~0.5 s a lap and doubles mistakes). */
export const SPRAY = {
  /** How far back it reaches (m), and how far to the side before it thins (m: full within `side`, none past 2×). */
  range: 70,
  side: 1.6,
  /** Speed of the car ahead at which it throws all it can (m/s), and the water under it that does (mm). */
  speed: 50,
  water: 1,
  /** Share off the follower's speed target in full spray (about 0.6 within a second behind in heavy rain: ~0.5 s a lap). */
  pace: 0.009,
  /** Mistake rate times (1 + mistakes × spray): about double within a second behind in heavy rain. */
  mistakes: 2.2,
  /** An attack needs to see: its chance times (1 − blind × spray). */
  blind: 0.6,
};

/** Line levels the fast line is solved for (by the water on the racing line, mm): dry, damp, wet, soaked. */
export const LEVELS = {
  /** Reference water for each level's line (mm), and the tyre family it's driven on. */
  ref: [0, 0.15, 0.8, 2],
  family: ['slick', 'inter', 'inter', 'wet'] as TyreFamily[],
  /** Up into level k past up[k], back down below down[k] (mm on the line). */
  up: [0, 0.08, 0.5, 1.5],
  down: [0, 0.04, 0.35, 1.15],
};

/** A point in a scenario's rain: from `lap` (the leader starting it) or `minute` of the race clock, rain at `rain` (0–1, 1 heavy). */
export interface RainPoint { lap?: number; minute?: number; rain: number }
/** Weather for a race: the rain through it and the water on the road at the start (mm off the line; default what the starting rain leaves). */
export interface WeatherOptions { rain: RainPoint[]; water?: number }

/** The road's kinds per surface cell (KIND), cached per track. */
const kindCache = new WeakMap<Track, Uint8Array>();
export function roadKinds(track: Track, base: Surface, line: TrackPath): Uint8Array {
  let k = kindCache.get(track);
  if (k) return k;
  const cells = base.cells, off = track.gridOff;
  k = new Uint8Array(track.n * cells);
  for (let i = 0; i < track.n; i++) {
    // Phase J: each side's own edge; the paint is on the road's first and last cells at this node.
    const eL = track.halfAt(i, 1), eR = track.halfAt(i, -1);
    const [c0, c1] = track.varies ? edgeCells(track, i, CELL, cells) : [0, cells - 1];
    for (let c = 0; c < cells; c++) {
      const d = -off + (c + 0.5) * CELL;
      const onKerb = (base.kerbs.left[i] && d > eL - KERB_WIDTH) || (base.kerbs.right[i] && d < -eR + KERB_WIDTH);
      k[i * cells + c] = onKerb ? KIND.kerb : c === c0 || c === c1 ? KIND.paint : Math.abs(d - line.d[i]) < ROAD.rubberWidth ? KIND.rubber : KIND.asphalt;
    }
  }
  kindCache.set(track, k);
  return k;
}

/**
 * Phase J, a track whose width varies: the first and last grid cells (of `size` m, from
 * d = −gridOff) with their centres on the road at node i.
 */
export function edgeCells(track: Track, i: number, size: number, cells: number): [number, number] {
  const off = track.gridOff;
  const c0 = Math.max(0, Math.ceil((off - track.halfR[i]) / size - 0.5));
  const c1 = Math.min(cells - 1, Math.floor((off + track.halfL[i]) / size - 0.5));
  return [c0, Math.max(c0, c1)];
}

/** Grip share of a road cell of `kind` (dry share `dry`) under h mm, for family f. */
export function cellGrip(kind: number, dry: number, h: number, f: TyreFamily): number {
  const s = Math.min(1, h / ROAD.full);
  const k = kind === KIND.rubber ? 1 - (1 - ROAD.rubberWet) * s : kind === KIND.paint ? 1 - (1 - ROAD.paintWet) * s : kind === KIND.kerb ? 1 - (1 - ROAD.kerbWet) * s : 1;
  return dry * k * wetGrip(f, h);
}

/**
 * The water on the road: depth (mm) per node and water cell across it. Stepped by the race; cars
 * clear it as they drive (`clear`).
 */
export class Water {
  readonly cells: number;
  readonly h: Float32Array;
  /** Standing-water share per cell (0 drains normally, 1 a puddle). */
  readonly puddle: Float32Array;
  /** The water cells under the two tyre tracks of a car on the racing line, per node (for the mean on the line). */
  private readonly lineCells: Int32Array;
  private readonly prevNode: Map<number, number> = new Map();
  /**
   * Phase J, a width that varies: 1 for the cells on the road at their node (the grid spans the
   * widest road; the rest never holds water and isn't in the means). Null with one width.
   */
  readonly live: Uint8Array | null;
  private readonly liveCount: number;

  constructor(readonly track: Track, line: TrackPath, start: number) {
    this.cells = Math.ceil(track.gridSpan / WATER.cell);
    const n = track.n;
    this.h = new Float32Array(n * this.cells);
    this.puddle = puddlesFor(track, this.cells);
    this.live = track.varies ? new Uint8Array(n * this.cells) : null;
    let count = this.h.length;
    if (this.live) {
      count = 0;
      for (let i = 0; i < n; i++) {
        const [c0, c1] = edgeCells(track, i, WATER.cell, this.cells);
        for (let c = c0; c <= c1; c++) { this.live[i * this.cells + c] = 1; count++; }
      }
    }
    this.liveCount = count;
    for (let j = 0; j < this.h.length; j++) {
      // Off-line equilibrium for the starting water; puddles hold more.
      const p = this.puddle[j];
      this.h[j] = this.live && !this.live[j] ? 0 : Math.min(WATER.max, start * (1 + p * (WATER.puddleCatch / WATER.puddleDrain - 1)));
    }
    const edge = track.gridOff;
    this.lineCells = new Int32Array(2 * n);
    const cellOf = (d: number) => Math.max(0, Math.min(this.cells - 1, Math.floor((d + edge) / WATER.cell)));
    for (let i = 0; i < n; i++) {
      this.lineCells[2 * i] = cellOf(line.d[i] - WHEEL_TRACK);
      this.lineCells[2 * i + 1] = cellOf(line.d[i] + WHEEL_TRACK);
    }
  }

  /** Depth (mm) at node i, lateral d (0 off the road). */
  at(i: number, d: number): number {
    const c = Math.floor((d + this.track.gridOff) / WATER.cell);
    return c < 0 || c >= this.cells ? 0 : this.h[i * this.cells + c];
  }

  /** Mean depth under a car's tyres at (s, d). */
  underCar(s: number, d: number): number {
    const i = this.node(s);
    return (this.at(i, d - WHEEL_TRACK) + this.at(i, d + WHEEL_TRACK)) / 2;
  }

  node(s: number): number {
    const L = this.track.length;
    return Math.min(this.track.n - 1, Math.floor((((s % L) + L) % L) / this.track.ds));
  }

  /** One step of rain, drainage and evaporation (dt s, rain 0–1). */
  step(rain: number, dt: number): void {
    const h = this.h, pu = this.puddle, n = h.length, live = this.live;
    const add = WATER.rate * rain * dt, ev = WATER.evap * Math.max(0, 1 - rain) * dt, dr = WATER.drain * dt;
    for (let j = 0; j < n; j++) {
      if (live && !live[j]) continue;
      const p = pu[j];
      let x = h[j];
      if (x === 0 && add === 0) continue;
      const out = 1 - p * (1 - WATER.puddleDrain);
      x += add * (1 + p * (WATER.puddleCatch - 1)) - (x * dr + WATER.runoff * x * x * dt) * out - ev * (1 - p * 0.8);
      h[j] = x <= 0 ? 0 : x > WATER.max ? WATER.max : x;
    }
  }

  /**
   * A car at (s, d) moving at v: its tyres push water off the cells they cross since its last
   * call (every node in between, so a fast car misses none).
   */
  clear(car: number, s: number, d: number, v: number): void {
    const i = this.node(s), n = this.track.n;
    const prev = this.prevNode.get(car);
    this.prevNode.set(car, i);
    if (prev === undefined || v < 1) return;
    let steps = (i - prev + n) % n;
    if (steps > 50) steps = 1; // a jump (pit lane, a reset): just this node
    if (steps === 0) return;
    const q = WATER.clear * Math.min(1, v / WATER.clearSpeed);
    const edge = this.track.gridOff, h = this.h, cells = this.cells, half = TYRE_WIDTH / 2;
    for (let k = 1; k <= steps; k++) {
      const row = ((prev + k) % n) * cells;
      for (const w of [d - WHEEL_TRACK, d + WHEEL_TRACK]) {
        const c0 = Math.floor((w - half + edge) / WATER.cell), c1 = Math.floor((w + half + edge) / WATER.cell);
        for (let c = Math.max(0, c0); c <= Math.min(cells - 1, c1); c++) h[row + c] *= 1 - q;
      }
    }
  }

  forget(car: number): void {
    this.prevNode.delete(car);
  }

  /** Mean depth under the tyre tracks of a car on the racing line (mm): the geometric line, or `line` (offsets per node). */
  lineMean(line?: Float64Array): number {
    let sum = 0;
    const n = this.track.n;
    if (line) {
      const edge = this.track.gridOff, cells = this.cells;
      const at = (i: number, d: number) => this.h[i * cells + Math.max(0, Math.min(cells - 1, Math.floor((d + edge) / WATER.cell)))];
      for (let i = 0; i < n; i++) sum += at(i, line[i] - WHEEL_TRACK) + at(i, line[i] + WHEEL_TRACK);
      return sum / (2 * n);
    }
    for (let i = 0; i < n; i++) sum += this.h[i * this.cells + this.lineCells[2 * i]] + this.h[i * this.cells + this.lineCells[2 * i + 1]];
    return sum / (2 * n);
  }

  /** Mean depth over the whole road (mm). */
  mean(): number {
    let sum = 0;
    for (let j = 0; j < this.h.length; j++) sum += this.h[j];
    // Off-road cells (a width that varies) hold no water: the mean is over the road's cells.
    return sum / this.liveCount;
  }

  /** Deepest water (mm). */
  maxDepth(): number {
    let m = 0;
    for (let j = 0; j < this.h.length; j++) if (this.h[j] > m) m = this.h[j];
    return m;
  }

  /**
   * A snapshot for viewers: every `every` nodes, each water cell's depth in 1/40 mm (255 = 6.4 mm
   * or more). Row-major (node block, cell).
   */
  snapshot(every: number): Uint8Array {
    const rows = Math.ceil(this.track.n / every), out = new Uint8Array(rows * this.cells);
    for (let r = 0; r < rows; r++) {
      const row = r * every * this.cells;
      for (let c = 0; c < this.cells; c++) out[r * this.cells + c] = Math.min(255, Math.round(this.h[row + c] * 40));
    }
    return out;
  }
}

/**
 * Standing water: a few slow-draining spots per track, seeded from the track itself (the same
 * every race on it). Maps have no heights, so where water gathers is invented: by an edge (the
 * camber runs off there) or, now and then, right across the road.
 */
const puddleCache = new WeakMap<Track, Float32Array>();
function puddlesFor(track: Track, cells: number): Float32Array {
  const hit = puddleCache.get(track);
  if (hit && hit.length === track.n * cells) return hit;
  const out = new Float32Array(track.n * cells);
  const rng = makeRng((Math.round(track.length * 10) ^ (track.n * 2654435761)) >>> 0);
  const count = 2 + Math.round(track.length / 1500);
  for (let p = 0; p < count; p++) {
    const s0 = rng.next() * track.length, len = 20 + 25 * rng.next();
    const across = rng.next() < 0.2;
    const side = rng.next() < 0.5 ? -1 : 1, width = across ? track.width : 2.5 + 2.5 * rng.next();
    const i0 = Math.floor(s0 / track.ds), m = Math.ceil(len / track.ds);
    for (let k = 0; k < m; k++) {
      const i = (i0 + k) % track.n;
      const along = fsin((Math.PI * (k + 0.5)) / m); // deepest in the middle
      // Phase J: from this node's own edge cells (the grid's ends with one width).
      const [cLo, cHi] = track.varies ? edgeCells(track, i, WATER.cell, cells) : [0, cells - 1];
      for (let c = cLo; c <= cHi; c++) {
        const fromEdge = side > 0 ? (cHi - c) * WATER.cell : (c - cLo) * WATER.cell;
        const w = across ? 1 : Math.max(0, 1 - fromEdge / width);
        const j = i * cells + c;
        out[j] = Math.max(out[j], Math.min(1, along * w * 1.4));
      }
    }
  }
  puddleCache.set(track, out);
  return out;
}

/** A surface grid for tyre family f over this water (the base grid's kerbs, its dry shares). */
export function wetSurface(base: Surface, kinds: Uint8Array, water: Water, f: TyreFamily): Surface {
  const n = base.track.n, cells = base.cells, grip = new Float32Array(n * cells);
  for (let i = 0; i < n; i++) {
    const row = i * cells, wrow = i * water.cells;
    for (let c = 0; c < cells; c++) {
      const wc = Math.min(water.cells - 1, c >> 1);
      grip[row + c] = cellGrip(kinds[row + c], base.grip[row + c], water.h[wrow + wc], f);
    }
  }
  return new Surface(base.track, null, { kerbs: base.kerbs, grip });
}

/** A uniform `h` mm road (no puddles), for solving a level's line. */
export function referenceSurface(base: Surface, kinds: Uint8Array, h: number, f: TyreFamily): Surface {
  const n = base.track.n, cells = base.cells, grip = new Float32Array(n * cells);
  for (let j = 0; j < n * cells; j++) grip[j] = cellGrip(kinds[j], base.grip[j], h, f);
  return new Surface(base.track, null, { kerbs: base.kerbs, grip });
}

/** Grip lost to aquaplaning (a share to multiply by) at speed v on h mm, tyre family f. */
export function aquaplane(f: TyreFamily, h: number, v: number): number {
  const dh = h - AQUA.depth[f], dv = v - AQUA.speed;
  if (dh <= 0 || dv <= 0) return 1;
  const x = Math.min(1, dh / AQUA.dh) * Math.min(1, dv / AQUA.dv);
  return 1 - (1 - AQUA.floor) * x;
}

/** Spray reaching a follower `gap` m behind and `side` m across from a car at speed v over h mm (0–1). */
export function sprayFrom(h: number, v: number, gap: number, side: number): number {
  if (gap <= 0 || gap >= SPRAY.range || h <= 0) return 0;
  const lat = Math.abs(side) <= SPRAY.side ? 1 : Math.max(0, 2 - Math.abs(side) / SPRAY.side);
  if (lat === 0) return 0;
  const back = 1 - gap / SPRAY.range;
  return Math.min(1, h / SPRAY.water) * Math.min(1, v / SPRAY.speed) * Math.sqrt(back) * lat;
}

/**
 * The rain through a race: the scenario's points, each from its minute or from when the leader
 * starts its lap (`startLap`), ramping over WATER.ramp s.
 */
export class Rain {
  /** Resolved points (race clock s), in order. */
  private readonly at: { t: number; rain: number }[] = [];
  private readonly byLap: { lap: number; rain: number }[] = [];

  constructor(readonly points: RainPoint[]) {
    for (const p of points) {
      if (p.minute !== undefined) this.at.push({ t: p.minute * 60, rain: p.rain });
      else if ((p.lap ?? 1) <= 1) this.at.push({ t: 0, rain: p.rain });
      else this.byLap.push({ lap: p.lap!, rain: p.rain });
    }
    this.at.sort((a, b) => a.t - b.t);
  }

  /** The leader starts lap `lap` at t: points set from that lap begin now. */
  startLap(lap: number, t: number): void {
    for (let k = this.byLap.length - 1; k >= 0; k--) {
      if (this.byLap[k].lap > lap) continue;
      this.at.push({ t, rain: this.byLap[k].rain });
      this.byLap.splice(k, 1);
    }
    this.at.sort((a, b) => a.t - b.t);
  }

  /** Rain (0–1) at race time t, from the resolved points (ramping into each). */
  now(t: number): number {
    return rainAt(this.at, t);
  }

  /** The points as a team's forecast sees them: lap points placed at `lapTime` a lap. */
  forecast(lapTime: number): { t: number; rain: number }[] {
    return [...this.at, ...this.byLap.map((p) => ({ t: (p.lap - 1) * lapTime, rain: p.rain }))].sort((a, b) => a.t - b.t);
  }
}

/** Rain at t from points sorted by time, ramping WATER.ramp s into each. */
export function rainAt(pts: { t: number; rain: number }[], t: number): number {
  let r = 0;
  for (const p of pts) {
    if (p.t > t) break;
    // Rain from the start is there at the start; later changes come in over WATER.ramp s.
    r = p.t <= 0 ? p.rain : r + (p.rain - r) * Math.min(1, (t - p.t) / WATER.ramp);
  }
  return r;
}

/** Water off the line that rain r leaves once settled (mm). */
export function settled(r: number): number {
  // rate·r = drain·h + runoff·h²
  const a = WATER.runoff, b = WATER.drain, c = WATER.rate * r;
  return c <= 0 ? 0 : (-b + Math.sqrt(b * b + 4 * a * c)) / (2 * a);
}

/**
 * A team's forecast of the water on the racing line, lap by lap (mm, at each lap's middle) for
 * `laps` laps from now: the same balance as the road's cells, with the field's tyres clearing the
 * line at `clearLine` (1/s).
 */
export function lineForecast(h0: number, t0: number, pts: { t: number; rain: number }[], lapTime: number, laps: number, clearLine: number): Float64Array {
  const out = new Float64Array(laps);
  let h = h0, t = t0;
  const dt = 5;
  for (let k = 0; k < laps; k++) {
    const mid = t0 + (k + 0.5) * lapTime;
    while (t < mid) {
      const r = rainAt(pts, t);
      h += (WATER.rate * r - h * (WATER.drain + clearLine) - WATER.runoff * h * h - WATER.evap * (1 - r)) * dt;
      if (h < 0) h = 0;
      t += dt;
    }
    out[k] = h;
  }
  return out;
}

/**
 * The weather's cost for a team's planner: per compound, the cumulative seconds the forecast
 * water on the line (`hs`, mm per lap from now) adds over the first k laps, against the dry lap
 * model (lap `lap`, lap time per share of grip `sens`). Lap time goes as 1/√grip where the lap is
 * grip-limited, which `sens` (measured near full grip) scales: 2·sens·(√(g0/g) − 1).
 */
export function weatherCost(lap: number, sens: number, hs: Float64Array, compounds: Compound[], trackTemp: number): Partial<Record<Compound, Float64Array>> {
  const out: Partial<Record<Compound, Float64Array>> = {};
  for (const c of compounds) {
    const g0 = COMPOUNDS[c].grip, cum = new Float64Array(hs.length + 1);
    for (let k = 0; k < hs.length; k++) cum[k + 1] = cum[k] + lap * 2 * sens * (Math.sqrt(g0 / Math.max(0.05, lineGrip(c, hs[k], trackTemp))) - 1);
    out[c] = cum;
  }
  return out;
}

/**
 * What a compound grips on the racing line under h mm of water, settled: the water table, the
 * rubbered line's wet share, and the temperature the tyre settles at there (the work goes with the
 * grip, the cooling with the water), so a slick on a damp road is cold and an inter on a dry one hot.
 */
export function lineGrip(c: Compound, h: number, trackTemp: number): number {
  const surf = wetGrip(familyOf(c), h) * (1 - (1 - ROAD.rubberWet) * Math.min(1, h / ROAD.full));
  const temp = trackTemp + ((TYRE.mid - TYRE.refTrack) * surf) / (1 + TYRE.wetCool * Math.min(h, TYRE.wetCoolMax));
  return COMPOUNDS[c].grip * surf * tempGrip(temp, c);
}
