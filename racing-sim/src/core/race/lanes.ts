import { CarModel, type CarSpec, type DriverStyle, type Effects, type PhysicsParams } from '../physics/model';
import { solveSpeedProfile, type SpeedProfile } from '../physics/profile';
import { fastLine, type LineBounds } from '../track/fastline';
import { storedOffsets } from '../track/linecache';
import { pathFromOffsets, racingLine, type TrackPath } from '../track/line';
import { Surface } from '../track/surface';
import type { Track } from '../track/track';

/** Default car body (no preset). Road edges (dHard, dWall, offShare) always use this width, so lane plans don't depend on the field. */
export const CAR_LENGTH = 4.0;
export const CAR_WIDTH = 1.8;
/**
 * Collision footprint (centre to centre) in the (s, d) frame: car length, and width plus a small
 * margin. Set by each race for its field's car size (useCarSize, at the start of every step, so
 * races stepped in turn in one process each get their own).
 */
export let HIT_LEN = CAR_LENGTH;
export let HIT_W = CAR_WIDTH + 0.2;
export function setHitSize(length: number, width: number): void {
  HIT_LEN = length;
  HIT_W = width + 0.2;
}

/** Sideways limit for the car's centre with the whole body on the road (drivers aim within it). */
export const dHard = (track: Track) => track.width / 2 - CAR_WIDTH / 2;

/**
 * Run-off (Phase 5): a strip of grass and gravel this wide beyond each road edge, with a barrier
 * at its far side. Fully off the road a car has RUNOFF_GRIP of its grip and up to RUNOFF_DRAG of
 * extra rolling resistance (m/s², at 15 m/s and above); partly off, a share of each by how much of the car is off.
 */
export const RUNOFF = 10;
export const RUNOFF_GRIP = 0.5;
export const RUNOFF_DRAG = 6;
/** Furthest the car's centre can go: its side touching the barrier. */
export const dWall = (track: Track) => track.width / 2 + RUNOFF - CAR_WIDTH / 2;
/** Share of the car's width beyond the road edge at lateral position d (1 = all four wheels off). */
export const offShare = (track: Track, d: number) => clamp((Math.abs(d) - dHard(track)) / CAR_WIDTH, 0, 1);
/** Off the road: the car's centre is past the edge (two wheels or more on the grass). */
export const isOffRoad = (track: Track, d: number) => Math.abs(d) > track.width / 2;

/**
 * Lanes: copies of the racing line shifted sideways by `offset` metres (clamped to the road).
 * A car's lateral position is its offset δ from the racing line, and its curvature, path
 * stretch and planned speed come from interpolating the two lanes either side of δ. The
 * racing line itself is the lane with offset 0.
 */
export class LaneSet {
  readonly line: TrackPath;
  readonly offsets: number[];
  readonly paths: TrackPath[];
  readonly lim: number;
  /** Barrier limit for the car's centre. */
  readonly wall: number;
  readonly step = 1;
  /** Grip by position on the road (kerbs; rain later). */
  readonly surface: Surface;
  /** Per lane, the surface grip share along it (what its speed plan pays for). */
  readonly grips: Float64Array[];

  /** `wet` (phase H): the lanes of `wet.base` (the same paths) on another surface, a wet road's. */
  constructor(readonly track: Track, line?: TrackPath, wet?: { base: LaneSet; surface: Surface }) {
    this.lim = dHard(track);
    this.wall = dWall(track);
    if (wet) {
      this.line = wet.base.line;
      this.offsets = wet.base.offsets;
      this.paths = wet.base.paths;
      this.kappas = wet.base.kappas;
      this.surface = wet.surface;
      this.grips = this.paths.map((p) => Float64Array.from(p.d, (d, i) => this.surface.nodeGrip(i, d)));
      return;
    }
    this.line = line ?? geometricLine(track);
    const k = Math.ceil((2 * this.lim) / this.step);
    this.offsets = [];
    this.paths = [];
    this.kappas = [];
    for (let i = -k; i <= k; i++) {
      const off = i * this.step;
      this.offsets.push(off);
      if (off === 0) {
        this.paths.push(this.line);
        continue;
      }
      this.paths.push(pathFromOffsets(track, shiftedLane(this.line.d, off, this.lim, Math.round(LANE_EASE / track.ds))));
    }
    this.surface = surfaceFor(track);
    this.grips = this.paths.map((p) => Float64Array.from(p.d, (d, i) => this.surface.nodeGrip(i, d)));
  }

  get zero(): number {
    return (this.offsets.length - 1) / 2;
  }

  /** Lane index (fractional) for an offset δ. */
  laneOf(delta: number): number {
    const u = delta / this.step + this.zero;
    return clamp(u, 0, this.offsets.length - 1);
  }

