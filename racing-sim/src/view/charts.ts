import type { Race } from '../core';
import { fmtTime } from './draw';

/**
 * The result panel's Charts tab (no DOM, so it can be tested), read from the logs only (rule 4):
 * lap times, gap to the leader and position, lap by lap. Every car is a thin grey line; the
 * highlighted ones (a few at a time) are drawn in their livery colour with their name at the end
 * of the line, so identity never rests on telling twenty colours apart. Laps run behind the
 * safety car are shaded.
 */
export type ChartKind = 'laps' | 'gap' | 'pos';
export const CHART_KINDS: { kind: ChartKind; label: string }[] = [
  { kind: 'laps', label: 'Lap times' },
  { kind: 'gap', label: 'Gap to leader' },
  { kind: 'pos', label: 'Position' },
];

export interface LapSeries {
  /** Entrant index. */
  i: number;
  name: string;
  color: string;
  /** Per completed lap (index 0 = lap 1): lap time (s), time behind the first car to finish that lap (s), position at the line. */
  laps: number[];
  gaps: number[];
  pos: number[];
}

export interface LapChartData {
  /** In classification order. */
  cars: LapSeries[];
  /** Laps (1-based) the leader ran with the safety car out for some of it. */
  scLaps: number[];
}

export function lapChartData(r: Race, order: number[]): LapChartData {
  const cts = order.map((i) => r.cars[i].crossTimes);
  const nLaps = Math.max(0, ...cts.map((ct) => ct.length - 1));
  // Per lap: who crossed the line to finish it, in order (first = the leader then).
  const lead: number[] = [], ranks: Map<number, number>[] = [];
  for (let n = 1; n <= nLaps; n++) {
    const done = cts.map((ct, k) => ({ k, t: ct[n] })).filter((x) => x.t !== undefined).sort((a, b) => a.t - b.t);
    lead.push(done[0]?.t ?? NaN);
    ranks.push(new Map(done.map((x, p) => [x.k, p + 1])));
  }
  const cars = order.map((i, k): LapSeries => {
    const ct = cts[k], laps = ct.slice(1).map((t, n) => t - ct[n]);
    return {
      i, name: r.cars[i].entrant.driver.name, color: r.cars[i].entrant.color, laps,
      gaps: laps.map((_, n) => ct[n + 1] - lead[n]),
      pos: laps.map((_, n) => ranks[n].get(k) ?? NaN),
    };
  });
  const scLaps: number[] = [];
  const ct = order.length ? r.cars[order[0]].crossTimes : [];
  for (let n = 0; n + 1 < ct.length; n++) {
    const a = Math.floor(ct[n] / r.dt), b = Math.min(r.scLog.length - 1, Math.ceil(ct[n + 1] / r.dt));
    for (let k = Math.max(0, a); k <= b; k++) if (!Number.isNaN(r.scLog[k])) { scLaps.push(n + 1); break; }
  }
  return { cars, scLaps };
}

const values = (c: LapSeries, kind: ChartKind) => (kind === 'laps' ? c.laps : kind === 'gap' ? c.gaps : c.pos);

/** A robust top for a range: outliers (lap 1, spins, the safety car, lapped cars) would flatten the rest. */
function robustHi(xs: number[], lo: number, minSpan: number): number {
  const all = [...xs].sort((a, b) => a - b);
  if (!all.length) return lo + minSpan;
  const q90 = all[Math.floor(0.9 * (all.length - 1))];
  return Math.max(lo + minSpan, Math.min(all[all.length - 1], q90 + Math.max(minSpan / 2, (q90 - lo) * 0.6)));
}

