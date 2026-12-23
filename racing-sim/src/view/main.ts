/// <reference types="vite/client" />
import {
  buildTrack, CAR_LENGTH, CAR_WIDTH, dataUrlBytes, decodeScenario, encodeScenario, FRAME_STRIDE as F, formatError, LaneSet, parseScenario,
  LIGHTS, pngPixels, qualifyingRun, readPng, Race, type Scenario, NEUTRAL_STYLE, TYRE, ScenarioBuildError, COMPOUNDS, laneOfS, laneXY, pitGeometry, scenarioLanes, scenarioRaceOptions, STATUS, Track, trackKey, type Vec,
} from '../core';
import { ScenarioEditor } from '../editor/scenario-editor';
import { BATTLE_MAX, BATTLE_MIN, BATTLE_NEAR, battleGroup, type CamMode, centred, clampZoom, FOLLOW_SCALE, frame as frameView, zoomAt } from './camera';
import { decisionText, RaceAt } from './at';
import { drawCar, drawTrack, fitView, fmtTime, type View } from './draw';
import { brakeAt, drawParticles, drawSkidMarks, puffsAt, skidMarksAt, sparksAt } from './effects';
import { type Livery, liveries } from './livery';
import { prepareLines } from './lines';
import { drawMinimap } from './minimap';
import { statRows } from './stats';
import { drawTimeline, timelineDuration } from './timeline';
import { deltaToBest, nextMode, sectorBoard, sectorCell, type SectorCell, TOWER_LABEL, TOWER_MODES, type TowerMode, fastestLaps, towerCell } from './tower';
import { drawSpeedTrace, pedals, type TracePoint } from './trace';
import { raceOver, raceSummary, summaryHtml } from './summary';
import { type ChartKind, chartsHtml, fmtValue, type LapChart, lapChart, lapChartData } from './charts';
import { qualiHtml, qualiSummary } from './quali';
import { fmtSpeed, setSpeedUnit, speedUnit } from './units';
import { drawDebris, drawFlags, flagBanner, penaltyAt } from './flags';
import { drawSpray, drawWater, rainAt, rainWords, waterIndex, waterUnder, waterWords } from './weather';
import { Director, DIRECTOR } from './director';
import { type Call, callText, type CaseGroup, gameCases, RUNGS, scoreCall, STEWARD_GAME, tally, tallyText, verdictCall } from './steward';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('c');
const ctx = canvas.getContext('2d')!;
const traceCanvas = $<HTMLCanvasElement>('trace');
const tctx = traceCanvas.getContext('2d')!;
const tlCanvas = $<HTMLCanvasElement>('tl');
const tlctx = tlCanvas.getContext('2d')!;
const miniCanvas = $<HTMLCanvasElement>('mini');
const mctx = miniCanvas.getContext('2d')!;
const info = $('info'), hud = $('hud'), tower = $('tower'), feed = $('feed');
const hudLive = $('hud-live'), hudStats = $('hud-stats');
const drawBtn = $<HTMLButtonElement>('draw'), closeBtn = $<HTMLButtonElement>('close');

/** Margin (CSS px) around the track in the overview, so the panels at the sides cover less of it. */
const OVERVIEW_PAD = 90;

const params = new URLSearchParams(location.search);
const WIDTH = 14;
let drawing = false;
let clicks: Vec[] = [];

const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16];
let speed = Number(params.get('speed') ?? 1);
let paused = false;
const camParam = params.get('cam');
let camMode: CamMode = camParam === 'all' ? 'all' : camParam === 'battle' ? 'battle' : camParam === 'director' ? 'director' : 'follow';
/** User zoom on top of the automatic follow, battle and director framing. */
const zoom = { follow: 1, battle: 1, director: 1 };
let followIdx = -1;

interface Session {
  track: Track;
  lanes: LaneSet;
  race: Race;
  scenario: Scenario;
  overview: View;
  /** The overview with the user's zoom and pan. */
  allView: View;
  cam: View;
  /** Battle cam: framing centre relative to the followed car (eased), in metres. */
  battleOff: Vec;
  /** Sim time the viewer is showing (the race is computed up to at least this, often further). */
  clock: number;
  /** Furthest time watched so far: the timeline only marks events up to here (no spoilers). */
  watched: number;
  label: string;
  /** The result panel has opened by itself for this race (it opens once, at the flag). */
  resultShown: boolean;
  /** The auto-director's plan for this race (phase K). */
  director: Director;
  /** You be the steward (phase K): the player's calls by case (index into race.stewards.cases), and cases passed over. */
  calls: Map<number, { call: Call; score: number }>;
  skipped: Set<number>;
}
let S: Session | null = null;

/**
 * You be the steward (phase K): on, the director takes you to each stewards' case; `phase` is
 * watching the race, replaying a case, asking for the call, or showing the stewards' verdict.
 */
const game = { on: params.get('steward') === '1', phase: 'watch' as 'watch' | 'replay' | 'ask' | 'reveal', group: null as CaseGroup | null, q: 0, speedBefore: 1 };
/** How far ahead of the viewer the race is computed while the director plans (s): its lookahead and the steward's replay lead. */
const DIRECTOR_AHEAD = Math.max(DIRECTOR.look, STEWARD_GAME.pre) + 2;

/** Panels sit below the toolbar, however many lines it wraps to. */
const barObserver = new ResizeObserver(() => {
  document.documentElement.style.setProperty('--bar', `${$('bar').getBoundingClientRect().bottom}px`);
});
barObserver.observe($('bar'));
/** The event feed (bottom right) shrinks so it never runs under the follow panel (top right). */
const hudObserver = new ResizeObserver(() => {
  document.documentElement.style.setProperty('--hud', `${hud.getBoundingClientRect().bottom}px`);
});
hudObserver.observe(hud);

function resize() {
  const dpr = devicePixelRatio || 1;
  for (const c of [canvas, traceCanvas, tlCanvas, miniCanvas]) {
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
  }
  if (S) S.allView = S.overview = fitView(S.track.centerline(), canvas.width, canvas.height, OVERVIEW_PAD * dpr);
}

// ---- scenarios (Phase 6) -------------------------------------------------------------------

/** Example scenarios from racing-sim/scenarios/, by file name. */
const EXAMPLES: Record<string, Scenario> = Object.fromEntries(
  Object.entries(import.meta.glob('../../scenarios/*.json', { eager: true, import: 'default' }))
    .map(([path, s]) => [path.replace(/^.*\/|\.json$/g, ''), s as Scenario]));

/** The page's old URL parameters (?seed, ?race, ?cars, ?laps) as a scenario. */
function urlScenario(): Scenario {
  return {
    version: 1,
    name: 'Random field',
    seed: Number(params.get('race') ?? 1),
    track: { type: 'generated', seed: Number(params.get('seed') ?? 7), width: WIDTH },
    race: { laps: Number(params.get('laps') ?? 10) },
    cars: [{ id: 'standard' }],
    field: { count: Number(params.get('cars') ?? 12), car: 'standard' },
  };
}

/** Built tracks and lane sets by trackKey (rule 5: the key covers every track input). */
const trackCache = new Map<string, { track: Track; lanes: LaneSet; image?: ImageData }>();

/**
 * A track image's pixels. Decoded in code (png-decode.ts, the same as Node), so every browser builds
 * the same track: Safari colour-managed the canvas path and its races differed from the CLI's. The
 * canvas is only a fallback for PNGs that decoder doesn't handle (palette, 16-bit, interlaced).
 */
