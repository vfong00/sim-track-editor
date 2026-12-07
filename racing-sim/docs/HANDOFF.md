# Handoff: next session

Work on `main` in `racing-sim/` (the old `racing-sim` branch is merged and gone). Fetch first:
the user works from two computers. Phases 0–7 are done (7 as a CLI), plus the work since Phase 6
and sprint phases A–G. What landed for each is in git history (the docs at c0417b2 have A–D in
full: `git show c0417b2:racing-sim/docs/HANDOFF.md`; E and F in the commits that ended them);
G's and F2's are below.
`docs/PLAN.md` → **Feature map** lists what is next.

**Phase G (pit stops, strategy and tyre management) is built; next phase H**, rain. Phases A–K are in `docs/PLAN.md` → Feature map → "Next: the racing sprint".
They run in order: each one changes what the next one tunes against. Reordered 2026-11-29 (the
user's call): E2, then F the real-map remap of the watch tracks, G pit stops, strategy and tyre
management on F's real pit lanes, H rain, I marshalling, J width that varies along the lap (the
user, 2026-11-30), K the director. F2, the Epic Hyperway street track, ran beside G (below).

**Watch-list tools** (rewritten 2026-11-29; the old ones were lost with the old machine):
`npx tsx scripts/scan.ts [scenario ...] [--seeds 1-4] [--laps N]` runs races side by side and
ranks moments by kind (lead changes, three abreast, pile-ups, squeezes, swap-backs, spins);
the default is the watch set, ~36 s for 20 races. `npx tsx scripts/decisions.ts <scenario>
<seed> <car ...> --from m:ss --to m:ss` prints a car's decisions, mode changes, events and
position, gaps and tyres around a moment, to check one before it goes on a list.

## Sprint loop (every phase)

The user's order for each phase (agreed 2026-11-24):

1. **Open with one message**, then wait for the user's go:
   - checks failing or pinned and bugs left from earlier phases that this phase should fix;
   - the high-level design for this phase: what changes and how it's measured;
   - race moments for the user to adjudicate (scenario, seed, time, cars, the question), the
     ones whose answer changes the design. Find real ones in the watch set where you can.
2. **Build** on the user's go, iterating on a few seeds.
3. **Measure** with `batch` against the last phase's baselines.
4. **Watch list** for the user: scenario, timestamp, what to look for. The user's testing is
   optional, but the list is required: watching races as a marshal catches what the numbers miss.
5. **Tests, full suite once**, re-save baselines if the user agrees, then one commit for the
   phase (only when the user asks). Tests come in three kinds:
   - invariants (determinism, no NaNs, sectors add up, wreck avoidance): keep them as they are;
   - rule checks: add one for each rule the phase agreed with the user, read from the race log
     over several seeds (count violations), never from internals like mode names or constants;
   - tuning numbers (rates near a threshold): these go in the `batch` baselines at 16+ seeds,
     not in unit tests, unless the margin is wide. Tag slow multi-seed checks so the fast set
     can run while iterating.
6. **Hand off.** Update this file and the sprint section of `docs/PLAN.md`: what landed, what's
   still open, what the next phase should know. Delete the previous phase's "what landed" section
   (git keeps it), so this file keeps only the latest. Then write the next
   phase's kickoff prompt under "Kickoff prompt" below, replacing the old one, and show it to
   the user. If the app can start sessions, also propose the next phase as a new session with
   that prompt as the brief, so the user can start it with a click.

Watch set for the whole sprint, so phases compare like for like: F1 constructors at Monza and
Yas, GT3 and MX-5 at Laguna, and the safety-car race.

## Kickoff prompt

The ending phase rewrites this. It should stand on its own for a fresh session: which phase,
its goal and scope from `docs/PLAN.md`, what the last phase left open, the files to start
from, and what done looks like. Keep it to about 15 lines and point to this file and the plan
rather than copying them.