  /** Racing-line lateral position at s. */
  lineD(s: number): number {
    return interpNode(this.line.d, s / this.track.ds);
  }

  /** Sideways slope of the racing line at s (metres across per metre along the centerline). */
  lineSlope(s: number): number {
    const i = segIndex(s, this.track), d = this.line.d;
    return (d[(i + 1) % d.length] - d[i]) / this.track.ds;
  }

  /** Lateral position for offset δ at s (not clamped: the car may be in the run-off). */
  dOf(s: number, delta: number): number {
    return this.lineD(s) + delta;
  }

  /** Lateral position for offset δ at s (clamped to the road, like the lanes). */
  dAt(s: number, delta: number): number {
    return clamp(this.lineD(s) + delta, -this.lim, this.lim);
  }

  /** Bilinear sample of per-lane node arrays (one per lane) at (s, δ). */
  sample(arrs: Float64Array[], s: number, delta: number): number {
    const u = s / this.track.ds;
    const l = this.laneOf(delta);
    const a = Math.floor(l), b = Math.min(a + 1, this.offsets.length - 1), t = l - a;
    const va = interpNode(arrs[a], u);
    return t === 0 ? va : va * (1 - t) + interpNode(arrs[b], u) * t;
  }

  /** `sample` over lanes fetched on demand (`get(k)` gives lane k's node array). */
  sampleWith(get: (k: number) => Float64Array, s: number, delta: number): number {
    const u = s / this.track.ds;
    const l = this.laneOf(delta);
    const a = Math.floor(l), b = Math.min(a + 1, this.offsets.length - 1), t = l - a;
    const va = interpNode(get(a), u);
    return t === 0 ? va : va * (1 - t) + interpNode(get(b), u) * t;
  }

  /** Per-lane curvature arrays. */
  readonly kappas: Float64Array[];

  /** Path length per metre of centerline (segment-constant, so stepping is exact on a lane). */
  stretch(s: number, delta: number): number {
    const i = segIndex(s, this.track);
    const l = this.laneOf(delta);
    const a = Math.floor(l), b = Math.min(a + 1, this.offsets.length - 1), t = l - a;
    const la = this.paths[a].segLen[i], lb = this.paths[b].segLen[i];
    return (la * (1 - t) + lb * t) / this.track.ds;
  }

  kappa(s: number, delta: number): number {
    if (this.kappas.length === 0) for (const p of this.paths) this.kappas.push(p.kappa);
    return this.sample(this.kappas, s, delta);
  }
}

/**
 * The track's surface (kerbs; rain later). Kerbs are placed once per track from the geometric
 * racing line (where it comes near the edge in a corner), whatever line a car drives, so they
 * stay put when the lines change (phase D).
 */
const surfaceCache = new WeakMap<Track, Surface>();
export function surfaceFor(track: Track): Surface {
  let s = surfaceCache.get(track);
  if (!s) surfaceCache.set(track, (s = new Surface(track, geometricLine(track))));
  return s;
}

/**
 * The geometric racing line (`racingLine`), cached per track: kerbs and corner names come from it,
 * so they stay put whatever line a class drives (phase D: names from the class line shifted T3 to T4).
 */
const geoCache = new WeakMap<Track, TrackPath>();
export function geometricLine(track: Track): TrackPath {
  let l = geoCache.get(track);
  // Stored (linecache): pathFromOffsets of the stored offsets is exactly what racingLine returns.
  if (!l) geoCache.set(track, (l = pathFromOffsets(track, storedOffsets('geo', track, null, () => racingLine(track).d))));
  return l;
}

/**
 * The braking share a class's line is worked out for: under what drivers plan with (BRAKE_USE), so
 * a driver braking later than planned (bravery, a corner over race pace) can still make the
 * corner. Worked out at BRAKE_USE, the line braked and turned right at the limit into Laguna's
 * hairpin: a car a little over the plan slid wide, and MX-5 crashes tripled. 0.8% slower a lap.
 */
export const LINE_BRAKE_USE = 0.9;

/**
 * How far from the road edge the fastest line keeps the car's body off a kerb (m): room for a
 * slide (0.4 left cars that slid wide no room: spins and offs more than doubled at Laguna). The
 * line's centre keeps 1.5 m from the edge there, as the old line did everywhere. On a kerb it may use that too (KERB_REACH), wheels on the kerb, for its grip cost
 * and spin risk (kerbs as width, phase D).
 */
export const EDGE_KEEP = 0.6;
export const KERB_REACH = 0.6;