async function decodePng(dataUrl: string): Promise<ImageData> {
  const bytes = dataUrlBytes(dataUrl), png = bytes && readPng(bytes);
  if (png) {
    const raw = new Uint8Array(await new Response(new Blob([png.idat]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    return pngPixels(png, raw);
  }
  const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, bmp.width, bmp.height);
  g.drawImage(bmp, 0, 0);
  return g.getImageData(0, 0, bmp.width, bmp.height);
}

async function trackFor(spec: Scenario['track']): Promise<{ track: Track; lanes: LaneSet; image?: ImageData }> {
  const key = trackKey(spec);
  let hit = trackCache.get(key);
  if (!hit) {
    const image = spec.type === 'png' ? await decodePng(spec.image) : undefined;
    const track = buildTrack(spec, image);
    hit = { track, lanes: new LaneSet(track), image };
    trackCache.set(key, hit);
    if (trackCache.size > 6) trackCache.delete(trackCache.keys().next().value!);
  }
  return hit;
}

/** The scenario the address bar's #s= link holds (cleared once another scenario runs). */
let sharedJson = '';

/** Counts runScenario calls: a newer one takes over from one still working out its lines. */
let runs = 0;

/** Validate, build and start a scenario. Returns false (and shows why) if it can't run. */
async function runScenario(s: Scenario): Promise<boolean> {
  const run = ++runs, stale = () => run !== runs;
  if (location.hash && JSON.stringify(s) !== sharedJson) history.replaceState(null, '', location.pathname + location.search);
  const res = parseScenario(s);
  if (!res.ok) { showErrors(res.errors.map(formatError)); return false; }
  setDrawing(false);
  info.textContent = `Building ${s.name}…`;
  try {
    const { track, image } = await trackFor(s.track);
    if (stale()) return true;
    await prepareLines(s, track, image, stale, (done, of) => { info.textContent = `Working out racing lines for ${s.name}… ${done} of ${of}`; });
    if (stale()) return true;
    const lanes = scenarioLanes(s, track);
    const race = new Race(scenarioRaceOptions(s, track, lanes));
    const overview = fitView(track.centerline(), canvas.width, canvas.height, OVERVIEW_PAD * (devicePixelRatio || 1));
    S = { track, lanes, race, scenario: structuredClone(s), overview, allView: overview, cam: { ...overview }, battleOff: { x: 0, y: 0 }, clock: 0, watched: 0, label: s.name, resultShown: false,
      director: new Director(race), calls: new Map(), skipped: new Set() };
  } catch (e) {
    if (stale()) return true;
    showErrors(e instanceof ScenarioBuildError ? e.errors.map(formatError) : [(e as Error).message]);
    return false;
  }
  qualiBack = null;
  $('backRace').hidden = true;
  setQuali(false);
  endCase();
  feedKey = '';
  towerKey = '';
  towerMode = 'gap';
  statsKey = '';
  followIdx = 0;
  setResult(false);
  editor.set(s);
  const n = S.race.cars.length;
  info.textContent = `${s.name} · ${S.track.length.toFixed(0)} m · ${n} cars · ${s.race.laps} laps · seed ${s.seed}`;
  console.info(`[racing-sim] scenario "${s.name}": ${S.track.length.toFixed(0)} m, ${n} cars, ${s.race.laps} laps, seed ${s.seed}`);
  return true;
}

function showErrors(errs: string[]) {
  info.textContent = `Scenario not run: ${errs[0]}${errs.length > 1 ? ` (+${errs.length - 1} more)` : ''}`;
  console.warn('[racing-sim] scenario errors:\n' + errs.join('\n'));
  setEditor(true);
}

/** Show or hide the scenario editor panel (and light its menu item while open). */
function setEditor(open: boolean) {
  editorBox.hidden = !open;
  $('edit').classList.toggle('on', open);
}

const summaryBox = $('summary');
/** Show or hide the result panel. It can only open once the viewer has reached the end of the race. */
function setResult(open: boolean) {
  const s = S;
  const over = !!s && raceOver(s.race, new RaceAt(s.race, s.clock).k);
  if (open && s && over && summaryBox.hidden) renderSummary();
  summaryBox.hidden = !(open && over);
  $('result').classList.toggle('on', !summaryBox.hidden);
}

/** The result panel's tab, and the Charts tab's highlighted cars (per race; null = the default pick). */
let summaryTab: 'result' | 'charts' | 'stewards' = 'result';
let chartRace: Race | null = null;
let chartHighlight: Set<number> | null = null;
let lapChartNow: LapChart | null = null;
let chartKind: ChartKind = 'laps';

function renderSummary() {
  const s = S;
  if (!s) return;
  const sum = raceSummary(s.race);
  // You be the steward: your call beside the stewards' verdict.
  const cases = s.race.stewards?.cases;
  if (cases && s.calls.size) {
    for (const row of sum.stewards ?? []) {
      const idx = cases.findIndex((c) => c.t === row.t && c.car === row.car);
      const mine = s.calls.get(idx);
      if (mine) { row.you = callText(mine.call, (i) => s.race.name(i)); row.score = mine.score; }
    }
  }
  let charts = '';
  if (summaryTab === 'charts') {
    if (chartRace !== s.race) { chartRace = s.race; chartHighlight = null; }
    const order = sum.rows.map((x) => x.i);
    // Default: the podium and the car being followed.
    chartHighlight ??= new Set([...order.slice(0, 3), followIdx].filter((i) => i >= 0 && i < s.race.cars.length));
    const data = lapChartData(s.race, order);
    lapChartNow = lapChart(data, chartHighlight, chartKind);
    charts = chartsHtml(data, chartKind, chartHighlight, lapChartNow);
  }
  summaryBox.innerHTML = summaryHtml(s.label, sum, summaryTab, charts);
}

/** Watching a qualifying run: the race session to go back to, and who was followed there. */
let qualiBack: { session: Session; follow: number; cam: CamMode } | null = null;
const qualiBox = $('quali');

/** The race (not a qualifying run being watched). */
const raceSession = () => qualiBack?.session ?? S;

/** Show or hide the qualifying panel (each car's run, from the race's grid). */
function setQuali(open: boolean) {
  const s = raceSession();
  if (open && s) qualiBox.innerHTML = qualiHtml(s.label, qualiSummary(s.race.opts.entrants));
  qualiBox.hidden = !(open && s);
  $('qualiBtn').classList.toggle('on', !qualiBox.hidden);
}

/**
 * Watch entrant i's qualifying run: re-run it from its seed (deterministic, so it is the lap that
 * set the time) and show it as its own session on the same track, until "Back to race".
 */
function watchQuali(i: number) {
  const base = raceSession();
  const e = base?.race.opts.entrants[i];
  if (!base || !e?.quali) return;
  const sc = base.scenario;
  const race = qualifyingRun({ lanes: base.lanes, entrant: e, seed: e.quali.seed, physics: sc.physics, incidents: sc.race.incidents ?? true, incidentRate: sc.race.incidentRate ?? 1, sectors: sc.track.sectors });
  if (!qualiBack) qualiBack = { session: base, follow: followIdx, cam: camMode };
  S = { ...base, race, clock: 0, watched: 0, label: `Qualifying · ${e.driver.name}`, resultShown: true, director: new Director(race), calls: new Map(), skipped: new Set() };
  endCase();
  followIdx = 0;
  setCam('follow');
  setQuali(false);
  setResult(false);
  feedKey = '';
  towerKey = '';
  statsKey = '';
  towerMode = 'last';
  $('backRace').hidden = false;
  info.textContent = `Qualifying · ${e.driver.name} · ${e.quali.laps.map((t) => fmtTime(t)).join(' / ') || 'no time'}${e.quali.note ? ` · ${e.quali.note}` : ''}`;
}

/** Leave a qualifying run: the race comes back where it was left. */
function backToRace() {
  if (!qualiBack) return;
  S = qualiBack.session;
  endCase();
  followIdx = qualiBack.follow;
  setCam(qualiBack.cam);
  qualiBack = null;
  $('backRace').hidden = true;
  feedKey = '';
  towerKey = '';
  statsKey = '';
  towerMode = 'gap';
  const sc = S.scenario;
  info.textContent = `${sc.name} · ${S.track.length.toFixed(0)} m · ${S.race.cars.length} cars · ${sc.race.laps} laps · seed ${sc.seed}`;
}

/** Run a modified copy of the current scenario. */
function rerun(change: (s: Scenario) => void) {
  const s = structuredClone(S?.scenario ?? editor.draft);
  change(s);
  void runScenario(s);
}

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = () => resolve(inp.files?.[0] ?? null);
    inp.oncancel = () => resolve(null);
    inp.click();
  });
}

const editorBox = $('editor');
const editor = new ScenarioEditor(editorBox, {
  examples: EXAMPLES,
  run: (s) => void runScenario(s),
  close: () => setEditor(false),
  async pickPng() {
    const f = await pickFile('image/png');
    if (!f) return null;
    return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(f); });
  },
  async share(s) {
    const url = `${location.origin}${location.pathname}${location.search}#${await encodeScenario(s)}`;
    history.replaceState(null, '', url);
    sharedJson = JSON.stringify(s);
    const copied = await navigator.clipboard?.writeText(url).then(() => true, () => false);
    return `Share link (${(url.length / 1000).toFixed(1)} kB) is in the address bar${copied ? ' and copied' : ''}`;
  },
  save(s) {
    download(`${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scenario'}.json`, JSON.stringify(s, null, 2) + '\n');
  },
  async open() {
    const f = await pickFile('application/json,.json');
    if (!f) return null;
    const text = await f.text();
    try { return JSON.parse(text); } catch { return text; }
  },
}, urlScenario());

/** Metres of pit lane over which a car is drawn moving across from the road (phase G). */
const PIT_ENTRY_BLEND = 40;

/** Interpolated pose of car i at the viewer clock, read from the state log. */
function pose(s: Session, i: number): { p: Vec; heading: number; v: number; sPos: number; d: number; status: number } {
  const { frames, dt } = s.race;
  const k = Math.max(0, Math.min(frames.length - 2, Math.floor(s.clock / dt)));
  const u = Math.max(0, Math.min(1, (s.clock - k * dt) / dt));
  const a = frames[k];
  let b = frames[k + 1];
  const L = s.track.length;
  const o = i * F;
  // In the pit lane (phase G): s holds -1 - lane metres, d the offset toward the box.
  if (a[o] < 0) {
    const g = pitGeometry(s.track)!;
    const pa = laneOfS(a[o]), pb = b[o] < 0 ? laneOfS(b[o]) : pa;
    const p = pa + (pb - pa) * u, side = a[o + 1] + ((b[o] < 0 ? b[o + 1] : a[o + 1]) - a[o + 1]) * u;
    const q = laneXY(g, p, side);
    let x = q.x, y = q.y;
    // The lane starts clear of the road edge, a few metres from where the car left the road: over
    // the lane's first metres, draw the car moving across from its last place on the road.
    if (p - g.pIn < PIT_ENTRY_BLEND) {
      let j = k;
      while (j > 0 && k - j < 600 && frames[j][o] < 0) j--;
      if (frames[j][o] >= 0) {
        const p0 = laneOfS(frames[j + 1][o]), into = Math.max(0, p - p0);
        const w = Math.min(1, into / PIT_ENTRY_BLEND), e = w * w * (3 - 2 * w);
        const r = s.track.toXY((frames[j][o] + frames[j][o + 2] * dt + into) % L, frames[j][o + 1]);
        x = r.x + (q.x - r.x) * e;
        y = r.y + (q.y - r.y) * e;
      }
    }
    // And over its last metres, across to where the car rejoins (once that part of the race is computed).
    if (g.pOut - p < PIT_ENTRY_BLEND) {
      let j = k + 1;
      while (j < frames.length - 1 && j - k < 600 && frames[j][o] < 0) j++;
      if (frames[j][o] >= 0) {
        const p1 = laneOfS(frames[j - 1][o]), left = Math.max(0, p1 - p);
        const w = Math.min(1, left / PIT_ENTRY_BLEND), e = w * w * (3 - 2 * w);
        const r = s.track.toXY((((frames[j][o] - frames[j][o + 2] * dt - left) % L) + L) % L, frames[j][o + 1]);
        x = r.x + (x - r.x) * e;
        y = r.y + (y - r.y) * e;
      }
    }
    const sPos = (((g.sIn + ((p - g.pIn) / (g.pOut - g.pIn)) * g.between) % L) + L) % L;
    return { p: { x, y }, heading: Math.atan2(q.dy, q.dx), v: a[o + 2] + (b[o + 2] - a[o + 2]) * u, sPos, d: 0, status: a[o + 4] };
  }
  if (b[o] < 0) b = a; // leaving the track for the lane this frame
  let ds = b[o] - a[o];
  if (ds < -L / 2) ds += L;
  if (ds > L / 2) ds -= L;
  const sPos = (a[o] + ds * u + L) % L;
  const d = a[o + 1] + (b[o + 1] - a[o + 1]) * u;
  const p = s.track.toXY(sPos, d);
  const status = a[o + 4];
  const tng = s.track.tangentAt(sPos);
  let heading: number;
  if (status >= STATUS.spin) {
    // Spinning, stopped or crashed: the logged yaw relative to the road.
    heading = Math.atan2(tng.y, tng.x) + a[o + 3];
  } else {
    // Heading from the logged motion (falls back to the track direction when nearly stopped).
    let k0 = Math.max(0, k - 8);
    while (k0 < k && frames[k0][o] < 0) k0++; // just out of the pit lane
    const q = s.track.toXY(frames[k0][o], frames[k0][o + 1]);
    const moved = Math.hypot(p.x - q.x, p.y - q.y);
    heading = moved > 0.5 ? Math.atan2(p.y - q.y, p.x - q.x) : Math.atan2(tng.y, tng.x);
    // Sliding: the logged drift angle turns the nose into the corner.
    heading += a[o + 3] + (b[o + 3] - a[o + 3]) * u;
  }
  return { p, heading, v: a[o + 2] + (b[o + 2] - a[o + 2]) * u, sPos, d, status };
}

/** What the camera showed last frame, to ease from it when the followed car or mode changes. */
let camFrom: { session: Session | null; follow: number; mode: string } = { session: null, follow: -1, mode: '' };

let towerKey = '';
/** What the tower's time column shows; it stays put until the user clicks for the next one. */
let towerMode: TowerMode = 'gap';
function clickTowerMode() {
  towerMode = nextMode(towerMode);
}

