/**
 * An optional store for solved racing lines (their offsets d), so a process doesn't solve the
 * same line again that another one already did: each test file, batch worker and CLI run used to
 * spend 1–2 s per track on the fastest line before its first race.
 *
 * Core stays free of Node: the store is plugged in from outside (`useLineStore`; Node's is in
 * `src/cli/line-store.ts`) and nothing is stored without one. The key covers the track's geometry
 * and the solver's inputs; the store's own version (a hash of the code that solves lines) covers
 * the rest, so a stored line is exactly the one the solver would give.
 */
import type { Track } from './track';

export interface LineStore {
  get(key: string, n: number): Float64Array | undefined;
  set(key: string, d: Float64Array): void;
}

let store: LineStore | null = null;
/** Plug in (or with null, remove) the line store. */
export function useLineStore(s: LineStore | null): void {
  store = s;
}

/** Two 32-bit FNV-1a hashes (different offsets) over the bytes, as 16 hex digits. */
function hashBytes(parts: ArrayBufferView[], text: string): string {
  let h1 = 0x811c9dc5, h2 = 0x050c5d1f;
  const mix = (b: number) => {
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b, 0x01000193) >>> 0;
    h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  };
  for (const p of parts) {
    const u = new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
    for (let i = 0; i < u.length; i++) mix(u[i]);
  }
  for (let i = 0; i < text.length; i++) mix(text.charCodeAt(i) & 0xff), mix(text.charCodeAt(i) >>> 8);
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

const trackKeys = new WeakMap<Track, string>();
/** A key for the track's geometry (its nodes and width, or widths along the lap: everything else follows from them). */
function trackKey(track: Track): string {
  let k = trackKeys.get(track);
  // Phase J: the half-widths only join the key when they vary, so other tracks keep their keys.
  if (!k) trackKeys.set(track, (k = track.varies
    ? hashBytes([track.xs, track.ys, track.halfL, track.halfR], `${track.n}|${track.width}|${track.ds}|edges`)
    : hashBytes([track.xs, track.ys], `${track.n}|${track.width}|${track.ds}`)));
  return k;
}

/** The same key for stores outside core (the viewer's, src/view/lines.ts). */
export { trackKey as geometryKey };

/**
 * The offsets `make()` solves for `kind` on `track` with `inputs` (JSON-able), from the store
 * when it has them. Stored as the exact doubles, so a stored line equals a solved one bit for bit.
 */
export function storedOffsets(kind: string, track: Track, inputs: unknown, make: () => Float64Array): Float64Array {
  if (!store) return make();
  const key = `${kind}-${trackKey(track)}-${hashBytes([], JSON.stringify(inputs))}`;
  const hit = store.get(key, track.n);
  if (hit) return hit;
  const d = make();
  store.set(key, d);
  return d;
}
