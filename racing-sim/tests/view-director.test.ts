// Phase K: the auto-director and You be the steward, their pure parts (src/view/director.ts and
// src/view/steward.ts). The races are only read: K changes no race (fingerprints and batch).
//
// [slow]: two full races (about half a minute).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadScenario, Race, type Scenario } from '../src/core';
import { RaceAt } from '../src/view/at';
import { battleScore, Director, DIRECTOR, INCIDENT_PRIORITY, placeWeight } from '../src/view/director';
import { callText, gameCases, rung, scoreCall, STEWARD_GAME, tally, tallyText, verdictCall } from '../src/view/steward';

const read = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../scenarios/${name}.json`, import.meta.url)), 'utf8')) as Scenario;

describe('director: battle scores (K-Q1)', () => {
  it('weights the front, and a close fight lower down beats a loose one for the lead', () => {
    expect(placeWeight(1)).toBe(1);
    expect(placeWeight(7)).toBeCloseTo(0.5);
    expect(battleScore(0.2, 0, 8)).toBeGreaterThan(battleScore(0.9, 0, 1));
    // The same gap and action: the lead is worth more.
    expect(battleScore(0.3, 0.5, 1)).toBeGreaterThan(battleScore(0.3, 0.5, 2));
  });

  it('nothing beyond the battle gap without action; action counts on top of closeness', () => {
    expect(battleScore(DIRECTOR.battleGap, 0, 1)).toBe(0);
    expect(battleScore(1.5, 0, 1)).toBe(0);
    expect(battleScore(0.5, 1, 3)).toBeGreaterThan(battleScore(0.5, 0, 3));
  });
});

describe('steward game: scoring (K-Q4)', () => {
  it('the ladder', () => {
    expect([0, 'warning', 5, 10, 20, 'drive'].map((p) => rung(p as never))).toEqual([0, 1, 2, 3, 4, 4]);
  });

  it('exact 100; each rung off 35 on the right car; the wrong car 0; no further action by the penalty size', () => {
    const v = { car: 3, penalty: 10 as const };
    expect(scoreCall({ car: 3, rung: 3 }, v)).toBe(100);
    expect(scoreCall({ car: 3, rung: 2 }, v)).toBe(65);
    expect(scoreCall({ car: 3, rung: 4 }, v)).toBe(65);
    expect(scoreCall({ car: 3, rung: 1 }, v)).toBe(30);
    expect(scoreCall({ car: 5, rung: 3 }, v)).toBe(0);
    expect(scoreCall({ car: -1, rung: 0 }, v)).toBe(0);
    expect(scoreCall({ car: -1, rung: 0 }, { car: 3, penalty: 5 })).toBe(30);
    // The stewards took no further action: the car doesn't matter, the size does.
    expect(scoreCall({ car: -1, rung: 0 }, { car: 3, penalty: 0 })).toBe(100);
    expect(scoreCall({ car: 7, rung: 1 }, { car: 3, penalty: 0 })).toBe(65);
    expect(scoreCall({ car: 3, rung: 2 }, { car: 3, penalty: 0 })).toBe(30);
  });

  it('calls and the tally in words', () => {
    const name = (i: number) => ['Walsh', 'Tanaka'][i];
    expect(callText({ car: 0, rung: 3 }, name)).toBe('10 s for Walsh');
    expect(callText({ car: -1, rung: 0 }, name)).toBe('No further action');
    expect(tallyText(tally([100, 65, 0]))).toBe('165 / 300 · 1 of 3 exact');
    expect(tallyText(tally([]))).toBe('No cases judged yet');
  });
});

describe('director and steward game on real races [slow]', () => {
  const races = [
    ['mx5-cup-laguna-seca', 2],
    ['safety-car-yas', 1],
  ] as const;
  const run = (name: string, seed: number, plan?: Director[]) => {
    const r = new Race(loadScenario({ ...read(name), seed }).options);
    const d = new Director(r);
    plan?.push(d);
    // Plan while the race is computed, as the viewer does.
    while (!r.finished && r.t < 3600) {
      for (let k = 0; k < 37 && !r.finished; k++) r.step();
      d.update(r.t);
    }
    d.update(r.t);
    return r;
  };
  const done = races.map(([name, seed]) => {
    const live: Director[] = [];
    const r = run(name, seed, live);
    const after = new Director(r);
    after.update(r.t);
    return { name, seed, r, live: live[0], after };
  });

  it.each(done.map((x) => [`${x.name} s${x.seed}`, x] as const))('%s: the same plan computed as the race runs and after it', (_, x) => {
    expect(x.live.shots.length).toBeGreaterThan(10);
    expect(JSON.stringify(x.live.shots)).toBe(JSON.stringify(x.after.shots));
  });

  it.each(done.map((x) => [`${x.name} s${x.seed}`, x] as const))('%s: shots follow on, battles hold, incidents come first (K-Q2, K-Q3)', (_, x) => {
    const { r, after: d } = x;
    const sh = d.shots;
    for (let k = 1; k < sh.length; k++) expect(sh[k - 1].t1).toBe(sh[k].t0);
    // A battle shot ends early only for an incident, or because a car left the battle (out, pitting, the flag).
    for (let k = 0; k + 1 < sh.length; k++) {
      const s = sh[k];
      if (s.kind !== 'battle' || s.t1 - s.t0 >= DIRECTOR.minHold - 1e-9) continue;
      const at = new RaceAt(r, s.t1);
      const left = s.cars.some((i) => at.out(i) || at.finished(i) || at.inPit(i));
      expect(sh[k + 1].kind === 'incident' || left, `battle at ${s.t0.toFixed(1)} s held ${(s.t1 - s.t0).toFixed(1)} s`).toBe(true);
    }
    // Every crash is on screen when it happens, cut to before it.
    const crashes = r.events.map((e, k) => ({ e, k })).filter(({ e }) => e.type === 'crash' && e.cars.length);
    for (const { e } of crashes) {
      const s = d.at(e.t)!;
      expect(s.kind, `crash at ${e.t.toFixed(1)} s`).toBe('incident');
      expect(s.cars).toContain(e.cars[0]);
      expect(s.t0).toBeLessThanOrEqual(e.t);
    }
    // Incident shots are cut `lead` s before their event, and hold `holdAfter` s after it.
    for (const s of sh.filter((q) => q.kind === 'incident')) {
      const e = r.events[s.event];
      expect(s.t0).toBeCloseTo(Math.max(0, Math.ceil((e.t - DIRECTOR.lead) / DIRECTOR.tick) * DIRECTOR.tick), 6);
      expect(d.incidentPrio(s.event)).toBeGreaterThan(0);
      expect(d.incidentPrio(s.event)).toBeLessThanOrEqual(s.prio);
      expect(s.until).toBeGreaterThanOrEqual(e.t + DIRECTOR.holdAfter);
    }
    expect(INCIDENT_PRIORITY.crash).toBeGreaterThan(INCIDENT_PRIORITY.contact);
  });

  // Searched, not pinned (tuning pass: the pinned moment moved with every change to the driving).
  it('cases close together are one replay, each car under investigation among its cars (K-Q5)', () => {
    // The races above first, then MX-5 Laguna seeds until one has a two-case replay.
    const pair = (r: Race) => gameCases(r).find((x) => x.cases.length === 2);
    let r = done.map((x) => x.r).find((x) => pair(x));
    for (let seed = 1; !r && seed <= 20; seed++) { const x = new Race(loadScenario({ ...read('mx5-cup-laguna-seca'), seed }).options).run(); if (pair(x)) r = x; }
    expect(r).toBeDefined();
    const race = r!, g = pair(race)!;
    const groups = gameCases(race);
    expect(g.cases[1].t - g.cases[0].t).toBeLessThanOrEqual(STEWARD_GAME.group);
    expect(g.from).toBeCloseTo(g.cases[0].t - STEWARD_GAME.pre, 6);
    expect(g.to).toBeCloseTo(g.cases[1].t + STEWARD_GAME.post, 6);
    for (const grp of groups) for (const c of grp.cases) {
      const sc = race.stewards!.cases[c.idx];
      expect(sc.car).toBeGreaterThanOrEqual(0);
      expect(c.cars).toContain(sc.car);
      expect([...c.cars]).toEqual([...c.cars].sort((a, b) => a - b));
      // The stewards' own call scores 100.
      expect(scoreCall(verdictCall(sc), { car: sc.car, penalty: sc.penalty })).toBe(100);
    }
  });

  it('every case with a driver under investigation is in the game, known from the logs when it opens', () => {
    for (const { r } of done) {
      const inGame = gameCases(r).flatMap((g) => g.cases.map((c) => c.idx)).sort((a, b) => a - b);
      const all = r.stewards!.cases.map((c, i) => ({ c, i })).filter(({ c }) => c.car >= 0).map(({ i }) => i);
      expect(inGame).toEqual(all);
      // Known at the time it happened: from the logs up to then.
      for (const g of gameCases(r)) expect(gameCases(r, g.cases[0].t).flatMap((x) => x.cases).some((c) => c.idx === g.cases[0].idx)).toBe(true);
    }
  });
});