function renderTower(s: Session, at: RaceAt, order: number[], status: number[]) {
  const r = s.race;
  const lap = at.leaderLap;
  const fastest = towerMode === 'last' || towerMode === 'best' ? fastestLaps(at) : new Map<string, number>();
  const board = towerMode === 'sectors' ? sectorBoard(at) : null;
  const rows = order.map((i, p) => {
    const c = r.cars[i];
    const out = status[i] >= STATUS.crash;
    const fin = at.finished(i);
    // Time penalties decided so far (phase I), and a black flag.
    const pen = penaltyAt(r, i, s.clock);
    const penTag = pen.black ? '<span class="tag pen" title="Disqualified: black flag">DSQ</span>' : pen.time ? `<span class="tag pen" title="Time penalty, added at the flag">+${pen.time}s</span>` : '';
    const tag = (out ? '' : at.inPit(i) ? '<span class="tag pit">PIT</span>' : incidentTag(status[i]) || craftTag(at.mode(i), fin)) + compoundChip(at, i) + penTag;
    return {
      cls: `tr${i === followIdx ? ' sel' : (camMode === 'battle' || camMode === 'director') && battle.includes(i) ? ' bt' : ''}${fin ? ' fin' : ''}${out ? ' out' : ''}`,
      i,
      inner: `<span class="p">${out ? '' : p + 1}</span><span class="sw" style="background:${c.entrant.color}"></span>
      <span class="nm"><span class="n">${c.entrant.driver.name}</span>${tag}</span>${cell(i, p, out)}`,
    };
  });
  function cell(i: number, p: number, out: boolean): string {
    if (out && (towerMode === 'gap' || towerMode === 'interval' || towerMode === 'sectors')) return '<span class="gap">DNF</span>';
    if (board) return `<span class="gap">${sectorChips(sectorCell(board, i))}</span>`;
    const c = towerCell(at, order, p, towerMode, fastest);
    return `<span class="gap${c.purple ? ' purple' : ''}">${c.text}</span>`;
  }
  const dots = TOWER_MODES.map((m) => (m === towerMode ? '●' : '○')).join('');
  const modeBtn = `<span class="mode" title="Click for ${TOWER_LABEL[nextMode(towerMode)].toLowerCase()}">${TOWER_LABEL[towerMode]}<span class="dots">${dots}</span></span>`;
  const grip = at.gripLevel;
  const wx = grip === 1 ? '' : `<span class="grip" title="Track grip">${grip < 1 ? 'Wet' : 'Grip'} ${(grip * 100).toFixed(0)}%</span>`;
  const sc = scState(r, s.clock);
  const banner = sc ? `<div class="scb">${sc === 'out' ? 'SAFETY CAR' : 'SAFETY CAR IN THIS LAP'}</div>` : flagBanner(r, s.clock);
  const head = `<div class="hd"><span>${at.leaderFinished ? 'Finished' : `Lap ${lap} / ${r.laps}`}</span>${wx}${modeBtn}</div>${banner}`;
  const key = head + rows.map((x) => x.cls + x.i + x.inner).join('');
  if (key === towerKey) return;
  towerKey = key;
  tower.classList.toggle('sec', towerMode === 'sectors');
  // Patch in place: the row elements stay, so the one under the pointer keeps its hover (replacing
  // the whole tower every frame made it flicker).
  const top = tower.querySelector<HTMLElement>('.top');
  const els = tower.querySelectorAll<HTMLElement>('.tr');
  if (!top || els.length !== rows.length) {
    tower.innerHTML = `<div class="top">${head}</div>${rows.map((x) => `<div class="${x.cls}" data-i="${x.i}">${x.inner}</div>`).join('')}`;
    return;
  }
  const set = (el: HTMLElement, html: string) => {
    if (towerHtml.get(el) !== html) { el.innerHTML = html; towerHtml.set(el, html); }
  };
  set(top, head);
  rows.forEach((x, k) => {
    const el = els[k];
    if (el.className !== x.cls) el.className = x.cls;
    if (el.dataset.i !== String(x.i)) el.dataset.i = String(x.i);
    set(el, x.inner);
  });
}
/** The HTML last written into each tower element (the browser's own serialisation differs). */
const towerHtml = new WeakMap<HTMLElement, string>();

/** The current lap's three sectors as coloured chips, then the latest sector time. */
function sectorChips(c: SectorCell): string {
  const chips = c.colors.map((col, k) => `<i class="sc ${col}" title="S${k + 1} ${Number.isFinite(c.times[k]) ? c.times[k].toFixed(3) : '–'}"></i>`).join('');
  return `<span class="chips">${chips}</span><span class="st ${c.textColor}">${c.text.replace(/^S\d /, '')}</span>`;
}

/** Liveries per race (entrants are fixed for a race, so worked out once). */
const liveryCache = new WeakMap<Race, Livery[]>();
function liveryOf(r: Race): Livery[] {
  let l = liveryCache.get(r);
  if (!l) liveryCache.set(r, (l = liveries(r.opts.entrants)));
  return l;
}

/** Safety car state at the viewer clock, from the event log: out, in (no passing yet), or none. */
function scState(r: Race, t: number): 'out' | 'in' | '' {
  let st: 'out' | 'in' | '' = '';
  for (const e of r.events) {
    if (e.t > t) break;
    if (e.type !== 'safety-car') continue;
    st = e.text.startsWith('Safety car:') ? 'out' : e.text.startsWith('Safety car in') ? 'in' : '';
  }
  return st;
}

/** The compound on the car (phase G): a coloured letter; the title says how many stops it has made. */
function compoundChip(at: RaceAt, i: number): string {
  const c = at.compound(i);
  if (!c) return '';
  const n = at.stops(i);
  return `<span class="cmp ${c}" title="${c[0].toUpperCase() + c.slice(1)} tyres${n ? `, ${n} stop${n > 1 ? 's' : ''}` : ''}">${COMPOUNDS[c].letter}</span>`;
}

/** Incident marker for the tower: off the road, spinning, stopped. */
function incidentTag(status: number): string {
  if (status === STATUS.off) return '<span class="tag off">OFF</span>';
  if (status === STATUS.spin) return '<span class="tag spin">SPIN</span>';
  if (status === STATUS.stopped) return '<span class="tag spin">STOP</span>';
  return '';
}

/** Battle marker for the tower: who is attacking or defending right now. */
function craftTag(mode: string, finished: boolean): string {
  if (finished || mode === 'line') return '';
  return `<span class="tag ${mode}">${mode === 'attack' ? 'ATK' : 'DEF'}</span>`;
}

const FEED_TYPES = new Set(['start', 'jump', 'pass', 'mistake', 'contact', 'off', 'rejoin', 'spin', 'crash', 'retire', 'puncture', 'cleared', 'grip', 'safety-car', 'pit', 'release', 'weather', 'aquaplane', 'flag', 'stewards']);
let feedKey = '';
/**
 * Event feed: passes, mistakes, contact and incidents up to the viewer clock, newest first. An
 * off is shown until its rejoin line ("off at T5, rejoins P9") replaces it.
 */
/** How far the feed and the timeline marks reach: what has been watched, or (spoilers) the race so far computed. */
const shownTo = (s: Session) => (showSpoilers ? s.race.t : s.watched);

function renderFeed(s: Session) {
  const all = s.race.events;
  // Rewinding keeps what was already watched (greyed while it's ahead of the replay); with
  // spoilers, the whole race.
  const to = shownTo(s);
  const rejoined = new Set<number>();
  for (const e of all) if (e.type === 'rejoin' && e.t <= to && e.cause !== undefined) rejoined.add(e.cause);
  const secret = game.on ? unjudged(s) : null;
  const evs = all.filter((e, k) => FEED_TYPES.has(e.type) && e.t <= to && !(e.type === 'off' && rejoined.has(k))
    && !(secret && e.type === 'stewards' && e.cause !== undefined && secret.has(e.cause)));
  const ahead = evs.filter((e) => e.t > s.clock).length;
  const key = `${evs.length}/${rejoined.size}/${ahead}`;
  if (key === feedKey) return;
  feedKey = key;
  // Every event watched so far (with spoilers, the race so far computed), ahead of the replay
  // greyed. The feed scrolls; it keeps the replay's latest event in view unless the user has
  // scrolled away from it to read.
  const nowK = evs.reduce((k, e, j) => (e.t <= s.clock ? j : k), -1);
  const shown = evs.map((e, j) => ({ e, now: j === nowK }));
  if (!feedOldest) shown.reverse();
  const rows = shown.map(({ e, now }) =>
    `<div class="ev ${e.type}${e.t > s.clock ? ' ahead' : ''}${now ? ' now' : ''}" data-i="${e.cars[0] ?? ''}" data-t="${e.t}" title="Click: watch this moment"><span class="tm">L${e.lap} ${fmtTime(e.t)}</span><span class="tx">${e.text}</span></div>`).join('');
  const dnf = evs.filter((e) => e.t <= s.clock && (e.type === 'crash' || e.type === 'retire')).length;
  const top = feed.scrollTop;
  feed.innerHTML = `<div class="hd">Race events · ${evs.filter((e) => e.t <= s.clock && e.type === 'pass').length} passes${dnf ? ` · ${dnf} DNF` : ''}</div>${rows || '<div class="ev"><span></span><span class="tm">Nothing yet</span></div>'}`;
  const now = feed.querySelector('.ev.now') as HTMLElement | null;
  if (feedFollow && now) {
    // Keep the latest event in view with two rows of what comes next: below it oldest first, above it newest first.
    const h = now.offsetHeight;
    feed.scrollTop = Math.max(0, feedOldest ? now.offsetTop + 3 * h - feed.clientHeight : now.offsetTop - 2 * h);
  } else feed.scrollTop = top;
}
/** The feed follows the replay until the user scrolls it away from the latest event (scrolling back to it resumes). */
let feedFollow = true;

function renderHud(s: Session, at: RaceAt, i: number, v: number, pos: number) {
  const c = s.race.cars[i];
  const laps = at.lapTimes(i);
  const last = at.lastCross(i);
  const cur = at.finished(i) ? NaN : isFinite(last) ? s.clock - last : NaN;
  const damage = at.damage(i);
  hudLive.innerHTML = `
    <div class="row"><span style="color:${c.entrant.color};font-weight:600">${c.entrant.driver.name}</span><span>P${pos}</span></div>
    <div class="big">${fmtSpeed(v)}</div>
    <div class="row"><span class="lbl">This lap</span><span>${fmtTime(cur)}${deltaHtml(deltaToBest(at, i))}</span></div>
    ${sectorRow(at, i)}
    <div class="row"><span class="lbl">Last lap</span><span>${laps.length ? fmtTime(laps[laps.length - 1]) : '–'}</span></div>
    <div class="row"><span class="lbl">Best lap</span><span>${laps.length ? fmtTime(Math.min(...laps)) : '–'}</span></div>
    ${idealRows(s, at, i)}
    ${racecraftRow(s, at, i)}
    ${tyreRows(at, i)}
    ${weatherRow(s, i)}
    ${damage > 0 ? `<div class="row"><span class="lbl">Damage</span><span>−${(damage * 100).toFixed(1)}% grip</span></div>` : ''}
    ${at.out(i) ? '<div class="row"><span class="lbl">Status</span><span style="color:#ff4d4d">Retired</span></div>' : ''}`;
  renderStats(s, at, i);
}