/** The y range [top value, bottom value] for a chart (top is better: faster, closer, ahead). */
function yRange(d: LapChartData, kind: ChartKind): [number, number] {
  if (kind === 'pos') return [0.5, d.cars.length + 0.5];
  const sc = new Set(d.scLaps);
  if (kind === 'gap') {
    const xs = d.cars.flatMap((c) => c.gaps.filter(Number.isFinite));
    return [0, robustHi(xs, 0, 2) * 1.05];
  }
  const racing = d.cars.flatMap((c) => c.laps.filter((_, n) => n > 0 && !sc.has(n + 1)));
  const xs = racing.length ? racing : d.cars.flatMap((c) => c.laps);
  if (!xs.length) return [0, 1];
  const lo = Math.min(...xs), hi = robustHi(xs, lo, 1);
  const pad = Math.max(0.2, (hi - lo) * 0.06);
  return [lo - pad, hi + pad];
}

/** A round tick step giving about `n` ticks over `span`. */
function step(span: number, n: number): number {
  const raw = span / n, p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
}

/** A value as the axis and the tooltip show it. */
export function fmtValue(kind: ChartKind, v: number, axis = false): string {
  if (kind === 'pos') return `P${v}`;
  if (kind === 'gap') return v === 0 ? (axis ? '0' : 'leader') : `+${v.toFixed(axis ? 0 : 3)}${axis ? ' s' : ''}`;
  return axis ? fmtTime(v).replace(/(\.\d)\d\d$/, '$1') : fmtTime(v);
}

