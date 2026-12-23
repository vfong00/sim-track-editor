import { type CarModel, type Effects } from './model';
import { brakeBack, type PathLike, solveSpeedProfile } from './profile';

/** Nodes solved at a time. Of 64, 128 and 256, 256 was quickest: each block pays for finding a node to start from. */
const BLOCK = 256;
/**
 * How far (as a share) the next node must clear a node's corner speed for the solve to start
 * there. Braking falls as cornering load rises, so a slower car can brake a hair harder near the
 * limit and the bound below isn't exact: with no margin, one lane in 936 was 1e-6 off at Yas.
 */
const CLEAR = 1.001;

/**
 * A closed lane's braking envelope (`solveSpeedProfile` with `forward: false`) as 1/v², solved a
 * block at a time where it is asked for. Drivers look a few seconds ahead on many lanes and
 * re-plan often, so most of a full solve was never read. The numbers are the full solve's, bit for
 * bit (tests/envelope.test.ts).
 */
export class BlockEnvelope {
  /** 1/v² per node; only the nodes made `ready` are filled in. */
  readonly inv: Float64Array;
  private readonly done: Uint8Array;
  /** The effects at a node on a kerb or a wet road (one object, rewritten per node). */
  private readonly onSurface: Effects;

  constructor(private readonly path: PathLike, private readonly model: CarModel, private readonly effects: Effects, private readonly brakeUse: number, private readonly grip: Float64Array) {
    this.inv = new Float64Array(path.n);
    this.done = new Uint8Array(Math.ceil(path.n / BLOCK));
    this.onSurface = { ...effects };
  }

  /** Solve what nodes i and j need, if it isn't yet. */
  ready(i: number, j: number): void {
    const a = Math.floor(i / BLOCK), b = Math.floor(j / BLOCK);
    if (!this.done[a]) this.solve(a);
    if (!this.done[b]) this.solve(b);
  }

  private at(i: number): Effects {
    const g = this.grip[i];
    if (g === 1) return this.effects;
    this.onSurface.grip = this.effects.grip * g;
    return this.onSurface;
  }

  private back(i: number, v: number, next: number): number {
    return next >= v ? v : brakeBack(this.model, this.path.kappa[i], this.path.segLen[i], this.at(i), this.brakeUse, v, next);
  }

  private solve(block: number): void {
    const { n, kappa } = this.path;
    const first = block * BLOCK, last = Math.min(n, first + BLOCK) - 1 - first;
    // Speeds from the block's first node on, starting as the corner speeds.
    const v: number[] = [];
    const cornersTo = (q: number) => { for (let k = v.length; k <= q; k++) { const i = (first + k) % n; v.push(this.model.cornerSpeed(kappa[i], this.at(i))); } };
    // The braking pass runs backwards, so it can start at any node nothing further on slows: one
    // that a car could take at its corner speed even if it had to stop dead at `end`.
    let start = -1;
    for (let ahead = BLOCK; start < 0; ahead *= 2) {
      const end = Math.min(last + ahead, last + n);
      cornersTo(end);
      let next = 0;
      for (let q = end - 1; q >= last; q--) {
        if (next >= v[q] * CLEAR) { start = q; break; }
        next = this.back((first + q) % n, v[q], next);
      }
      if (start < 0 && end === last + n) { this.solveAll(); return; }
    }
    // Two rounds, as the full solver runs them.
    for (let round = 0; round < 2; round++) for (let q = start - 1; q >= 0; q--) v[q] = this.back((first + q) % n, v[q], v[q + 1]);
    for (let q = 0; q <= last; q++) this.inv[first + q] = invSq(v[q]);
    this.done[block] = 1;
  }

  /** No node to start from (a lap flat out everywhere): the full solve. */
  private solveAll(): void {
    const { v } = solveSpeedProfile(this.path, this.model, { effects: this.effects, forward: false, brakeUse: this.brakeUse, grip: this.grip });
    for (let i = 0; i < v.length; i++) this.inv[i] = invSq(v[i]);
    this.done.fill(1);
  }
}

const invSq = (v: number) => 1 / Math.max(v * v, 1e-6);
