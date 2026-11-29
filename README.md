# sim-track-editor

A racing simulator: deterministic car physics, AI drivers who race each other by a set of
agreed racecraft rules, and a browser viewer to watch, replay and judge the races.

The project lives in `racing-sim/` (TypeScript, Vite). It replaced a Python Colab prototype
(`track_monster.py`, removed 2026-11-29 and kept in git history); `tracks/` at the root holds
that prototype's source images, which `racing-sim/` does not use.

## What it does

- **Physics:** one car model for the planner and the integrator (grip, downforce, braking,
  slides, spins, kerbs). Car presets from F1 to a road car, each with its own size and balance.
- **Tyres and fuel:** a temperature window and wear (a set lasts about an hour), cold tyres off
  the start, dirty air heating them; fuel burns off so the car gets lighter through a race.
- **Tracks:** drawn, generated, or traced from images (Yas Marina, Silverstone, Monza, Laguna
  Seca, the Nordschleife), with kerbs and the fastest line per car class.
- **Drivers:** a fixed roster of 30 rated on speed, consistency and risk, each with a driving
  style (braking, U or V line, throttle, kerbs) that suits some cars more than others.
  Qualifying runs at the limit, races a little under it.
- **Starts:** lights out with reaction times, launches and jump starts, or a rolling start;
  double-file restarts after a safety car.
- **Racecraft:** attacking and defending as a mixed strategy (inside, outside, dummy, cutback;
  cover, mirror, protect the exit), three lines per corner, slipstream and dirty air, corner
  capacity, exit room, and blame for contact. Incidents, retirements, marshals and a safety car.
- **Viewer:** timing tower with sectors, minimap, event feed, follow and battle cameras, replay,
  qualifying runs, results, and a scenario editor. Cars drawn by class with liveries, plus brake
  lights, smoke, sparks and skid marks. The build version shows at the top right (hide it in ⚙).
- **Batch runs:** many seeds headless, with stats and saved baselines to compare changes.

Races are deterministic: the same scenario and seed give the same race in Node and the browser.

## Run it

```bash
npm --prefix racing-sim ci
npm --prefix racing-sim run dev
```

Then open http://localhost:5173 and pick a scenario from ⚙ → Scenario → Examples.

If the default npm registry is unreachable, install from `racing-sim/` with:

```bash
npm ci --registry=https://registry.npmjs.org/ --replace-registry-host=always --no-audit
```

## Commands

From `racing-sim/`:

```bash
npm test                 # Vitest checks (skip slow ones: --testNamePattern='^(?!.*\[slow\])')
npm run typecheck        # tsc --noEmit
npm run build            # typecheck and production build
npm run sim -- --help    # headless CLI: track, lap, race, scenario, batch
npm run sim -- batch scenarios/f1-constructors-yas.json --runs 16   # multi-seed stats
```

## Docs

- `racing-sim/docs/PLAN.md`: design rules, architecture and the roadmap (the racing sprint).
- `racing-sim/docs/HANDOFF.md`: where things stand, the racecraft rules, and the next phase.