/** Bounds for the fastest line: EDGE_KEEP inside dHard, and up to `kerbUse`·KERB_REACH more where a kerb lines that edge. */
export function lineBounds(track: Track, kerbUse = 1): LineBounds {
  const k = surfaceFor(track).kerbs, lim = dHard(track) - EDGE_KEEP, extra = kerbUse * KERB_REACH;
  const lo = new Float64Array(track.n), hi = new Float64Array(track.n);
  for (let i = 0; i < track.n; i++) {
    hi[i] = lim + (k.left[i] ? extra : 0);
    lo[i] = -lim - (k.right[i] ? extra : 0);
  }
  return { lo, hi };
}

/**
 * Lanes around the fastest line for a car spec (driven at full grip, braking as drivers plan to),
 * cached per track, spec and physics. One line per class: a driving style changes how the car is
 * driven along it (its plans), not the line. Worked out per style, the fastest lines differed by
 * under 10 cm: a point-mass car has no rotation, which is where V and U lines really differ.
 */
const fastCache = new WeakMap<Track, Map<string, LaneSet>>();
export function fastLanes(track: Track, spec: CarSpec, physics: Partial<PhysicsParams> = {}): LaneSet {
  let byKey = fastCache.get(track);
  if (!byKey) fastCache.set(track, (byKey = new Map()));
  const { id: _id, ...shape } = spec;
  const key = JSON.stringify([shape, physics.gripLevel ?? 1, physics.drag ?? true]);
  let ls = byKey.get(key);
  if (!ls) {
    const phys = { ...(physics.gripLevel !== undefined ? { gripLevel: physics.gripLevel } : {}), ...(physics.drag !== undefined ? { drag: physics.drag } : {}) };
    const model = new CarModel(spec, phys);
    const d = storedOffsets('fast', track, key, () => fastLine(track, lineBounds(track), { model, brakeUse: LINE_BRAKE_USE, surface: surfaceFor(track) }).d);
    byKey.set(key, (ls = new LaneSet(track, pathFromOffsets(track, d))));
  }
  return ls;
}

/** Share of the braking a style plans with: BRAKE_USE ± BRAKE_STYLE/2 from early and smooth (0) to late and hard (1). */
export const BRAKE_STYLE = 0.05;
export const brakeUseFor = (style: DriverStyle | undefined) => (style ? BRAKE_USE + (style.braking - 0.5) * BRAKE_STYLE : BRAKE_USE);

/**
 * Share of the maximum braking drivers plan with. The rest is a safety margin: braking bumps,
 * misjudged grip, and room for a brave driver to brake later without overshooting.
 */
export const BRAKE_USE = 0.94;

const invSqOf = (v: Float64Array) => v.map((x) => 1 / Math.max(x * x, 1e-6));

/**
 * Speed plans for one car (or car + driver) on every lane. Each lane's profiles are solved the
 * first time something samples that lane: a car re-plans for its tyres and fuel several times a
 * race and touches only a few lanes between re-plans, so solving all of them up front was about a
 * third of a race's run time. A lane's numbers don't depend on when it is solved.
 */