> Racing sprint, phase H (rain). Read `racing-sim/docs/HANDOFF.md` (sprint loop, "Phase G: what
> landed" and its watch list) and phase H in the sprint section of `racing-sim/docs/PLAN.md`.
>
> Goal: rain that isn't a flat slowdown. Grip that varies across the road (the rubbered line, paint
> and kerbs slippery in the wet, standing water in places, a dry line forming as it dries), so
> drivers go off line and lines go more V-shaped; wet and intermediate tyres beside G's three
> slicks, and the stop to change them on G's pit lanes (the team calls the crossover); spray that
> makes following harder. Reuses A's surface grip layer (`gripLog`, the drying Silverstone scenario).
>
> Open with one message (sprint loop step 1) and wait for the user's go: what G left open (below),
> the design, how it's measured (`batch` against `baselines/phase-g/` if the user saved them, else
> `phase-f/`), and the questions (how wet tracks get and how fast they dry, the crossover lap,
> whether a wet race needs the safety car to start). Start the viewer (`racing-sim-dev`) when
> posting moments, link them as `?scenario=<name>&seed=N`, and stop it once the user says go.
>
> Left open from G: two racecraft rule checks failing on lap 1 with mixed cold compounds (watch list
> 8: the user's call whether it's a racecraft fix or the limits); GT3 undercuts never work; short
> races nearly always plan push +1; the viewer's pit-lane drawing not yet checked by eye; F's tight
> corners ~30% slow. Done: rain in a few scenarios, tests, `batch`, a watch list, the full suite,
> I's kickoff.

## Phase G: what landed (2026-12-06)

Pit stops for tyres down F's real pit lanes, three compounds, a team that plans and re-plans the
stops, and a driver who pushes or saves within the plan. On by default in every race on a map
track (`race.strategy: false` turns it off); a track without a pit lane gets the push levels and
compounds but no stops. The user's rulings are in the sprint section of `docs/PLAN.md` (phase G).

- **Pit lane** (`src/core/race/pit.ts`): F's lane polyline resampled to 1 m. The car leaves the
  road where the lane clears the road edge by 1.5 m (`pIn`) and rejoins at `pOut`; Monza's lane is
  642 m between the two, Yas 952, Laguna 1,020, Silverstone 1,133. Speed limit 80 km/h for F1, 60
  for the rest, over 400 m round the lane point nearest the start line (`PIT.zone`; the whole lane
  made a stop cost 37–48 s), held from 5 m before the line. Boxes 14 m apart (fewer with more
  teams), slot 0 nearest the exit; a team is a car id shared by at most two drivers. Pit cars are
  logged with **s = −1 − lane metres** (negative) and d = the offset toward the box: anything that
  reads frames must skip s < 0 (`scan.ts`, `batch.ts`'s lap-1 pinches, the viewer's effects do).
  They are out of the racing (neighbours, passes, trains, collisions). Monza's stop costs ~21.6 s
  against staying out (29 s in the lane), Yas ~40 s in the lane, GT3 Laguna ~58 s.
- **Stops**: stationary F1 2.4 ± 0.25 s, others 12 ± 1 (no blankets, one crew); 3% slow (+3–8 s
  F1, +5–10 s others); the crew releases into a car coming down the lane 5% of the time (an unsafe
  release: logged with blame, the penalty is phase I). Queueing behind a team-mate in the box
  (double stacking). The safety car makes a stop cheap (`pitLossSC`), and teams take it.
