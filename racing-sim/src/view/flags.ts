// Flags in the viewer (phase I): yellow sectors along the road edges, the VSC and red flag, and
// debris on the road, from the marshals' logs. Pure display: nothing here is read back by the race.
import type { FlagMode, Race } from '../core';
import type { View } from './draw';

/** The marshals' flags at viewer time t: each sector's level and the mode (null with flags off). */
export function flagsAt(r: Race, t: number): { levels: Uint8Array; mode: FlagMode } | null {
  const M = r.marshals;
  if (!M) return null;
  const L = M.log;
  let lo = 0, hi = L.length - 1, k = 0;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (L[m].t <= t) { k = m; lo = m + 1; } else hi = m - 1;
  }
  return L[k];
}

const YELLOW = '#ffd21a', RED = '#ff3b30';

/** Yellow sectors as a strip along each road edge (two strips for a double yellow); the whole lap for the VSC or the red flag. */
export function drawFlags(ctx: CanvasRenderingContext2D, cam: View, r: Race, t: number): void {
  const f = flagsAt(r, t), M = r.marshals;
  if (!f || !M) return;
  const tr = r.track, L = tr.length, half = tr.width / 2;
  const n = M.bounds.length;
  const whole = f.mode === 'vsc' || f.mode === 'red';
  const px = Math.max(1.5, 0.6 * cam.scale);
  ctx.save();
  ctx.lineCap = 'butt';
  for (let k = 0; k < n; k++) {
    const lv = whole ? (f.mode === 'red' ? 2 : 1) : f.levels[k];
    if (!lv) continue;
    const a = M.bounds[k], b = k + 1 < n ? M.bounds[k + 1] : M.bounds[0] + L;
    ctx.strokeStyle = f.mode === 'red' ? RED : YELLOW;
    ctx.lineWidth = px;
    ctx.setLineDash(f.mode === 'vsc' ? [6 * px, 4 * px] : []);
    const offs = lv === 2 && !whole ? [1.2, 2.4] : [1.4];
    for (const side of [-1, 1]) for (const o of offs) {
      ctx.beginPath();
      for (let s = a; s <= b; s += 8) {
        const p = tr.toXY(s % L, side * (half + o));
        const x = cam.ox + p.x * cam.scale, y = cam.oy - p.y * cam.scale;
        if (s === a) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Debris on the road at t: small light fragments. */
export function drawDebris(ctx: CanvasRenderingContext2D, cam: View, r: Race, t: number): void {
  const M = r.marshals;
  if (!M || !M.debris.length) return;
  const sz = Math.max(1.5, 0.35 * cam.scale);
  ctx.save();
  ctx.fillStyle = '#d8dce4';
  ctx.strokeStyle = '#30343c';
  ctx.lineWidth = 1;
  for (const p of M.debris) {
    if (p.t0 > t || p.t1 <= t) continue;
    const q = r.track.toXY(p.s, p.d);
    const x = cam.ox + q.x * cam.scale, y = cam.oy - q.y * cam.scale;
    ctx.beginPath();
    ctx.rect(x - sz / 2, y - sz / 2, sz, sz * 0.6);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** The flag banner for the tower at t: the red flag or the VSC ('' for none; the safety car has its own). */
export function flagBanner(r: Race, t: number): string {
  const f = flagsAt(r, t);
  if (!f) return '';
  if (f.mode === 'red') return '<div class="scb red">RED FLAG</div>';
  if (f.mode === 'vsc') {
    let ending = false;
    for (const e of r.events) {
      if (e.t > t) break;
      if (e.type !== 'flag') continue;
      if (e.text === 'VSC ending') ending = true;
      else if (e.text.startsWith('Virtual safety car')) ending = false;
    }
    return `<div class="scb vsc">${ending ? 'VSC ENDING' : 'VIRTUAL SAFETY CAR'}</div>`;
  }
  return '';
}

/** Time penalties so far for car i at viewer time t (decided by then), in seconds, and whether it has been black-flagged. */
export function penaltyAt(r: Race, i: number, t: number): { time: number; black: boolean } {
  const S = r.stewards;
  if (!S) return { time: 0, black: false };
  let time = 0;
  for (const c of S.cases) if (c.car === i && c.decidedAt <= t && typeof c.penalty === 'number') time += c.penalty;
  let black = false;
  if (S.black[i]) for (const e of r.events) { if (e.t > t) break; if (e.type === 'stewards' && e.cars[0] === i && e.text.startsWith('Black flag')) black = true; }
  return { time, black };
}