/**
 * The followed car's tyres and fuel (phase E): temperature (blue cold, red hot, the window
 * TYRE.lo–hi between), tread used and the grip they give, and and fuel left (in laps).
 */
function tyreRows(at: RaceAt, i: number): string {
  const t = at.tyres(i);
  if (!t) return '';
  const cmp = at.compound(i);
  const { lo, hi } = cmp ? COMPOUNDS[cmp] : TYRE;
  const cls = t.temp < lo ? 'cold' : t.temp > hi ? 'hot' : '';
  const loss = (1 - t.grip) * 100;
  const name = cmp ? `<span class="cmp ${cmp}">${COMPOUNDS[cmp].letter}</span> ` : '';
  const grip = Math.abs(loss) < 0.05 ? 'full grip' : loss < 0 ? `+${(-loss).toFixed(1)}% grip` : `−${loss.toFixed(1)}% grip`;
  return `<div class="row" title="Compound, tyre temperature (they give all their grip from ${lo} to ${hi} °C), tread used and the grip they give now, against a new hard set (softer compounds grip more)"><span class="lbl">Tyres</span><span>${name}<span class="ty ${cls}">${t.temp.toFixed(0)} °C</span> · ${(t.wear * 100).toFixed(0)}% worn · ${grip}</span></div>
    ${strategyRow(at, i)}
    <div class="row" title="Fuel left, in laps at race pace (${t.fuel.toFixed(1)} minutes of racing). The car gets lighter (and quicker) as it burns it."><span class="lbl">Fuel</span><span>${fuelLaps(at, i, t.fuel)}</span></div>`;
}

/**
 * The weather where the followed car is (phase H): the rain, the water under its tyres and on the
 * line the field drives. Only in a race with weather.
 */
function weatherRow(s: Session, i: number): string {
  const r = s.race, w = rainAt(r, s.clock);
  if (!w) return '';
  const q = pose(s, i);
  const under = waterUnder(r, waterIndex(r, s.clock), q.sPos, q.d);
  return `<div class="row" title="The rain now; the water under this car's tyres and on the line the field is driving (mm). Slicks want under 0.15 mm, inters 0.15–0.8, wets more"><span class="lbl">Weather</span><span>${rainWords(w.rain)} · ${waterWords(under)} here (${under.toFixed(2)} mm) · line ${w.line.toFixed(2)} mm</span></div>`;
}

/** Fuel left in laps: fuel is minutes of running at the class's reference race lap on this track (phase E), so laps = minutes / that lap. */
function fuelLaps(at: RaceAt, i: number, minutes: number): string {
  const lap = at.r.cars[i].tyreCal?.lap;
  return lap ? `${((minutes * 60) / lap).toFixed(1)} laps` : `${minutes.toFixed(1)} min`;
}

/**
 * The followed car's strategy (phase G): the team's plan from its last call (compound and laps per
 * set) and how hard the driver is going (the push level).
 */
function strategyRow(at: RaceAt, i: number): string {
  const p = at.plan(i);
  if (!p) return '';
  const word = ['nursing hard', 'saving', 'race pace', 'pushing', 'pushing hard'][at.push(i) + 2];
  const sets = p.stints.map((x) => `${COMPOUNDS[x.compound].letter}${x.laps}`).join(' → ');
  return `<div class="row" title="The team's plan from its last call: the compound and laps on each set, the first being the set on the car then. And how hard the driver is going: nursing hard, saving, race pace, pushing or pushing hard"><span class="lbl">Strategy</span><span>${sets} · ${word}${at.inPit(i) ? ' · in the pits' : ''}</span></div>`;
}

/** The followed car's latest racecraft decision (phase B), for a few seconds after it's made. */
function racecraftRow(s: Session, at: RaceAt, i: number): string {
  if (!showCraft) return '';
  const d = at.decision(i);
  if (!d) return '';
  return `<div class="row"><span class="lbl">Racecraft</span><span class="craft" title="The driver's latest choice in a battle: attack plans and defensive covers are picked by weight (a mixed strategy), and a high racecraft driver leans against what this rival has done before.">${decisionText(d, (j) => s.race.name(j))}</span></div>`;
}

/** Time against the car's best lap at this point of the lap: green ahead, red behind. */
function deltaHtml(d: number): string {
  if (!Number.isFinite(d)) return '';
  return ` <span class="dl ${d <= 0 ? 'ahead' : 'behind'}" title="Against their best lap at this point of the lap">${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}</span>`;
}

/** The followed car's sectors this lap, coloured as in the tower. */
function sectorRow(at: RaceAt, i: number): string {
  const c = sectorCell(sectorBoard(at), i);
  const cells = c.times.map((t, k) => `<span class="${c.colors[k]}">${Number.isFinite(t) ? t.toFixed(2) : `S${k + 1}`}</span>`).join('');
  return `<div class="row secs"><span class="lbl">Sectors</span><span class="sv">${cells}</span></div>`;
}

/**
 * The ideal laps: in qualifying, the clean-air lap at the limit (their speed rating), the lap the
 * driver is chasing. In a race, the clean-air lap at race pace (the limit less the driver's race
 * margin) with the current grip, damage, tyres and fuel (as last planned for), the most a driver
 * can do lap after lap: since phase C no lap beats it except by the odd corner over the limit.
 */
function idealRows(s: Session, at: RaceAt, i: number): string {
  const d = s.race.cars[i].entrant.driver;
  if (s.race.opts.session === 'qualifying') {
    const pct = `${(d.pace * 100).toFixed(1)}%`;
    return `<div class="row" title="Clean air at the limit, using ${pct} of the car's grip (their speed rating)"><span class="lbl">Ideal push lap</span><span>${fmtTime(at.plans(i).lapTime)}</span></div>`;
  }
  return '';
}

/** In a race, the ideal race lap: in the Driver & car section (shown when it's expanded). */
function idealRaceRow(s: Session, at: RaceAt, i: number): string {
  if (s.race.opts.session === 'qualifying') return '';
  const pct = `${(s.race.paceOf(s.race.cars[i].entrant) * 100).toFixed(1)}%`;
  return `<div class="sr" title="Clean air at race pace, using ${pct} of the car's grip (their speed rating less a race margin for consistency and bravery), with the grip, damage, tyres and fuel the driver last planned for."><span class="lbl">Ideal race lap</span><span>${fmtTime(at.plans(i).lapTime)}</span><span></span></div>${styleFitRow(at, i)}`;
}

/** How much the driver's style gains or costs in this car on this track: their ideal lap against the same lap driven neutral (phase D). */
function styleFitRow(at: RaceAt, i: number): string {
  const e = at.r.cars[i].entrant;
  if (!e.driver.style) return '';
  // On new tyres at the spec's fuel: the fit of the style, not of the stint.
  const mine = at.plans(i, undefined, true).lapTime, neutral = at.plans(i, NEUTRAL_STYLE, true).lapTime;
  // Positive: their style is quicker than neutral in this car.
  const pct = (neutral / mine - 1) * 100;
  const text = `${pct < 0 ? '−' : '+'}${Math.abs(pct).toFixed(2)}%`;
  const word = pct > 0.05 ? 'suits the car' : pct < -0.05 ? "doesn't suit the car" : 'neutral';
  return `<div class="sr" title="How much quicker (+) or slower (−) their ideal race lap is than the same driver with a neutral style (every dial 0.5), in this car on this track. Styles also differ in mistakes, not counted here."><span class="lbl">Style fit</span><span>${text}</span><span class="rk">${word}</span></div>`;
}

/** Driver ratings and car spec of the followed car, each ranked in the field (only re-rendered when it changes). */
let statsKey = '';
/** Driver and car stats: collapsed unless the user opened them (remembered; a new key, so the old default-open setting doesn't carry over). */
let statsOpen = localStorage.getItem('racing-sim.statsOpen') === '1';
function renderStats(s: Session, at: RaceAt, i: number) {
  // The ideal race lap changes with grip and damage: part of the key.
  const ideal = statsOpen ? idealRaceRow(s, at, i) : '';
  const key = `${i}/${statsOpen}/${ideal}/${speedUnit()}`;
  if (key === statsKey) return;
  statsKey = key;
  // Watching a qualifying run: rank against the race's field, not the one car on track.
  const field = (qualiBack?.session.race ?? s.race).opts.entrants;
  const fi = qualiBack ? Math.max(0, field.indexOf(s.race.cars[i].entrant)) : i;
  const st = statRows(field, fi);
  const rows = (rs: typeof st.driver) => rs.map((r) =>
    `<div class="sr" title="${r.hint}"><span class="lbl">${r.label}</span><span>${r.value}</span><span class="rk${r.rank.startsWith('1st') ? ' top' : ''}">${r.rank}</span></div>`).join('');
  hudStats.innerHTML = `<div class="st"><div class="tg" title="Show or hide the driver and car stats"><span>Driver &amp; car</span><span>${statsOpen ? '▾' : '▸'}</span></div>
    ${st.blurb.car === null ? `<div class="prof">${st.blurb.driver}</div>`
      : `<div class="prof"><span class="pl">Driver:</span> ${st.blurb.driver}</div><div class="prof"><span class="pl">Car:</span> ${st.blurb.car}</div>`}
    ${statsOpen ? `${ideal ? `<div class="sub">Pace</div>${ideal}` : ''}<div class="sub">Driver</div>${rows(st.driver)}<div class="sub">Car</div>${rows(st.car)}` : ''}</div>`;
}