- **Compounds** (`COMPOUNDS` in `tyres.ts`): soft +3% grip, a third of the hard's life, window 75–95
  °C; medium +1.5%, 58% life, 80–100 °C; hard is E's tyre (85–105 °C). F1 starts on blankets at 70 °C.
  `race.twoCompounds: true` (F1's rule, on in the F1 long races) makes every finisher use two.
- **Team** (`src/core/race/strategy.ts`): brute-force plans, 0–2 stops, every compound sequence,
  push −1/0/+1 per stint, the best stint lengths; no set past 90% worn (the puncture zone) except
  the last, which may run 2 laps past it (the user: near the flag the risk is worth it). The start
  plan is a seeded pick among those within 2.5 s of the best, so teams differ. Once a lap the team
  re-plans from the live tyres and calls: undercut (a car ahead within 3.5 s and our stop within 4
  laps, if two laps on new tyres beat the gap), cover (the car behind pitted while within 4.5 s:
  cover if its undercut works, else stay out for the overcut), the safety car's cheap stop, a
  puncture, or worn tyres.
- **Driver** (`Race.drive`, every second from lap 2): starts from the plan's push level and moves
  it with what they feel: a final set they must make last → save; grip to spare → push; a rival
  within a second → a fight-or-save draw (more likely later, for a higher place and with tyre to
  spend: the user's rulings); the last lap → push; a tyre over its window → ease off until it is
  back inside (hysteresis: without it drivers flipped every 5 s). Less consistent drivers misread
  the wear (±25% sd at consistency 0). Push levels (`PUSH`): saving drives under race pace and
  brakes earlier and gentler, pushing closes part of the margin to the qualifying limit; measured
  by `scripts/push-levels.ts`: −2 is 1.2% slower on 75% of the wear, +2 0.3% quicker on 125%.
  Push goes back to 0 at the flag.
- **Punctures**: with a pit lane, a punctured car limps to its box (the user's ruling), unless
  it's the last lap.
- **Viewer**: cars drawn in the lane (blended across from the road over the lane's first and last
  40 m), PIT tag and compound chip in the tower, the follow panel's Strategy row ("S12 → M28 ·
  pushing"), pit and release events in the feed. Not checked by eye this phase: the browser pane
  was hidden all session; a node check of the drawing math (`pose()`) found every stop smooth.
- **Scenarios**: `f1-constructors-monza-long` (40 laps, two compounds; since the F2 merge a test
  fixture, out of the viewer's list by the user's cleanup), new
  `f1-constructors-yas-long` (35 laps, two compounds) and `gt3-laguna-seca-long` (28 laps; tyres
  wear 1.8× on an abrasive surface, so a set lasts half an hour and GT3 stops at all).
- **Batch** (16 seeds against `baselines/phase-f/`, paired): short races change through compounds
  and pushing, not stops (nobody stops in 10 laps). Lap trend flips from faster at the end
  (−0.07 to −0.39 s, fuel) to slower (+0.15 to +0.79 s: softs wear out in 10 laps); fastest laps
  ~1% quicker everywhere; lap-1 pinches up (Monza +21%, safety-car Yas +76%: cold tyres of three
  compounds on the grid); stuck time up (Monza +78%, Yas +28%: partly how it's measured, a quicker
  plan behind now includes push and compound); Monza passes −11%, Yas +20%. Long races (6 seeds):
  ~1 stop per car everywhere (one-stoppers win), undercuts 1–1.7 a race; an undercut got ahead 5
  times in 10 at Monza, 2 in 8 at Yas, 0 in 6 for GT3. New metrics in the baselines: stops per
  car, lane time, undercut tries and successes, wear spread at the flag, late punctures.
- **Checks**: `tests/pit-stops.test.ts` (the lane, the speed limit, no contact in the lane, the exit
  line, two compounds, a puncture reaches the box, determinism, strategy off) and
  `tests/strategy.test.ts` (the planner). Fixed on the way: `gapTo` gave NaN within 10 m of the car
  ahead; the E2 punctures check now allows a crash on the punctured lap; view-at's seed 46 → 48.
- **Open**: two racecraft rule checks fail (below, watch list 8); GT3 undercuts never work (the
  team's out-lap estimate is too kind with no blankets); plans almost always pick push +1 in short
  races; no two-stop race seen; more re-plans make a long race ~25% slower to run (46 s for Monza's
  40 laps); the 3-lap test races' drivers flip push on softs (they overheat at +2 within ~8 s).

### Watch list (end of G)

Race clock. Long races at seed 1. Monza long (1–4) is a fixture since the F2 merge, so the viewer
can't open it by URL: run it with `npx tsx scripts/decisions.ts tests/fixtures/scenarios/f1-constructors-monza-long.json 1 ...`
or put it back in `scenarios/`.

1. Monza long s1, 23:02–24:52, laps 17–18: Kowalski undercuts Nakamura, who pits a lap later and
   comes out behind.
2. Monza long s1, 23:50, lap 18: Alvarez's slow stop (7.3 s) drops the leader to P5; he still wins.
3. Monza long s1, 34:56–36:45, laps 26–27: Eriksen undercuts Ito onto softs; Ito covers a lap later.
4. Monza long s1, 44:31, lap 33: Ito's second stop, softs for softs at 51% worn, 7 laps from the end.
5. Yas long s1, 25:50, lap 18: Alvarez's slow stop (7.2 s), keeps the lead
   (`?scenario=f1-constructors-yas-long&seed=1`).
6. GT3 long s1, 17:59–19:30, laps 12–13: Fontaine undercuts Hughes, Hughes covers
   (`?scenario=gt3-laguna-seca-long&seed=1`). GT3 undercuts never got ahead in 6 seeds.
7. GT3 long s1, 25:03, lap 17: Bianchi's slow stop, 20.8 s stationary.
8. Racecraft checks (3-lap test races, `tests/racecraft-rules.test.ts`): Yas s1 0:15.8 Nakamura
   squeezes Jovanovic wide, Yas s4 0:17.6 Hughes squeezes Petrov, Monza s2 0:26.2 Quinn squeezes
   Garcia (all lap 1, the squeezer mostly on the colder, harder compound), and Monza s1 3:03
   Kowalski on Nakamura at T1 (rule 2). Squeezed off: 4 against a limit of 1; rule 2: 1 against
   0.45. With strategy off both pass; with equal-grip compounds other moments fail instead.

## Phase F2: what landed (2026-11-30)

A street track built beside phase G in its own branch (merged into main after G, 2026-12-06): the **Epic Hyperway** (the user's name), a loop
of Hubble Road, Milky Way, Epic Lane and Northern Lights Road in Verona, Wisconsin. Also the app's
name, **Track Monster** (the user's; the code still says racing-sim).

- **Data**: `tracks/osm/verona.json`, one Overpass query the user approved (`way["highway"]` with
  those four names in a box round the loop, `out body geom`). © OpenStreetMap contributors.
- **Routing** (`routeLoop` in `scripts/osm-track.ts`, config `route`): city streets are many
  ways sharing nodes, so it follows the named roads node to node in the given order, obeying
  `oneway` (Dijkstra over node and road). Anticlockwise (the user's order; better racing: a 1.1 km
  straight into T1 and 650 m of sweepers into T5) only routes with a link across Northern Lights'
  median at Hubble, which the map doesn't draw (`junctionGap`, 30 m) or with Northern Lights
  merged.
- **Two maps** (the user dropped the idealised one: merged, the real road is as wide):
  - `verona`, "Epic Hyperway", 5,774 m, 11 m: Northern Lights' carriageways and the island taken
    as one road (`merge`: the loop runs on the middle where the other carriageway is within 30 m;
    it keeps one carriageway at T2's S-bend and near T4, 38–46 m apart); junctions rounded to
    R 10 m (`minRadius`: OSM draws two centrelines meeting at a point); the width is the lap's mean
    from lanes (3.6 m a lane, 1.5 m a bike lane; no width tags): 7.2 m streets, 15–28 m merged;
    an invented pit lane (`pitLane`, flagged in the file) outside the Epic straight, 614 m.
  - `verona-strict`, "Epic Hyperway (road limits)", 5,788 m, 3.6 m (the narrowest lane: one
    width per track, so the narrowest everywhere), each road's own carriageway (Northern Lights
    northbound), no pit lane. Hotlap only (`civilian-epic-hyperway-hotlap`: a Camry-like car).
- **Turns** (invented numbering, the user's names): T1 Northern Lights, T2 The Split, T3 Staff
  Park B, T4 Jabberwocky, T5 Hubble, T6 Baby Corkscrew, T7 Overflow, T9 Hubble Bend, T10 Abyss,
  T11 Deep Space, T12 UGM, T13 Milky Way, T15 Barn, T18 Epic. Kinks the race also counts take
  the turn before them and a letter (T18A); at 3.6 m there are 12 of them.
- **Examples** (the user's cleanup): out of the list are the drawn circuit, the drying track,
  both multi-class and F1-spec Silverstone, GT3 Laguna rolling, the lab field and the 40-lap
  Monza; all kept as fixtures. New: `mx5-epic-hyperway`, `gt3-epic-hyperway`, the hotlap. The
  viewer opens on F1 constructors at Silverstone.
- **Viewer**: ⚙ → "Speeds in mph" (remembered; `src/view/units.ts`); fuel shown in laps left
  (minutes over the class's reference race lap; minutes in the tooltip).
- **Measured** (16 seeds; new tracks, no baseline): MX-5 (20 cars, 4 laps) best laps ~2:27–2:29,
  passes 19.9, contacts 1.6, spins 1.5, DNFs 0.3, chaos 0.22, in a train 63% of the time; GT3
  (16, rolling, 5 laps) ~2:03, passes 8.4, contacts 0.9, DNFs 0, chaos 0.15. Against MX-5 Laguna
  (92 passes, 13.6 contacts at 30 cars, 6 laps) it's clean and processional: 11 m is wide, and the
  junctions are single-file. Hotlap: civilian ~3:06, MX-5 ~2:33 at 3.6 m.
- **Checks**: `tests/maps.test.ts` (both maps: length, closed, corners named, stored = built; the
  route in the user's order and anticlockwise, every one-way way driven its way at the road
  limits, no anticlockwise loop without the median link, merged width, narrowest width, junction
  radii over 10 m). Maps may have no pit lane (`trackFromMap`).
- **Open**: width per point (phase J, the user: don't waste Yas's outline or these lanes); the
  merged Northern Lights centre cuts its bends ~0.4%; GT3 is processional here.

## Roster styles (with tyres)

Unchanged from D (`roster.ts`); still provisional. Their tyre cost, measured: tread used against
a neutral style (all dials 0.5), the same average driver alone in an F1 car for 6 laps on the
generated test track. Roughly, a set that lasts 60 minutes at 0% lasts 60/(1 + cost).

- Hardest on tyres: Walsh +14%, Ruiz +12%, Quinn +12%, Hughes +10%, Tanaka +10%, Ueda +9%,
  Abreu, Ito +7%, Fontaine +7% (Walsh's set is done by ~53 minutes).
- Middle (−3% to +4%): Dlamini +4%, Xu, Chen, Nakamura, Olsen, Murphy, Schmidt, Kowalski, Yilmaz,
  Laurent, Vargas, Garcia, Zhou, Jovanovic, Eriksen, Moreau, Weber −3%.
- Easiest: Petrov −8%, Bianchi −5%, Alvarez −4%, Reyes −4% (Petrov's set lasts ~65 minutes).

Their lap-time gain from the style over those 6 laps is within ±0.13 s on that track (late and
aggressive is not quicker there, and the hardest on tyres were the slowest by up to 0.13 s), so
for now the styles cost tyres without buying much. Phase G's tyre management uses them as they
are (the user: roster styles stand).

## Racecraft rules (agreed with the user, F1 style)

1. An attacker carries the most speed it can and never gives up its tow while pulling out.
2. Overlap at turn-in decides who gets the corner. Overlap only counts if the defender had
   time to see it.
3. The defender gets one move before braking. No moving back, no moving under braking. This
   binds any car with an attacker pulled out beside it, including one that is itself diving on
   the car ahead (phase B). Following the racing line is not a move,
   except toward a car alongside on that side (phase C, from the user's Monza seed 5 rulings): then
   it is, and the car holds its place across the road. First into a gap owns it; a car taking the
   open side is racing fair.
4. The attacker is only entitled to the other side. Braking early can be right, to set up the
   exit or keep the tow.
5. Cars behind a battle expect early, uneven braking and use the whole width of the road.
6. Exit room (phase B, from the user's Monza rulings): a car level at the apex (its centre no
   more than `ROOM_LEVEL` behind) is owed room to the end of the exit. A car further back
   isn't: if it runs out of road, that's its own off (Monza T9: Fontaine ahead the whole way,
   Bianchi not entitled). Squeeze contacts carry `blame` on the event accordingly.
7. Corner capacity (phase B): a slow corner or chicane takes two cars side by side, a faster
   one up to three (`cornerRoom`). Don't start, or keep, a move that would make one too many
   (Monza T4/T5 with four cars contesting it: the attacks never made sense when the outside was
   open). Multi-car corners are where the two-car rules break down; the user judges these by
   who is really wheel to wheel with whom.
8. Three wide (phase D, from the plan's room rules): the middle car of three holds its line under
   braking. Checked from the log (`tests/racecraft-rules.test.ts`).
9. Lines and choices (phase D, from the user's rulings): the outside of a corner is the inside of
   the next one if it turns the other way soon after (the switchback, Monza T9/T10); an attacker
   doesn't copy a leader's off-line approach just to keep a tow near a braking zone. No hard
   braking on a straight with nothing to brake for (Eriksen in a tow at Yas seed 2).

The rules exist for safety and feasibility. Three wide is the same rule as two wide: is there
room for it? Within the rules, choices are a mixed strategy (phase B), not one fixed move. Check
changes against these rules, and bring up cases they don't settle instead of tuning around them.

Same rules as before: follow the plan's design rules; run `npm test` and `npm run typecheck`;
run `npm run dev` while working (launch config `racing-sim-dev` in `.claude/launch.json`) and
stop it when idle (design rule 8), add visible output and verify it in the browser at **1x**;
commit as "racing-sim: ..." and don't push unless asked. If a check looks wrong, stop, explain
and propose a change rather than loosening it.

npm: the default registry may be unreachable on some machines (Artifactory on the old Mac).
Install with `npm ci --registry=https://registry.npmjs.org/ --replace-registry-host=always --no-audit`.

## Where things are today

- **Physics** (`src/core/physics/model.ts`): one model for planner and integrator (rule 1). Grip
  is `g·(grip + downforce·v²)`. `CAR_PRESETS` holds the quick configurations; scenario cars
  take `preset` and override any field.
- **Racing line** (`src/core/track/line.ts`): minimum curvature, coarse to fine; since phase D
  races use the fastest line per car class (`src/core/track/fastline.ts`, `fastLanes`). Lanes
  (`src/core/race/lanes.ts`) are the line shifted sideways, eased off the road edge.
- **Racecraft** (`src/core/agents/racecraft.ts`): attack (plans `inside` / `outside` / `dummy`),
  dive for the inside (`DIVE_FROM`), defend (covers `inside` / `mirror` / `line`, early or late),
  rival memory, corner capacity, exit room, slipstream (`WAKE_RANGE` or `WAKE_TIME` back) and
  dirty air (`DIRTY_RANGE`). Decisions are logged in `Race.decisions`.
- **Drivers**: the fixed roster (`src/core/agents/roster.ts`), 30 drivers named A–Z by overall ability (M and N mid-pack; A, M, R and W have two);
  a test keeps the order. Scenarios use speed / consistency / risk (`driverFromRatings`).
  `pace` is the limit (qualifying); races run at `racePace` (a margin set by consistency) via
  `Race.paceOf`. Qualifying grids run each car's session (`src/core/race/qualifying.ts`).
- **Scenarios** (`src/core/scenario/`): strict validation; PNG tracks take `reverse` and
  `start` (metres along the trace to the start line); map tracks (`{ type: 'map', name }`, phase F)
  are Monza, Yas, Laguna and Silverstone from OpenStreetMap, plus the Epic Hyperway (`verona`,
  `verona-strict`, F2) (`src/core/track/maps/`, built by `scripts/osm-track.ts` from
  `tracks/osm/`). Examples shown in the viewer live in `scenarios/` and can change freely; the
  checks use their own copies in `tests/fixtures/scenarios/`, and examples taken out of the list
  stay there as fixtures (`RETIRED` in `tests/examples/examples.ts`: they hold the drawn and
  generated tracks and the spin, retire and grip events). Track images: `tests/fixtures/*.png` (Laguna and the
  Nordschleife are cleaned-up, upscaled versions of the originals).
- **Pit stops and strategy** (phase G): the pit lane (`src/core/race/pit.ts`), the team's planner,
  push levels and stop times (`src/core/race/strategy.ts`), compounds (`COMPOUNDS` in `tyres.ts`);
  the race side (calls, the driver's push, the lane) is in `Race` (`decide`, `drive`, `pitStep`).
  Logs: `Race.pitStops`, `Race.stratLog` (each plan and why), `planLog` (push). Pit cars have s < 0
  in the frames. `scripts/push-levels.ts` re-measures `PUSH` after a tyre or pace change.
- **Viewer** (`src/view/`): reads only logs (`RaceAt` in `at.ts`); stats, tower, minimap and
  the result panel are DOM-free modules (`stats.ts`, `tower.ts`, `minimap.ts`, `summary.ts`).
- **Batch runs** (`src/core/race/batch.ts`, CLI `batch`): one track and lane set, many seeds;
  `runBatch` / `summarize` work in Node and the browser. Use it to tune instead of single races.
  A generated field draws its drivers per seed, so per-driver figures cover only the races each
  driver was in (`DriverSummary.races`); baselines hold per-race numbers and pair by seed.
- **Speed** (speed pass, 2026-11-29; numbers in its commit). `npm run sim` runs an esbuild
  bundle of the CLI (not tsx), and `batch` spreads seeds over worker threads (`--jobs N`, default
  one per core but one; `src/cli/parallel.ts`). Lane plans solve each lane on first use. Solved
  racing lines are kept on disk between processes (`src/cli/line-store.ts`, plugged into core by
  `useLineStore`; `RACING_SIM_LINE_STORE=off` turns it off). Multi-seed test checks go in files
  of their own (`examples-1..4`, `incident-rates-*`): vitest runs files side by side, not the
  tests in a file. For a change meant to be speed only, record `npx tsx scripts/fingerprint.ts
  --save <file>` before and `--check <file>` after: every race must hash the same.

## Determinism (Node and the browser run the same race)

- The race is chaotic, so one bit anywhere becomes a different race. Engines round `Math.exp`,
  `log`, `sin`, `cos` (and `atan2`, `pow`, `**`) differently in the last bit: Node 24 and Chrome
  disagreed, so until 2026-11-23 the viewer showed a different race from the CLI, the tests and
  the batch baselines for the same scenario and seed. Core code now uses `src/core/fmath.ts`
  (fdlibm ports, only + − × ÷), and `tests/determinism.test.ts` fails on any engine-rounded Math
  call or `**` in `src/core`. `sqrt`, `floor` and the like are exact and fine; `hypot` is not (Safari and V8 differ), so core uses `fmath.hypot`, a bit-exact port of V8's.
- To check parity: `tools/parity/` runs a scenario the way the viewer does and prints its events,
  setup hashes or per-tick state (instructions at the top of the page). Run it in headless Chrome
  and diff against the same run in Node (`tools/parity/dump.js` has the shared dump functions).
  The 30-lap F1 Yas race matched event for event when this landed.

## Known soft spots

- A 6%-faster car sometimes spins after contact on a late dive instead of passing.
- Rule 1 at Monza (phase B): an attacker sometimes pulls out to a side the defender's line then
  closes (on a curving straight), finds no room and gives the move up, lifting beside the
  defender. Pinned at 15% of cases in `tests/racecraft-rules.test.ts` (`towShare`); since phase C
  it measures 1 of 57, well under the pin.
- Overtaking: late lunges are rare and capped. (The corner-exit lane bug, a car alongside edged
  out and lifting, was fixed 2026-11-23.) Causes and
  fixes in `docs/PLAN.md` → "Overtaking bugs".
- Many Phase 4 checks use 4–8 seeds and sit near their thresholds. Use the batch runner
  (`npm run sim -- batch <scenario> --runs N`) or more seeds before reading a change into them.
  The traffic-rule checks run with the standard car, which has no downforce, so they don't
  exercise dirty air by downforce; `tests/dirty-air.test.ts` does.
