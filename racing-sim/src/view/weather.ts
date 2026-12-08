// Rain in the viewer (phase H): water on the road from the race's water log, spray behind the cars,
// and the followed car's weather row. Pure display: nothing here is read back by the race.
import { type Race, type Vec, WATER } from '../core';
import type { View } from './draw';

/** Nodes per row of the race's water log (race.ts WATER_LOG_NODES). */
const LOG_NODES = 4;
/** Depth shades (mm): the road darkens and blues through these; below the first it is drawn dry. */
const SHADES = [0.03, 0.1, 0.25, 0.5, 1, 2];
/** Spray: from this much water under the car (mm) and this speed (m/s), full at SPRAY_FULL mm and 60 m/s. */
const SPRAY_FROM = 0.15, SPRAY_V = 15, SPRAY_FULL = 1.2;

/** The water log entry the viewer clock is in (the latest at or before t), or −1. */
export function waterIndex(r: Race, t: number): number {
  const L = r.waterLog;
  let lo = 0, hi = L.length - 1, k = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (L[m].t <= t) { k = m; lo = m + 1; } else hi = m - 1;
  }
  return k;
}

/** Water depth (mm) in the log entry k under a car at (s, d): the two tyre tracks' mean. */
export function waterUnder(r: Race, k: number, s: number, d: number): number {
  if (k < 0 || !r.water) return 0;
  const g = r.waterLog[k].grid, cells = r.water.cells, off = r.track.gridOff;
  const rows = g.length / cells;
  const row = Math.min(rows - 1, Math.max(0, Math.round(((s / r.track.ds) % r.track.n) / LOG_NODES) % rows));
  const at = (x: number) => {
    const c = Math.floor((x + off) / WATER.cell);
    return c < 0 || c >= cells ? 0 : g[row * cells + c] / 40;
  };
  return (at(d - 0.8) + at(d + 0.8)) / 2;
}

/** Paths of the water in a log entry, in world metres, one per shade (cached per race and entry). */
const pathCache = new WeakMap<Race, Map<number, Path2D[]>>();
function waterPaths(r: Race, k: number): Path2D[] {
  let byK = pathCache.get(r);
  if (!byK) pathCache.set(r, (byK = new Map()));
  const got = byK.get(k);
  if (got) return got;
  const g = r.waterLog[k].grid, cells = r.water!.cells, t = r.track, off = t.gridOff, span = t.gridSpan;
  const rows = g.length / cells, cw = WATER.cell;
  const paths = SHADES.map(() => new Path2D());
  for (let row = 0; row < rows; row++) {
    const s0 = row * LOG_NODES * t.ds, s1 = Math.min((row + 1) * LOG_NODES * t.ds, t.length) + 0.3;
    // Runs of cells in the same shade, as one quad each.
    let c = 0;
    while (c < cells) {
      const sh = shadeOf(g[row * cells + c] / 40);
      let e = c + 1;
      while (e < cells && shadeOf(g[row * cells + e] / 40) === sh) e++;
      if (sh >= 0) {
        const d0 = -off + c * cw, d1 = Math.min(span - off, -off + e * cw);
        const a = t.toXY(s0, d0), b = t.toXY(s1, d0), cc = t.toXY(s1, d1), dd = t.toXY(s0, d1);
        const p = paths[sh];
        p.moveTo(a.x, a.y); p.lineTo(b.x, b.y); p.lineTo(cc.x, cc.y); p.lineTo(dd.x, dd.y); p.closePath();
      }
      c = e;
    }
  }
  if (byK.size > 64) byK.delete(byK.keys().next().value!);
  byK.set(k, paths);
  return paths;
}
function shadeOf(h: number): number {
  let k = -1;
  for (let i = 0; i < SHADES.length; i++) if (h >= SHADES[i]) k = i;
  return k;
}

/**
 * The water on the road at the viewer clock, over the tarmac: darker and bluer the deeper it is, so
 * a drying line shows as a lighter band and standing water as pools.
 */
export function drawWater(ctx: CanvasRenderingContext2D, v: View, r: Race, t: number): void {
  if (!r.water) return;
  const k = waterIndex(r, t);
  if (k < 0) return;
  const paths = waterPaths(r, k);
  ctx.save();
  ctx.setTransform(v.scale, 0, 0, -v.scale, v.ox, v.oy);
  for (let i = 0; i < paths.length; i++) {
    const f = (i + 1) / SHADES.length;
    ctx.fillStyle = `rgba(${Math.round(40 - 20 * f)}, ${Math.round(70 - 10 * f)}, ${Math.round(110 + 40 * f)}, ${(0.07 + 0.28 * f).toFixed(3)})`;
    ctx.fill(paths[i]);
  }
  ctx.restore();
}

/** Spray behind a car: a plume of mist off the rear tyres, by the water under it and its speed. */
export function drawSpray(ctx: CanvasRenderingContext2D, v: View, p: Vec, heading: number, h: number, speed: number, len: number): void {
  if (h < SPRAY_FROM || speed < SPRAY_V) return;
  const amt = Math.min(1, (h - SPRAY_FROM) / (SPRAY_FULL - SPRAY_FROM)) * Math.min(1, (speed - SPRAY_V) / (60 - SPRAY_V));
  if (amt <= 0.02) return;
  const cx = Math.cos(heading), cy = Math.sin(heading);
  const X = (x: number) => v.ox + x * v.scale, Y = (y: number) => v.oy - y * v.scale;
  // Puffs further back are bigger and fainter; the plume lengthens with speed.
  const reach = 6 + 14 * amt;
  for (let j = 0; j < 5; j++) {
    const f = (j + 0.5) / 5, back = len / 2 + f * reach;
    const x = p.x - cx * back, y = p.y - cy * back;
    const rad = Math.max(2, (1 + 2.2 * f) * v.scale);
    ctx.fillStyle = `rgba(220, 228, 238, ${(0.32 * amt * (1 - 0.8 * f)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(X(x), Y(y), rad, 0, 7);
    ctx.fill();
  }
}

/** The rain at the viewer clock (0–1) and the water on the line the field drives (mm), from the rain log. */
export function rainAt(r: Race, t: number): { rain: number; line: number } | null {
  const L = r.rainLog;
  if (!L.length) return null;
  let k = 0;
  for (let i = 0; i < L.length && L[i].t <= t; i++) k = i;
  return { rain: L[k].rain, line: L[k].line };
}

/** Words for the rain (scenario intensity 0–1). */
export function rainWords(x: number): string {
  return x <= 0.01 ? 'No rain' : x < 0.15 ? 'Drizzle' : x < 0.4 ? 'Light rain' : x < 0.7 ? 'Steady rain' : 'Heavy rain';
}

/** Words for the water under a car or on the line (mm), by what it means for the tyres. */
export function waterWords(h: number): string {
  return h < 0.03 ? 'dry' : h < 0.15 ? 'damp' : h < 0.8 ? 'wet' : h < 2 ? 'very wet' : 'standing water';
}