let last = performance.now();
function frame(now: number) {
  const elapsed = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  ctx.fillStyle = '#14161a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (drawing) {
    document.body.classList.remove('mm');
    ctx.fillStyle = '#7cf';
    for (const p of clicks) {
      ctx.beginPath();
      ctx.arc(p.x * devicePixelRatio, p.y * devicePixelRatio, 4, 0, 7);
      ctx.fill();
    }
  } else if (S) {
    const s = S;
    const r = s.race;
    if (!paused && !seeking) s.clock += elapsed * speed;
    advanceTo(s, s.clock);
    // The director (and the steward game) read the logs a few seconds ahead of the viewer.
    const directing = (camMode === 'director' || game.on) && !qualiBack;
    if (directing) {
      advanceTo(s, s.clock + DIRECTOR_AHEAD);
      s.director.update(s.clock);
    }
    if (game.on && !qualiBack) stewardStep(s);
    computeAhead(s);
    s.watched = Math.max(s.watched, s.clock);
    // What the director shows: the steward game's case while it has one, else the director's shot.
    let shot: { car: number; cars: number[] } | null = null;
    if (game.on && game.group && game.phase !== 'watch') {
      const cars = [...new Set(game.group.cases.flatMap((c) => c.cars))];
      shot = { car: cars[0], cars };
    } else if (camMode === 'director' && !qualiBack) shot = s.director.at(s.clock);
    if (shot && followIdx !== shot.car) { followIdx = shot.car; towerKey = ''; statsKey = ''; }
    renderDirector(s, shot);
    const at = new RaceAt(r, s.clock);
    const n = r.cars.length;
    const poses = Array.from({ length: n }, (_, i) => pose(s, i));
    const k = Math.min(r.orders.length - 1, Math.floor(s.clock / r.dt));
    const order = [...r.orders[k]];

    // The safety car, from its log (on the racing line).
    let scPose: { p: Vec; heading: number; sPos: number } | null = null;
    const scA = r.scLog[k], scB = r.scLog[Math.min(k + 1, r.scLog.length - 1)];
    if (!Number.isNaN(scA)) {
      const L = s.track.length;
      let ds = Number.isNaN(scB) ? 0 : scB - scA;
      if (ds < -L / 2) ds += L;
      const u = Math.max(0, Math.min(1, (s.clock - k * r.dt) / r.dt));
      const sp = (scA + ds * u + L) % L;
      const tg = s.track.tangentAt(sp);
      scPose = { p: s.track.toXY(sp, s.lanes.lineD(sp)), heading: Math.atan2(tg.y, tg.x), sPos: sp };
    }

    // Camera: overview (zoom and pan), follow one car, or frame its battle. Scale eases.
    const dpr = devicePixelRatio || 1;
    const a = Math.min(1, elapsed * 5);
    const W = canvas.width, H = canvas.height;
    if (camMode !== 'all' && followIdx >= 0) {
      // Stay centred on the car (or its battle) at any playback speed; only the zoom and the
      // battle framing's offset from the car ease.
      const p = poses[followIdx].p;
      // Switching car (or coming from the overview): start from where the camera is and ease
      // the offset to the new car away, instead of jumping.
      if (camFrom.session === s && (camFrom.follow !== followIdx || camFrom.mode === 'all')) {
        s.battleOff = { x: (W / 2 - s.cam.ox) / s.cam.scale - p.x, y: (s.cam.oy - H / 2) / s.cam.scale - p.y };
      }
      let target = FOLLOW_SCALE * dpr * zoom.follow;
      let off = { x: 0, y: 0 };
      if (camMode === 'battle' || shot) {
        battle = battleGroup(poses, followIdx, s.track.length, STATUS.crash);
        // The director's shot frames its cars too (a crashed car included).
        for (const i of shot?.cars ?? []) if (!battle.includes(i) && poses[i].status !== STATUS.cleared) battle.push(i);
        const pts = battle.map((i) => poses[i].p);
        // The safety car counts as part of the battle for the car right behind it.
        if (scPose) {
          const g = (scPose.sPos - poses[followIdx].sPos + s.track.length) % s.track.length;
          if (g <= BATTLE_NEAR) pts.push(scPose.p);
        }
        const f = frameView(pts, W, H, 90 * dpr, BATTLE_MIN * dpr, BATTLE_MAX * dpr);
        target = f.scale * (camMode === 'director' ? zoom.director : zoom.battle);
        off = { x: f.c.x - p.x, y: f.c.y - p.y };
      }
      s.battleOff = { x: s.battleOff.x + (off.x - s.battleOff.x) * a, y: s.battleOff.y + (off.y - s.battleOff.y) * a };
      const sc = s.cam.scale + (target - s.cam.scale) * a;
      s.cam = centred({ x: p.x + s.battleOff.x, y: p.y + s.battleOff.y }, sc, W, H);
    } else {
      const t = s.allView;
      s.cam = { scale: s.cam.scale + (t.scale - s.cam.scale) * a, ox: s.cam.ox + (t.ox - s.cam.ox) * a, oy: s.cam.oy + (t.oy - s.cam.oy) * a };
    }

    camFrom = { session: s, follow: followIdx, mode: camMode };
    drawTrack(ctx, s.track, s.cam, showLine ? s.lanes.line : undefined, r.sectorEnds.slice(0, 2), showCurvature);
    drawWater(ctx, s.cam, r, s.clock);
    drawFlags(ctx, s.cam, r, s.clock);
    if (showEffects) drawSkidMarks(ctx, s.cam, skidMarksAt(r, s.clock), s.clock);
    drawDebris(ctx, s.cam, r, s.clock);
    if (showEffects && r.water) {
      const wk = waterIndex(r, s.clock);
      for (let i = 0; i < n; i++) if (poses[i].status < STATUS.crash) drawSpray(ctx, s.cam, poses[i].p, poses[i].heading, waterUnder(r, wk, poses[i].sPos, poses[i].d), poses[i].v, r.size.length);
    }
    for (let p = n - 1; p >= 0; p--) {
      const i = order[p];
      drawCar(ctx, s.cam, poses[i].p, poses[i].heading, r.cars[i].entrant.color, r.size.length, r.size.width, i === followIdx && camMode !== 'all', poses[i].status, liveryOf(r)[i], brakeAt(r, i, s.clock));
    }
    if (showEffects) drawParticles(ctx, s.cam, puffsAt(r, s.clock), sparksAt(r, s.clock));
    if (showNames) drawLabels(s, poses, order, dpr);
    if (scPose) {
      const { p, heading } = scPose;
      drawCar(ctx, s.cam, p, heading, '#ffb000', CAR_LENGTH * 1.1, CAR_WIDTH, true, 0); // the safety car keeps its own size
      const q = { x: s.cam.ox + p.x * s.cam.scale, y: s.cam.oy - p.y * s.cam.scale };
      ctx.font = `600 ${11 * dpr}px system-ui`;
      ctx.fillStyle = '#ffb000';
      ctx.fillText('SC', q.x + 8 * dpr, q.y - 8 * dpr);
    }
    if (s.track.attribution) {
      // Map data credit (ODbL), top centre of the track view (the corners hold panels).
      ctx.font = `${10 * dpr}px system-ui`;
      ctx.fillStyle = 'rgba(200, 205, 215, 0.7)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(s.track.attribution, W / 2, 4 * dpr);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
    if (r.lightsOut > 0 && s.clock < r.lightsOut + 1.5) drawLights(r.lightsOut, s.clock, dpr, W);
    // The result opens by itself once, when the viewer reaches the end of the race; rewinding closes it.
    const over = raceOver(r, at.k);
    if (over && !s.resultShown) { s.resultShown = true; setResult(true); }
    if (!over && !summaryBox.hidden) setResult(false);
    $<HTMLButtonElement>('result').disabled = !over;
    renderTower(s, at, order, poses.map((q) => q.status));
    const mini = camMode !== 'all' && followIdx >= 0;
    document.body.classList.toggle('mm', mini);
    if (mini) {
      // Sized here: it has no size while hidden (Overview), when resize() may have run.
      const mw = Math.round(miniCanvas.clientWidth * dpr), mh = Math.round(miniCanvas.clientHeight * dpr);
      if (miniCanvas.width !== mw || miniCanvas.height !== mh) { miniCanvas.width = mw; miniCanvas.height = mh; }
      drawMinimap(mctx, miniCanvas.width, miniCanvas.height, s.track,
        poses.map((q, i) => ({ p: q.p, color: r.cars[i].entrant.color, out: q.status >= STATUS.crash, gone: q.status === STATUS.cleared })),
        followIdx, scPose?.p ?? null, s.cam, W, H, dpr, r.sectorEnds.slice(0, 2));
    }
    renderFeed(s);
    if (followIdx >= 0) {
      const fp = poses[followIdx];
      renderHud(s, at, followIdx, fp.v, order.indexOf(followIdx) + 1);
      const c = r.cars[followIdx];
      const actual: TracePoint[] = [];
      const lastX = at.lastCross(followIdx);
      const from = isFinite(lastX) ? Math.ceil(lastX / r.dt) : 0;
      const o = followIdx * F;
      for (let kk = from; kk <= k; kk += 3) {
        const f = r.frames[kk];
        if (f[o] < 0) continue; // in the pit lane
        const p: TracePoint = { s: f[o], v: f[o + 2] };
        if (showInputs) {
          // Acceleration over ±3 ticks of the log's speeds.
          const a0 = Math.max(0, kk - 3), a1 = Math.min(k, kk + 3);
          const acc = a1 > a0 ? (r.frames[a1][o + 2] - r.frames[a0][o + 2]) / ((a1 - a0) * r.dt) : 0;
          Object.assign(p, pedals(c.model, p.v, acc));
        }
        actual.push(p);
      }
      // Before the first crossing the car is on the grid behind the line: skip those points.
      const lap = from ? actual : actual.filter((p) => p.s < s.track.length / 2);
      drawSpeedTrace(tctx, traceCanvas.width, traceCanvas.height, at.plans(followIdx).profile(s.lanes.zero).v, s.track.length, lap, fp.sPos, c.entrant.color, showInputs);
    }
    drawTimeline(tlctx, tlCanvas.width, tlCanvas.height, r, s.clock, s.watched, devicePixelRatio || 1, shownTo(s));
  }
  requestAnimationFrame(frame);
}

/**
 * Compute the race ahead of the viewer in the background (a few ms per frame), so the timeline
 * can be scrubbed forward. The race is deterministic, so computing early changes nothing.
 */
function computeAhead(s: Session) {
  const r = s.race;
  const t0 = performance.now();
  while (!r.finished && r.t < MAX_RACE_TIME && performance.now() - t0 < 6) r.step();
}
const MAX_RACE_TIME = 3600;

/**
 * Name tags over the cars: "P3 Lee". All cars once zoomed in enough to tell them apart, else
 * only the followed one; a tag that would overlap one already drawn is skipped (leaders first).
 */
/** The start gantry: light k (1–5) comes on at k s, all go out at lights out (the race's own timing). */
function drawLights(out: number, clock: number, dpr: number, W: number) {
  const r = 11 * dpr, gap = 8 * dpr, n = LIGHTS.count;
  const w = n * 2 * r + (n - 1) * gap + 2 * gap, x0 = (W - w) / 2, y0 = 44 * dpr;
  ctx.fillStyle = 'rgba(10,10,12,0.85)';
  ctx.fillRect(x0, y0, w, 2 * r + 2 * gap);
  for (let k = 1; k <= n; k++) {
    const on = clock >= k * LIGHTS.every && clock < out;
    ctx.beginPath();
    ctx.arc(x0 + gap + r + (k - 1) * (2 * r + gap), y0 + gap + r, r, 0, 7);
    ctx.fillStyle = on ? '#ff2a2a' : '#2a2a30';
    ctx.fill();
  }
}