export interface LapChart {
  svg: string;
  /** The point nearest a position in the chart's own pixels (within 14 px), highlighted lines first. */
  nearest(x: number, y: number): { i: number; name: string; lap: number; value: number; x: number; y: number } | null;
  /** Some values are off the scale (lap 1, spins, the safety car, lapped cars) and sit on the bottom edge. */
  clipped: boolean;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function lapChart(d: LapChartData, highlight: ReadonlySet<number>, kind: ChartKind = 'laps', W = 760, H = 340): LapChart {
  const M = { l: 58, r: 92, t: 12, b: 30 };
  const nLaps = Math.max(1, ...d.cars.map((c) => c.laps.length));
  const [lo, hi] = yRange(d, kind);
  const px = (lap: number) => M.l + (nLaps === 1 ? 0.5 : (lap - 1) / (nLaps - 1)) * (W - M.l - M.r);
  const py = (v: number) => M.t + ((v - lo) / (hi - lo)) * (H - M.t - M.b);
  const clampY = (v: number) => Math.min(py(hi), Math.max(py(lo), py(v)));
  const parts: string[] = [];
  // Safety-car laps.
  const band = (W - M.l - M.r) / Math.max(1, nLaps - 1);
  for (const n of d.scLaps) parts.push(`<rect x="${(px(n) - band / 2).toFixed(1)}" y="${M.t}" width="${band.toFixed(1)}" height="${H - M.t - M.b}" fill="#d9b44a" opacity=".09"/>`);
  // Grid and axes (recessive).
  const ys = kind === 'pos' ? (d.cars.length > 12 ? 2 : 1) : step(hi - lo, 5);
  const first = kind === 'pos' ? 1 : Math.ceil(lo / ys) * ys;
  for (let v = first; v <= hi; v += ys) {
    // Positions sit exactly on their grid lines, which hid the grey cars: no lines there.
    if (kind !== 'pos') parts.push(`<line x1="${M.l}" x2="${W - M.r}" y1="${py(v).toFixed(1)}" y2="${py(v).toFixed(1)}" stroke="#2a2f38"/>`);
    parts.push(`<text x="${M.l - 6}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end" class="ax">${fmtValue(kind, v, true)}</text>`);
  }
  const xs = Math.max(1, step(nLaps, 8));
  for (let n = 1; n <= nLaps; n += n === 1 && xs > 1 ? xs - 1 : xs) parts.push(`<text x="${px(n).toFixed(1)}" y="${H - M.b + 16}" text-anchor="middle" class="ax">${n}</text>`);
  parts.push(`<text x="${W - M.r}" y="${H - 4}" text-anchor="end" class="ax">lap</text>`);
  // Lines: grey ones first, highlighted on top with a surface ring. A car's line ends where it stopped.
  const path = (c: LapSeries) => values(c, kind).map((v, n) => (Number.isFinite(v) ? `${n ? 'L' : 'M'}${px(n + 1).toFixed(1)} ${clampY(v).toFixed(1)}` : '')).join('').replace(/^L/, 'M');
  const grey = d.cars.filter((c) => !highlight.has(c.i));
  const lit = d.cars.filter((c) => highlight.has(c.i));
  for (const c of grey) if (c.laps.length) parts.push(`<path d="${path(c)}" fill="none" stroke="#6b7380" stroke-width="1.2" opacity=".45" data-i="${c.i}"/>`);
  const labels: { y: number; c: LapSeries; x: number }[] = [];
  for (const c of lit) {
    const vs = values(c, kind);
    if (!vs.length) continue;
    parts.push(`<path d="${path(c)}" fill="none" stroke="#14161a" stroke-width="4.5" stroke-linejoin="round" opacity=".9"/>`);
    parts.push(`<path d="${path(c)}" fill="none" stroke="${c.color}" stroke-width="2" stroke-linejoin="round" data-i="${c.i}"/>`);
    const last = vs.length;
    parts.push(`<circle cx="${px(last).toFixed(1)}" cy="${clampY(vs[last - 1]).toFixed(1)}" r="3.5" fill="${c.color}" stroke="#14161a" stroke-width="2"/>`);
    labels.push({ y: clampY(vs[last - 1]), c, x: px(last) + 8 });
  }
  // End labels, nudged apart so they don't overlap.
  labels.sort((a, b) => a.y - b.y);
  for (let k = 1; k < labels.length; k++) labels[k].y = Math.max(labels[k].y, labels[k - 1].y + 13);
  for (const { y, c, x } of labels) parts.push(`<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" class="lbl">${esc(c.name)}</text>`);
  const clipped = kind !== 'pos' && d.cars.some((c) => values(c, kind).some((v) => v > hi));
  const svg = `<svg class="lapchart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${CHART_KINDS.find((k) => k.kind === kind)!.label} per car">${parts.join('')}<g class="hover"></g></svg>`;

  const nearest: LapChart['nearest'] = (x, y) => {
    let best: ReturnType<LapChart['nearest']> = null, bd = 14 * 14;
    for (const pass of [lit, grey]) {
      for (const c of pass) values(c, kind).forEach((v, n) => {
        if (!Number.isFinite(v)) return;
        const cx = px(n + 1), cy = clampY(v), dd = (cx - x) ** 2 + (cy - y) ** 2;
        if (dd < bd) { bd = dd; best = { i: c.i, name: c.name, lap: n + 1, value: v, x: cx, y: cy }; }
      });
      if (best) return best;
    }
    return best;
  };
  return { svg, nearest, clipped };
}

/** The Charts tab's body: which chart, the chart, and a row of driver chips (click to highlight). */
export function chartsHtml(d: LapChartData, kind: ChartKind, highlight: ReadonlySet<number>, chart: LapChart): string {
  const chips = d.cars.map((c) => `<button class="chip${highlight.has(c.i) ? ' on' : ''}" data-hl="${c.i}" title="Highlight ${esc(c.name)}"><span class="sw" style="background:${c.color}"></span>${esc(c.name)}</button>`).join('');
  const kinds = CHART_KINDS.map((k) => `<button class="ck${k.kind === kind ? ' on' : ''}" data-chart="${k.kind}">${k.label}</button>`).join('');
  const notes = [
    kind === 'laps' ? 'faster ↑' : 'ahead ↑ · at each line crossing',
    chart.clipped ? (kind === 'gap' ? 'cars further back (lapped) sit on the bottom edge' : 'slower laps sit on the bottom edge') : '',
  ].filter(Boolean).map((n) => `<span class="note">${n}</span>`).join('');
  return `<div class="charts">
    <div class="ctitle"><span class="kinds">${kinds}</span>${notes}${d.scLaps.length ? ' <span class="note"><span class="scsw"></span>safety car</span>' : ''}</div>
    <div class="cwrap">${chart.svg}<div class="tip" hidden></div></div>
    <div class="chips">${chips}</div>
  </div>`;
}