export class LanePlans {
  private readonly prof: (SpeedProfile | undefined)[];
  private readonly env: (Float64Array | undefined)[];
  private readonly inv: (Float64Array | undefined)[];
  private readonly towInv: (Float64Array | undefined)[];
  private readonly dirtyInv: (Float64Array | undefined)[];
  private readonly speedAt = (k: number) => this.profile(k).v;
  private readonly invAt = (k: number) => (this.inv[k] ??= invSqOf(this.envelope0(k)));
  private readonly towAt = (k: number) => (this.tow ? (this.towInv[k] ??= invSqOf(this.solveEnvelope(k, this.tow))) : this.invAt(k));
  private readonly dirtyAt = (k: number) => (this.dirty ? (this.dirtyInv[k] ??= invSqOf(this.solveEnvelope(k, this.dirty))) : this.invAt(k));
  /**
   * `tow` / `dirty`: effects in the fullest slipstream (less drag to help braking) and the
   * thickest dirty air (less grip). Drivers blend toward each envelope by how deep in it they
   * are, so they brake for the car they're actually driving, not the clean-air one.
   */
  constructor(readonly lanes: LaneSet, readonly model: CarModel, private readonly effects?: Effects, private readonly tow?: Effects, private readonly dirty?: Effects, readonly brakeUse = BRAKE_USE) {
    const n = lanes.paths.length;
    this.prof = new Array(n);
    this.env = new Array(n);
    this.inv = new Array(n);
    this.towInv = new Array(n);
    this.dirtyInv = new Array(n);
  }
  private solveEnvelope(k: number, effects: Effects | undefined): Float64Array {
    return solveSpeedProfile(this.lanes.paths[k], this.model, { effects, forward: false, brakeUse: this.brakeUse, grip: this.lanes.grips[k] }).v;
  }
  private envelope0(k: number): Float64Array {
    return (this.env[k] ??= this.solveEnvelope(k, this.effects));
  }
  /** Lane k's speed profile: the lap the driver really drives, braking with the share it plans with (its style). */
  profile(k: number): SpeedProfile {
    return (this.prof[k] ??= solveSpeedProfile(this.lanes.paths[k], this.model, { effects: this.effects, brakeUse: this.brakeUse, grip: this.lanes.grips[k] }));
  }
  /** Every lane's profile (solves them all). */
  get profiles(): SpeedProfile[] {
    return this.lanes.paths.map((_, k) => this.profile(k));
  }
  /** Braking envelopes (no forward pass): the speed a driver may carry at each point (solves every lane). */
  get envelopes(): Float64Array[] {
    return this.lanes.paths.map((_, k) => this.envelope0(k));
  }
  /**
   * Braking-envelope speed at (s, δ). Between lanes it interpolates 1/v², not v: in a corner
   * v² = grip / curvature and curvature is interpolated linearly, so a linear blend of speeds
   * would ask for more grip than there is whenever a car sits between two lanes.
   */
  envelope(s: number, delta: number, tow = 0, dirty = 0): number {
    // `lanes.sampleWith` for each layer, with the lane and weights worked out once (hot: racecraft
    // asks for several envelopes per car per tick).
    const L = this.lanes, u = s / L.track.ds, l = L.laneOf(delta);
    const a = Math.floor(l), b = Math.min(a + 1, L.offsets.length - 1), t = l - a;
    const at = (get: (k: number) => Float64Array) => {
      const va = interpNode(get(a), u);
      return t === 0 ? va : va * (1 - t) + interpNode(get(b), u) * t;
    };
    const clean = at(this.invAt);
    let q = clean;
    // 1/v² blends linearly (see above); each effect adds its own shift from clean air.
    if (tow > 0) q += Math.min(1, tow) * (at(this.towAt) - clean);
    if (dirty > 0) q += Math.min(1, dirty) * (at(this.dirtyAt) - clean);
    return 1 / Math.sqrt(q);
  }
  /** Planned speed at (s, δ). */
  speed(s: number, delta: number): number {
    return this.lanes.sampleWith(this.speedAt, s, delta);
  }
  get lapTime(): number {
    return this.profile(this.lanes.zero).lapTime;
  }
}

/** In-place periodic moving average over ±half samples. */
/**
 * Distance (m) over which a lane eases away from the road edge where the shifted racing line
 * would cross it. Short eases are tight kinks: being one lane off line then cost ~12 km/h at
 * an apex instead of the ~3 km/h the narrower road accounts for.
 */
export const LANE_EASE = 40;

/**
 * The racing line shifted by `off`, kept within ±lim. Where the shifted line would leave the
 * road, the correction (how far it must come back in) is spread out instead of clamped: a
 * running min (or max) over 2·r, then two moving averages over r. Each averaged value is no
 * larger in size than the correction needed at that point, so the lane stays on the road, and
 * it eases in and out over ~4·r instead of kinking.
 */
function shiftedLane(line: Float64Array, off: number, lim: number, r: number): Float64Array {
  const n = line.length;
  const d = new Float64Array(n);
  const over = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    d[j] = line[j] + off;
    over[j] = d[j] > lim ? lim - d[j] : d[j] < -lim ? -lim - d[j] : 0;
  }
  const sign = off > 0 ? -1 : 1; // corrections all point back toward the centre
  const spread = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    let m = 0;
    for (let k = -2 * r; k <= 2 * r; k++) {
      const v = over[(j + k + n) % n] * sign;
      if (v > m) m = v;
    }
    spread[j] = m * sign;
  }
  smoothPeriodic(spread, r);
  smoothPeriodic(spread, r);
  for (let j = 0; j < n; j++) d[j] = clamp(d[j] + spread[j], -lim, lim);
  return d;
}

function smoothPeriodic(a: Float64Array, half: number): void {
  const n = a.length;
  const src = Float64Array.from(a);
  let sum = 0;
  for (let k = -half; k <= half; k++) sum += src[(k + n) % n];
  const w = 2 * half + 1;
  for (let i = 0; i < n; i++) {
    a[i] = sum / w;
    sum += src[(i + half + 1) % n] - src[(i - half + n) % n];
  }
}

export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

export function segIndex(s: number, track: Track): number {
  const u = (((s % track.length) + track.length) % track.length) / track.ds;
  return Math.min(Math.floor(u), track.n - 1);
}

function interpNode(arr: Float64Array, u: number): number {
  const n = arr.length;
  u = ((u % n) + n) % n;
  const i = Math.min(Math.floor(u), n - 1);
  const t = u - i;
  return arr[i] * (1 - t) + arr[(i + 1) % n] * t;
}