function drawLabels(s: Session, poses: { p: Vec; status: number }[], order: number[], dpr: number) {
  const all = s.cam.scale >= 1.2 * dpr;
  const ids = order.filter((i) => poses[i].status < STATUS.crash && (all || (i === followIdx && camMode !== 'all')));
  if (followIdx >= 0 && ids.includes(followIdx)) ids.splice(ids.indexOf(followIdx), 1), ids.unshift(followIdx);
  ctx.font = `600 ${11 * dpr}px system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const placed: [number, number, number, number][] = [];
  const h = 16 * dpr;
  for (const i of ids) {
    const c = s.race.cars[i];
    const pos = order.indexOf(i) + 1;
    const text = `P${pos} ${c.entrant.driver.name}`;
    const w = ctx.measureText(text).width + 12 * dpr;
    const q = { x: s.cam.ox + poses[i].p.x * s.cam.scale, y: s.cam.oy - poses[i].p.y * s.cam.scale };
    const x = q.x + 9 * dpr, y = q.y - 9 * dpr - h;
    if (x > canvas.width || y > canvas.height || x + w < 0 || y + h < 0) continue;
    if (placed.some(([a, b, cw, ch]) => x < a + cw && a < x + w && y < b + ch && b < y + h)) continue;
    placed.push([x, y, w, h]);
    ctx.fillStyle = i === followIdx ? 'rgba(44,58,78,.92)' : 'rgba(20,22,26,.8)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = c.entrant.color;
    ctx.fillRect(x, y, 3 * dpr, h);
    ctx.fillStyle = '#e8e8e8';
    ctx.fillText(text, x + 7 * dpr, y + h / 2 + 0.5);
  }
  ctx.textBaseline = 'alphabetic';
}

/** Step the race until it has reached time t (or finished). */
function advanceTo(s: Session, t: number) {
  const r = s.race;
  while (r.t < t + r.dt && !(r.finished && r.t > t) && r.t < MAX_RACE_TIME) {
    if (r.finished) {
      s.clock = Math.min(s.clock, r.t);
      break;
    }
    r.step();
  }
}

function setDrawing(on: boolean) {
  drawing = on;
  drawBtn.classList.toggle('on', on);
  closeBtn.hidden = !on;
  clicks = [];
  if (on) info.textContent = 'Click points around the loop, then "Close loop"';
}

/** Show the pause and speed state in the timeline bar. */
function syncPlayback() {
  const pb = $('pause');
  pb.textContent = paused ? '▶' : '⏸';
  pb.classList.toggle('on', paused);
  $<HTMLSelectElement>('speed').value = String(speed);
}

function setRaceMenu(open: boolean) {
  $('raceItems').hidden = !open;
  $('raceBtn').classList.toggle('on', open);
  $('raceBtn').setAttribute('aria-expanded', String(open));
}

function buildControls() {
  const sel = $<HTMLSelectElement>('speed');
  if (!SPEEDS.includes(speed)) speed = 1;
  sel.innerHTML = SPEEDS.map((v) => `<option value="${v}">${v}x</option>`).join('');
  sel.onchange = () => { speed = Number(sel.value); paused = false; syncPlayback(); sel.blur(); };
  $('pause').onclick = () => { paused = !paused; syncPlayback(); };
  const sync = syncPlayback;
  sync();
  // The Race menu: opens on click, closes on a pick, a click elsewhere or Escape.
  $('raceBtn').onclick = () => setRaceMenu($('raceItems').hidden);
  $('raceItems').addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) setRaceMenu(false); });
  addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('#raceMenu')) setRaceMenu(false); });
  $('camAll').onclick = () => setCam('all');
  $('camFollow').onclick = () => setCam('follow');
  $('camBattle').onclick = () => setCam('battle');
  $('camDirector').onclick = () => setCam('director');
  $('steward').onclick = () => setGame(!game.on);
  stewBox.addEventListener('click', onCaseClick);
  $('zoomIn').onclick = () => zoomBy(1.25);
  $('zoomOut').onclick = () => zoomBy(1 / 1.25);
  syncCam();
  // Wheel: zoom (the overview zooms about the pointer). Drag: pan the overview.
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const dpr = devicePixelRatio || 1;
    zoomBy(Math.exp(-e.deltaY * 0.0015), e.offsetX * dpr, e.offsetY * dpr);
  }, { passive: false });
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('mousedown', (e) => { if (!drawing && camMode === 'all') drag = { x: e.clientX, y: e.clientY }; });
  addEventListener('mouseup', () => { drag = null; });
  addEventListener('mousemove', (e) => {
    if (!drag || !S) return;
    const dpr = devicePixelRatio || 1;
    S.allView = { ...S.allView, ox: S.allView.ox + (e.clientX - drag.x) * dpr, oy: S.allView.oy + (e.clientY - drag.y) * dpr };
    S.cam = { ...S.allView };
    drag = { x: e.clientX, y: e.clientY };
  });
  // Keys (not while typing in the editor): ↑/↓ the car ahead/behind in the running order,
  // ←/→ back/forward 5 s (with shift 30 s), Home to the start, +/− zoom, 0 reset zoom,
  // o/f/b/d camera, j the steward game, n names, i throttle and brake on the speed trace, r result (once the race is over), space pause.
  addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement;
    // Escape closes the menu and the scenario panel, even from a field inside the panel.
    if (e.key === 'Escape') { setRaceMenu(false); setViewMenu(false); setEditor(false); setResult(false); setQuali(false); return; }
    if (el.closest?.('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (k === 'ArrowUp') stepFollow(-1);
    else if (k === 'ArrowDown') stepFollow(1);
    else if (k === 'ArrowLeft') seek((S?.clock ?? 0) - (e.shiftKey ? 30 : 5));
    else if (k === 'ArrowRight') seek((S?.clock ?? 0) + (e.shiftKey ? 30 : 5));
    else if (k === 'Home') seek(0);
    else if (k === 'n') toggleNames();
    else if (k === 'i') toggleInputs();
    else if (k === 'k') toggleCurvature();
    else if (k === 'l') toggleLine();
    else if (k === 's') toggleSpoilers();
    else if (k === 'r') setResult(summaryBox.hidden);
    else if (k === 'q') setQuali(qualiBox.hidden);
    else if (k === '+' || k === '=') zoomBy(1.25);
    else if (k === '-' || k === '_') zoomBy(1 / 1.25);
    else if (k === '0') resetZoom();
    else if (k === 'o') setCam('all');
    else if (k === 'f') setCam('follow');
    else if (k === 'b') setCam('battle');
    else if (k === 'd') setCam('director');
    else if (k === 'j') setGame(!game.on);
    else if (k === ' ') { paused = !paused; sync(); if (el instanceof HTMLButtonElement) el.blur(); }
    else return;
    e.preventDefault();
  });
  $('skip').onclick = () => { if (S) S.clock += 30; };
  buildViewMenu();
  // Replay: back to the start of the same race (same scenario and seed: identical by design).
  $('restart').onclick = () => seek(0);
  // Timeline: click or drag to seek.
  const seekAt = (e: PointerEvent) => {
    if (!S) return;
    const rect = tlCanvas.getBoundingClientRect();
    seek(((e.clientX - rect.left) / rect.width) * timelineDuration(S.race));
  };
  tlCanvas.addEventListener('pointerdown', (e) => { seeking = true; tlCanvas.setPointerCapture(e.pointerId); seekAt(e); });
  tlCanvas.addEventListener('pointermove', (e) => { if (seeking) seekAt(e); });
  tlCanvas.addEventListener('pointerup', () => { seeking = false; });
  tlCanvas.addEventListener('pointercancel', () => { seeking = false; });
  $('reseed').onclick = () => rerun((s) => { s.seed = (s.seed + 1) >>> 0; });
  $('gen').onclick = () => rerun((s) => { s.track = { type: 'generated', seed: Math.floor(Math.random() * 1e6), width: s.track.width ?? WIDTH }; });
  $('edit').onclick = () => setEditor(editorBox.hidden);
  $('result').onclick = () => setResult(summaryBox.hidden);
  $('qualiBtn').onclick = () => setQuali(qualiBox.hidden);
  $('backRace').onclick = () => backToRace();
  // Qualifying panel: × closes it; Watch plays that run; a row follows that driver in the race.
  qualiBox.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el.closest('.x')) { setQuali(false); return; }
    const w = el.closest<HTMLElement>('[data-watch]');
    if (w) { watchQuali(Number(w.dataset.watch)); return; }
    const row = el.closest<HTMLElement>('tr[data-i]');
    if (row && !qualiBack) { followIdx = Number(row.dataset.i); if (camMode === 'all' || camMode === 'director') setCam('follow'); towerKey = ''; statsKey = ''; }
  });
  // Charts tab: hover a lap for its time (nearest point, highlighted lines first).
  summaryBox.addEventListener('pointermove', (e) => {
    const svg = (e.target as Element).closest?.('svg.lapchart') as SVGSVGElement | null;
    const tip = summaryBox.querySelector<HTMLElement>('.charts .tip');
    const g = summaryBox.querySelector('svg.lapchart .hover');
    if (!tip || !g) return;
    const box = svg?.getBoundingClientRect();
    const p = svg && box && lapChartNow ? lapChartNow.nearest((e.clientX - box.left) * (svg.viewBox.baseVal.width / box.width), (e.clientY - box.top) * (svg.viewBox.baseVal.height / box.height)) : null;
    if (!p || !box || !svg) { tip.hidden = true; g.innerHTML = ''; return; }
    const color = S?.race.cars[p.i].entrant.color ?? '#fff';
    g.innerHTML = `<circle cx="${p.x}" cy="${p.y}" r="5" fill="${color}" stroke="#14161a" stroke-width="2"/>`;
    tip.innerHTML = `<b>${p.name}</b> · lap ${p.lap}<br>${fmtValue(chartKind, p.value)}`;
    tip.hidden = false;
    const k = box.width / svg.viewBox.baseVal.width;
    tip.style.left = `${p.x * k + 10}px`;
    tip.style.top = `${p.y * k - 10}px`;
  });
  summaryBox.addEventListener('pointerleave', () => {
    const tip = summaryBox.querySelector<HTMLElement>('.charts .tip');
    if (tip) tip.hidden = true;
  });
  // Result panel: × closes it; a row follows that driver.
  summaryBox.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el.closest('.x')) { setResult(false); return; }
    const tab = el.closest<HTMLElement>('[data-tab]');
    if (tab) { summaryTab = tab.dataset.tab as typeof summaryTab; renderSummary(); return; }
    const kind = el.closest<HTMLElement>('[data-chart]');
    if (kind) { chartKind = kind.dataset.chart as ChartKind; renderSummary(); return; }
    const chip = el.closest<HTMLElement>('[data-hl]');
    const line = el.closest<SVGElement>('.lapchart path[data-i]');
    const hl = chip ? Number(chip.dataset.hl) : line ? Number(line.dataset.i) : -1;
    if (hl >= 0 && chartHighlight) {
      if (!chartHighlight.delete(hl)) chartHighlight.add(hl);
      renderSummary();
      return;
    }
    // Stewards' room: jump the replay to 5 s before the incident, following the car under investigation.
    const sw = el.closest<HTMLElement>('tr[data-seek]');
    if (sw) {
      const car = Number(sw.dataset.car);
      if (car >= 0) { followIdx = car; if (camMode === 'all' || camMode === 'director') setCam('follow'); towerKey = ''; statsKey = ''; }
      setResult(false);
      seek(Math.max(0, Number(sw.dataset.seek) - 5));
      return;
    }
    const row = el.closest<HTMLElement>('tr[data-i]');
    if (row) { followIdx = Number(row.dataset.i); if (camMode === 'all' || camMode === 'director') setCam('follow'); towerKey = ''; statsKey = ''; }
  });
  drawBtn.onclick = () => setDrawing(!drawing);
  closeBtn.onclick = () => {
    if (clicks.length < 3) { info.textContent = 'Need at least 3 points'; return; }
    const world = clicks.map((p): [number, number] => [Math.round((p.x - innerWidth / 2) * 20) / 10, Math.round((innerHeight / 2 - p.y) * 20) / 10]);
    setDrawing(false);
    rerun((s) => { s.track = { type: 'drawn', points: world, width: s.track.width ?? WIDTH }; s.events = s.events?.filter((e) => e.lap <= s.race.laps); });
  };
  canvas.addEventListener('click', (e) => { if (drawing) clicks.push({ x: e.clientX, y: e.clientY }); });
  // Pointerdown, not click: the tower re-renders while the race runs, which can swallow a click.
  tower.addEventListener('pointerdown', (e) => {
    const el = e.target as HTMLElement;
    if (el.closest('.mode')) { clickTowerMode(); return; }
    const row = el.closest('.tr') as HTMLElement | null;
    if (!row) return;
    pick(Number(row.dataset.i));
  });
  hudStats.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('.tg')) return;
    statsOpen = !statsOpen;
    localStorage.setItem('racing-sim.statsOpen', statsOpen ? '1' : '0');
    if (S && followIdx >= 0) renderStats(S, new RaceAt(S.race, S.clock), followIdx);
  });
  feed.addEventListener('wheel', () => { feedFollow = false; }, { passive: true });
  feed.addEventListener('touchmove', () => { feedFollow = false; }, { passive: true });
  feed.addEventListener('scroll', () => {
    // Back at the latest event: follow again.
    const now = feed.querySelector('.ev.now') as HTMLElement | null;
    if (now && now.offsetTop >= feed.scrollTop && now.offsetTop + now.offsetHeight <= feed.scrollTop + feed.clientHeight) feedFollow = true;
  });
  feed.addEventListener('click', (e) => {
    const row = (e.target as HTMLElement).closest('.ev') as HTMLElement | null;
    if (!row?.dataset.t) return;
    // Watch it again: a few seconds before it happened, following the car involved.
    if (row.dataset.i) pick(Number(row.dataset.i));
    feedFollow = true;
    seek(Number(row.dataset.t) - 4);
  });
  addEventListener('resize', resize);
}

/** Dragging on the timeline (the clock is held while seeking). */
let seeking = false;
let showNames = params.get('names') !== '0';
/** Debug view: track edges coloured by curvature instead of edge lines and kerbs (k). */
let showCurvature = params.get('curvature') === '1';
function toggleCurvature() {
  showCurvature = !showCurvature;
  syncViewOpts();
}
/** Throttle and brake on the speed trace (remembered between visits). */
let showInputs = localStorage.getItem('racing-sim.inputs') === '1';
function toggleInputs() {
  showInputs = !showInputs;
  localStorage.setItem('racing-sim.inputs', showInputs ? '1' : '0');
  syncViewOpts();
}
/** The racing line drawn on the track, dashed (remembered between visits). */
let showLine = localStorage.getItem('racing-sim.line') !== '0';
function toggleLine() {
  showLine = !showLine;
  localStorage.setItem('racing-sim.line', showLine ? '1' : '0');
  syncViewOpts();
}

/** Visual effects: skid marks, tyre smoke and sparks (remembered; on by default). Brake lights stay. */
let showEffects = localStorage.getItem('racing-sim.effects') !== '0';
function toggleEffects() {
  showEffects = !showEffects;
  localStorage.setItem('racing-sim.effects', showEffects ? '1' : '0');
  syncViewOpts();
}

/** The followed car's racecraft choices in its panel (remembered; off by default). */
let showCraft = localStorage.getItem('racing-sim.craft') === '1';
function toggleCraft() {
  showCraft = !showCraft;
  localStorage.setItem('racing-sim.craft', showCraft ? '1' : '0');
  syncViewOpts();
}
/** Event feed order: oldest first (remembered; the default) or newest first. */
let feedOldest = localStorage.getItem('racing-sim.feedOrder') !== 'newest';
function toggleFeedOrder() {
  feedOldest = !feedOldest;
  localStorage.setItem('racing-sim.feedOrder', feedOldest ? 'oldest' : 'newest');
  feedKey = '';
  feedFollow = true;
  syncViewOpts();
}

/** Spoilers: the feed and the timeline show the whole race, not just what has been watched (remembered). */
let showSpoilers = localStorage.getItem('racing-sim.spoilers') === '1';
function toggleSpoilers() {
  showSpoilers = !showSpoilers;
  localStorage.setItem('racing-sim.spoilers', showSpoilers ? '1' : '0');
  feedKey = '';
  syncViewOpts();
}

/** The build version at the top right (remembered; on by default). */
declare const __VERSION__: string;
let showVersion = localStorage.getItem('racing-sim.version') !== '0';
function syncVersion() {
  const el = $('version');
  el.textContent = typeof __VERSION__ === 'string' ? __VERSION__ : '';
  el.title = 'Build: last commit and its date';
  el.hidden = !showVersion;
}
function toggleVersion() {
  showVersion = !showVersion;
  localStorage.setItem('racing-sim.version', showVersion ? '1' : '0');
  syncVersion();
  syncViewOpts();
}
syncVersion();

/** Speeds in mph instead of km/h (remembered; off by default). */
setSpeedUnit(localStorage.getItem('racing-sim.speedUnit') === 'mph' ? 'mph' : 'kmh');
function toggleMph() {
  setSpeedUnit(speedUnit() === 'mph' ? 'kmh' : 'mph');
  localStorage.setItem('racing-sim.speedUnit', speedUnit());
  if (S && followIdx >= 0) renderStats(S, new RaceAt(S.race, S.clock), followIdx);
  syncViewOpts();
}

function toggleNames() {
  showNames = !showNames;
  syncViewOpts();
}

/** What the ⚙ menu can show or hide, with each one's key (the key handler above must match). */
const VIEW_OPTS: { id: string; label: string; key?: string; title: string; on: () => boolean; toggle: () => void }[] = [
  { id: 'line', label: 'Racing line', key: 'l', title: 'The racing line, dashed on the track', on: () => showLine, toggle: toggleLine },
  { id: 'effects', label: 'Visual effects', title: 'Skid marks, tyre smoke and sparks (brake lights stay on)', on: () => showEffects, toggle: toggleEffects },
  { id: 'names', label: 'Names', key: 'n', title: 'Driver names over the cars', on: () => showNames, toggle: toggleNames },
  { id: 'inputs', label: 'Inputs', key: 'i', title: 'Throttle and brake on the speed trace, worked out from the car\'s speed', on: () => showInputs, toggle: toggleInputs },
  { id: 'spoilers', label: 'Spoilers', key: 's', title: 'Show every event of the race in the feed and on the timeline, not just what you have watched', on: () => showSpoilers, toggle: toggleSpoilers },
  { id: 'craft', label: 'Racecraft choices', title: 'The followed driver\'s latest attack or defence choice in their panel', on: () => showCraft, toggle: toggleCraft },
  { id: 'feedorder', label: 'Events oldest first', title: 'The event feed in race order (off: newest first)', on: () => feedOldest, toggle: toggleFeedOrder },
  { id: 'mph', label: 'Speeds in mph', title: 'Show speeds in mph instead of km/h', on: () => speedUnit() === 'mph', toggle: toggleMph },
  { id: 'version', label: 'Version', title: 'The build (last commit and its date) at the top right', on: () => showVersion, toggle: toggleVersion },
  { id: 'curv', label: 'Curvature colours', key: 'k', title: 'Debug view: colour the track edges by curvature, green straight to red tight, instead of kerbs', on: () => showCurvature, toggle: toggleCurvature },
];
/** Every other keyboard shortcut, for the ⚙ menu (the key handler above must match). */
const KEYS: [string[], string][] = [
  [['Space'], 'Pause / play'],
  [['←', '→'], 'Back / ahead 5 s (with shift: 30 s)'],
  [['Home'], 'Replay from the start'],
  [['↑', '↓'], 'Follow the car ahead / behind'],
  [['o'], 'Overview camera'],
  [['f'], 'Follow camera'],
  [['b'], 'Battle camera'],
  [['d'], 'Director camera: the closest battle, cutting to incidents'],
  [['j'], 'You be the steward: judge each case for the stewards'],
  [['+', '−'], 'Zoom in / out'],
  [['0'], 'Reset zoom'],
  [['r'], 'Result (once the race is over)'],
  [['q'], 'Qualifying runs'],
  [['Esc'], 'Close menus and panels'],
];

function buildViewMenu() {
  $('viewOpts').innerHTML = VIEW_OPTS.map((o) =>
    `<button data-opt="${o.id}" role="menuitemcheckbox" title="${o.title}${o.key ? ` (${o.key})` : ''}"><span class="ck">✓</span><span class="lb">${o.label}</span>${o.key ? `<kbd>${o.key}</kbd>` : ''}</button>`).join('');
  $('viewKeys').innerHTML = KEYS.map(([ks, d]) => `<span class="k">${ks.map((k) => `<kbd>${k}</kbd>`).join('')}</span><span class="d">${d}</span>`).join('');
  // A toggle leaves the menu open, so several can be flipped in one go.
  $('viewOpts').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-opt]');
    VIEW_OPTS.find((o) => o.id === b?.dataset.opt)?.toggle();
  });
  $('viewBtn').onclick = () => setViewMenu($('viewItems').hidden);
  addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('#viewMenu')) setViewMenu(false); });
  syncViewOpts();
}

function setViewMenu(open: boolean) {
  $('viewItems').hidden = !open;
  $('viewBtn').classList.toggle('on', open);
  $('viewBtn').setAttribute('aria-expanded', String(open));
  if (open) setRaceMenu(false);
}

/** Light each view option that's on in the ⚙ menu. */
function syncViewOpts() {
  for (const o of VIEW_OPTS) {
    const b = document.querySelector<HTMLElement>(`#viewOpts [data-opt="${o.id}"]`);
    b?.classList.toggle('on', o.on());
    b?.setAttribute('aria-checked', String(o.on()));
  }
}

/** Jump the viewer to time t, within what has been computed (computing more if needed is left to the background). */
function seek(t: number) {
  if (!S) return;
  const r = S.race;
  S.clock = Math.max(0, Math.min(t, r.t));
  feedKey = '';
}

/** Cars in the current battle-cam frame (for the tower). */
let battle: number[] = [];

function syncCam() {
  $('camAll').classList.toggle('on', camMode === 'all');
  $('camFollow').classList.toggle('on', camMode === 'follow');
  $('camBattle').classList.toggle('on', camMode === 'battle');
  $('camDirector').classList.toggle('on', camMode === 'director');
  $('steward').classList.toggle('on', game.on);
}

function setCam(m: CamMode) {
  camMode = m;
  syncCam();
}

// ---- the director's caption and You be the steward (phase K) --------------------------------

const stewBox = $('stew');
let directorKey = '';

/** The caption over the track: the director's shot, or where the steward game is. */
function renderDirector(s: Session, shot: { car: number } | null) {
  const show = (camMode === 'director' || game.on) && !qualiBack;
  let text = '';
  if (show) {
    if (game.on && game.phase === 'replay') text = `<b>Stewards' case</b> · replay at ${STEWARD_GAME.speed}x: watch closely`;
    else if (game.on && game.phase !== 'watch') text = '<b>Stewards\' case</b> · your call';
    else if (camMode === 'director') {
      const sh = s.director.at(s.clock);
      text = `<b>Director</b>${sh && shot ? ` · ${s.director.caption(sh, s.clock)}` : ''}`;
    } else text = '<b>Steward</b> · on the lookout for incidents';
    if (game.on) text += ` <span class="tally">${tallyText(tally([...s.calls.values()].map((x) => x.score)))}</span>`;
  }
  if (text === directorKey) return;
  directorKey = text;
  $('director').hidden = !show;
  $('director').innerHTML = text;
}

/** Incident events whose stewards' lines are hidden: the game's cases not yet judged or passed over. */
function unjudged(s: Session): Set<number> {
  const cases = s.race.stewards?.cases ?? [];
  const out = new Set<number>();
  for (const g of gameCases(s.race)) for (const c of g.cases) if (!s.calls.has(c.idx) && !s.skipped.has(c.idx)) out.add(cases[c.idx].event);
  return out;
}

/** Turn You be the steward on or off. On, the Director camera takes you to each case. */
function setGame(on: boolean) {
  if (!on) endCase();
  game.on = on;
  if (on && camMode !== 'director') setCam('director');
  syncCam();
  feedKey = '';
  directorKey = '-';
}

/** The steward game, each frame: start a case's replay when the viewer reaches it; ask for the call at its end. */
function stewardStep(s: Session) {
  if (game.phase === 'watch') {
    for (const g of gameCases(s.race)) {
      if (g.cases.every((c) => s.calls.has(c.idx) || s.skipped.has(c.idx))) continue;
      // Passed over (skipped ahead, or the game turned on after it): shown, unjudged.
      if (g.to < s.clock) { for (const c of g.cases) if (!s.calls.has(c.idx)) s.skipped.add(c.idx); feedKey = ''; continue; }
      if (g.from > s.clock) break;
      startCase(s, g);
      break;
    }
  } else if (game.phase === 'replay' && game.group && s.clock >= game.group.to) {
    paused = true;
    syncPlayback();
    // The first case here still to judge; all judged (watching one again): back to its verdict.
    const q = game.group.cases.findIndex((c) => !s.calls.has(c.idx) && !s.skipped.has(c.idx));
    game.phase = q >= 0 ? 'ask' : 'reveal';
    if (q >= 0) game.q = q;
    renderCase(s);
  }
}

/** Replay a case: from a few seconds before it, slowed down. */
function startCase(s: Session, g: CaseGroup) {
  if (game.phase === 'watch') game.speedBefore = speed;
  game.group = g;
  game.phase = 'replay';
  speed = STEWARD_GAME.speed;
  paused = false;
  syncPlayback();
  if (Math.abs(s.clock - g.from) > 0.5) seek(g.from);
  if (camMode === 'all') setCam('director');
  setResult(false);
  stewBox.hidden = true;
}

/** Back to the race: the speed it was at, playing. */
function endCase() {
  if (game.phase !== 'watch') {
    speed = game.speedBefore;
    paused = false;
    syncPlayback();
  }
  game.phase = 'watch';
  game.group = null;
  stewBox.hidden = true;
}

/** The case card: the call to make, or the stewards' verdict against yours. */
function renderCase(s: Session) {
  const g = game.group;
  const cases = s.race.stewards?.cases;
  if (!g || !cases) { stewBox.hidden = true; return; }
  const gc = g.cases[game.q];
  const c = cases[gc.idx];
  const name = (i: number) => s.race.name(i);
  const color = (i: number) => s.race.cars[i].entrant.color;
  const head = `<div class="hd"><span>Stewards' case · L${s.race.events[gc.event].lap} ${fmtTime(gc.t)}${g.cases.length > 1 ? ` · ${game.q + 1} of ${g.cases.length} here` : ''}</span><span class="tally">${tallyText(tally([...s.calls.values()].map((x) => x.score)))}</span></div>`;
  const what = `<div class="what">${offenceText(c.offence)}: ${gc.cars.map((i) => `<span class="sw" style="background:${color(i)}"></span>${name(i)}`).join(' and ')}</div>`;
  if (game.phase === 'ask') {
    const rows = gc.cars.map((i) => `<div class="row"><span class="nm"><span class="sw" style="background:${color(i)}"></span>${name(i)}</span>${
      RUNGS.slice(1).map((label, k) => `<button data-call="${i}:${k + 1}">${label}</button>`).join('')}</div>`).join('');
    stewBox.innerHTML = `${head}${what}<div class="calls"><button data-call="-1:0" class="nfa">${RUNGS[0]}</button>${rows}</div>
      <div class="foot"><button data-again>Watch again</button><button data-skip title="Pass on this case: its verdict shows in the feed">Skip</button></div>`;
  } else {
    const mine = s.calls.get(gc.idx);
    const theirs = callText(verdictCall(c), name);
    stewBox.innerHTML = `${head}${what}
      <div class="verdict"><div><span class="lbl">Stewards</span> ${c.verdict}</div>
      <div><span class="lbl">You</span> ${mine ? callText(mine.call, name) : '–'}${mine && callText(mine.call, name) !== theirs ? ` <span class="dim">(theirs: ${theirs})</span>` : ''}</div>
      <div class="score">${mine ? `${mine.score} / 100` : ''}</div></div>
      <div class="foot">${game.q + 1 < g.cases.length ? '<button data-next class="on">Next case</button>' : '<button data-back class="on">Back to the race</button>'}<button data-again>Watch again</button></div>`;
  }
  stewBox.hidden = false;
}

/** The offence the stewards are looking at, without naming who is under investigation. */
function offenceText(o: string): string {
  const words: Record<string, string> = {
    collision: 'A collision', squeeze: 'A car forced off the track', rejoin: 'A rejoin', release: 'A release from the pits',
    'yellow-pass': 'A pass under yellow flags', 'yellow-speed': 'Speed under a double yellow', 'track-limits': 'Track limits', 'gain-off': 'A place gained off the track',
  };
  return words[o] ?? o;
}

/** The player's call on the current case: the stewards' verdict (computing the race on to it), and the score. */
function makeCall(s: Session, call: Call) {
  const g = game.group, r = s.race;
  const cases = r.stewards?.cases;
  if (!g || !cases) return;
  const gc = g.cases[game.q];
  const c = cases[gc.idx];
  while (Number.isNaN(c.decidedAt) && !r.finished && r.t < MAX_RACE_TIME) r.step();
  if (Number.isNaN(c.decidedAt)) s.skipped.add(gc.idx);
  else s.calls.set(gc.idx, { call, score: scoreCall(call, { car: c.car, penalty: c.penalty }) });
  game.phase = 'reveal';
  feedKey = '';
  directorKey = '-';
  renderCase(s);
}

function onCaseClick(e: Event) {
  const s = S;
  const el = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!s || !el || !game.group) return;
  const gc = game.group.cases[game.q];
  if (el.dataset.call) {
    const [car, rg] = el.dataset.call.split(':').map(Number);
    makeCall(s, { car, rung: rg });
  } else if (el.dataset.skip !== undefined) {
    s.skipped.add(gc.idx);
    feedKey = '';
    if (game.q + 1 < game.group.cases.length) { game.q++; renderCase(s); } else endCase();
  } else if (el.dataset.next !== undefined) {
    game.q++;
    game.phase = 'ask';
    renderCase(s);
  } else if (el.dataset.back !== undefined) endCase();
  else if (el.dataset.again !== undefined) {
    // Replay it again; the call (or the verdict) comes back at its end.
    startCase(s, game.group);
  }
}

/** Follow car i (from the overview, switch to following it). */
function pick(i: number) {
  followIdx = i;
  if (camMode === 'all' || camMode === 'director') setCam('follow');
}

/** Follow the next car behind (+1) or ahead (−1) in the running order, skipping cars out of the race. */
function stepFollow(dir: number) {
  if (!S) return;
  const r = S.race;
  const k = Math.min(r.orders.length - 1, Math.floor(S.clock / r.dt));
  const now = new RaceAt(r, S.clock);
  const order = [...r.orders[k]].filter((i) => !now.out(i) || i === followIdx);
  const pos = Math.max(0, order.indexOf(followIdx));
  pick(order[Math.max(0, Math.min(order.length - 1, pos + dir))]);
}

/** Zoom the current camera by f (about screen point mx, my in the overview). */
function zoomBy(f: number, mx = canvas.width / 2, my = canvas.height / 2) {
  if (camMode === 'all') {
    if (!S) return;
    const z = S.allView.scale * f / S.overview.scale;
    if (z < 0.5 || z > 40) return;
    S.allView = zoomAt(S.allView, f, mx, my);
  } else zoom[camMode] = clampZoom(zoom[camMode] * f);
}

function resetZoom() {
  zoom.follow = zoom.battle = 1;
  if (S) S.allView = S.overview;
}

/** The example the viewer opens on when the URL asks for nothing else. */
const DEFAULT_EXAMPLE = 'f1-constructors-silverstone';

/** First scenario: a shared link (#s=...), an example (?scenario=name), the URL parameters, else the default example. */
async function initial(): Promise<Scenario> {
  if (location.hash.startsWith('#s=')) {
    const res = await decodeScenario(location.hash);
    if (res.ok) { sharedJson = JSON.stringify(res.scenario); return res.scenario; }
    showErrors(res.errors.map(formatError));
  }
  const ex = params.get('scenario');
  // ?scenario=<example>&seed=N: that example at race seed N (adjudication and watch lists).
  if (ex && EXAMPLES[ex]) return params.has('seed') ? { ...EXAMPLES[ex], seed: Number(params.get('seed')) } : EXAMPLES[ex];
  if (ex) console.warn(`[racing-sim] no example scenario "${ex}" (have: ${Object.keys(EXAMPLES).join(', ')})`);
  // No URL settings at all: open on a real track rather than a generated one.
  if (![...params.keys()].length && EXAMPLES[DEFAULT_EXAMPLE]) return EXAMPLES[DEFAULT_EXAMPLE];
  return urlScenario();
}

buildControls();
resize();
void initial().then(async (s) => { if (!(await runScenario(s))) editor.set(s); });
requestAnimationFrame(frame);
