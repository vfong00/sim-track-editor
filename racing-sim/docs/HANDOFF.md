# Handoff: next session

Work on `main` in `racing-sim/` (the old `racing-sim` branch is merged and gone). Fetch first:
the user works from two computers. Phases 0–7 are done (7 as a CLI), plus the work since Phase 6
and sprint phases A–H. What landed for each is in git history (the docs at c0417b2 have A–D in
full: `git show c0417b2:racing-sim/docs/HANDOFF.md`; E, F and G in the commits that ended them);
H's and F2's are below.
`docs/PLAN.md` → **Feature map** lists what is next.

**Phase H (rain) is built; next phase I**, marshalling. Phases A–K are in `docs/PLAN.md` → Feature map → "Next: the racing sprint".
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

> Racing sprint, phase I (marshalling). Read `racing-sim/docs/HANDOFF.md` (sprint loop, "Phase H:
> what landed" and its watch list) and phase I in the sprint section of `racing-sim/docs/PLAN.md`
> (and "Marshalling, flags and penalties" further down).
>
> Goal: flags and stewards. Local yellows at an incident (no passing, slower through it, double
> yellow for a car on the road), the virtual safety car, the safety car called by what happened
> rather than by the scenario, and the red flag (stop, restart from the grid order); penalties
> judged from the blame already recorded (collisions, squeezes, track limits, unsafe rejoins and
> G's unsafe releases), 5 or 10 s at the flag, and a stewards' room in the result panel. Debris from
> contacts that can puncture (E2) until cleared under a yellow. H capped rain at "heavy, still
> raceable" until red flags: decide with the user whether a red flag lifts that cap.
>
> Open with one message (sprint loop step 1) and wait for the user's go: what H left open (below),
> the design, how it's measured (`batch` against `baselines/phase-h/`), and the questions. Start the
> viewer (`racing-sim-dev`) when posting moments, link them as `?scenario=<name>&seed=N`, and stop it
> once the user says go.
>
> Left open from H: one racecraft rule check still failing (rear-ending a braking car in a queue,
> watch list 9); the racecraft fix moved dry races (pinches down, swap-backs up: watch list 6–8);
> wet races run 2–3× slower; G's softs overheat in the dry at Silverstone; GT3 undercuts never
> work. Done: flags and penalties in a few scenarios, tests, `batch`, a watch list, the full
> suite, J's kickoff.

## Phase H: what landed (2026-12-06)

Rain: water on the road that varies across it and along the lap, wet and intermediate tyres, the
teams' crossover calls on G's pit lanes, aquaplaning and spray. A scenario turns it on with
`weather` (rain by lap or minute, 0–1, optional starting water in mm); a race without it never
builds any of it, and the dry fingerprints are unchanged by the weather code. The user's rulings
are in the sprint section of `docs/PLAN.md` (phase H).

- **Water** (`Water` in `src/core/race/weather.ts`): a grid of 0.5 m cells across the road per
  node. Rain adds 0.008 mm/s at strength 1; a film drains slowly (`drain` 1/1200 s), deeper water
  runs off faster (times depth²), the last film evaporates once it stops; a few slow-draining
  puddles per track, seeded from the track (by an edge, now and then right across). Each tyre
  passing pushes 1.5% of a cell's water off (`clear`), so a dry line forms in the two tyre tracks
  where the cars run. Heavy rain reaches standing water on the line in about 5 minutes and settles
  at 2.8 mm; once it stops the line dries in about 10–17 minutes of racing (Silverstone wet: 10;
  GT3 Laguna drying: 17), and off the line is still 0.4–0.6 mm when the line is dry enough for
  slicks.
- **Grip across the road**: each surface cell's grip comes from its kind (asphalt, the rubbered
  line ±1.2 m round the geometric line, paint, kerbs), the water on it and the tyre family
  (`WET_GRIP`, `cellGrip`): wet rubber 0.9×, wet paint 0.6×, wet kerbs 0.62× on top of their dry
  grip. Wet surfaces per tyre family are rebuilt every 15 s (`refreshWet`); each car's lanes are
  the lane set on its family's surface (`wetLanes`), so the plans see the grip where they go.
- **Lines**: four line levels by the water the field feels (dry, damp, wet, standing water;
  `LEVELS`, with hysteresis: a level drops only once the lower line has dried too). The damp,
  wet and soaked lines are the fast line solved on a reference wet surface for that level and
  family (`wetLine`, kept on disk with the dry ones). "The water the field feels" is the median
  over running cars of each car's water under its tyres, smoothed over 40 s (`wetFeel`): measured
  on the geometric line it read 0.6 mm where the cars on the drying band drove on 0.15.
- **Tyres** (`COMPOUNDS`): inter (window 55–85 °C, half a hard's life) and wet (40–72 °C, 0.45);
  `WET_GRIP` gives slicks the dry and the barely damp, inters 0.05–0.7 mm, wets above. Water cools
  tyres (`TYRE.wetCool`), and tyre work scales with the surface grip, so wets don't overheat in
  the rain and do on a drying line. The two-compound rule is off once a car uses a rain tyre.
- **Team calls**: the planner takes a weather cost per compound per lap (`weatherCost`), from the
  forecast of the line's water (`lineForecast`: the scenario's rain and the field clearing the line)
  and the grip each tyre gives at that water and its settled temperature (`lineGrip`). Each team
  misjudges it a little and lags by risk (`CarStrategy.wx`: risk-takers call early, cautious ones
  later); undercut and cover calls are off while the line is wet. Stops read "slicks: the line is
  drying", "inters: …". Silverstone wet: the bold teams stop on lap 7, most at the end of lap 8,
  about a lap after slicks matched wets; GT3 Laguna drying: stops spread over laps 6–10, some
  starting on wets, most on inters.
- **Start**: heavy rain at the start (0.7 or more, `WET_START` in `build.ts`) makes the start rolling,
  behind the safety car for 2 laps. Rolling-start cars took their speed from the dry plan and slid
  off in the last corner: fixed (the wet plan's speed where they are).
- **Aquaplaning** (`aquaplane`): above 55 m/s through water deeper than the tyre clears (slick 0.8,
  inter 2, wet 3.5 mm), grip falls to as little as 45%. A driver who aquaplanes somewhere lifts
  there on later laps while it stays deep (`liftForPuddle`): before that every car aquaplaned at
  Silverstone T14 on every lap.
- **Spray** (`SPRAY`, `sprayFrom`, used in `raceCraft`): behind a car on a wet road, by its water and
  speed, thinning back to 70 m and to the side: a margin off the follower's speed (`pace`
  0.009: measured 0.4–0.5 s a lap within a second behind in heavy rain), mistakes ×(1 + 2.2 ×
  spray) (about double), and fewer attacks (it can't see). No new random draws.
- **G's lap-1 racecraft checks** (the user's call: a racecraft fix, not the limits): the squeezes
  came from a car keeping its offset from a line that sweeps across the road, carried into the
  car alongside. Rule 3's hold now also counts a car about to be alongside (`HOLD_AHEAD`), and a
  car whose line would carry it toward a car alongside (or about to be) holds its place across the
  road, with a feed-forward of the line's sweep (`Controls.deltaRate`: the lateral controller
  couldn't follow it otherwise). Squeezed off: 9 → 0 at 16 seeds; rule 5 6 → 1; rule 3 1 → 0;
  rear-ends on a braking car 10 → 6; corner capacity 5 → 7, rule 2 1 → 2.
- **Viewer** (`src/view/weather.ts`): the water on the road, darker and bluer the deeper (the
  drying line shows as a dark band with wet edges); spray behind the cars (with effects on); I and
  W chips (green, blue); a Weather row in the follow panel (rain, water under the car, on the
  line); weather and aquaplane events in the feed and timeline. Checked by eye in the preview at
  Silverstone wet, laps 1–10.
- **Scenarios**: `f1-constructors-silverstone-wet` (14 laps: steady rain, easing on lap 4, stopping
  on lap 5), `f1-constructors-yas-long-rain` (35 laps, rain laps 12–21), `gt3-laguna-seca-drying` (20
  laps, light rain for 6 minutes), `mx5-cup-laguna-seca-wet` (heavy rain all race, safety-car
  start). The first and last are in the fingerprint set, which now also hashes the weather logs.
- **Batch** (dry, 16 seeds against `baselines/phase-g/`; the long races 6): the weather code changes
  nothing dry; the racecraft fix does. Lap-1 pinches −54% to −76% (Yas −29%, Yas long flat), contacts
  −24% to −46% (safety-car Yas +33%), swap-backs +25% to +80%, passes +7% to +32% (Monza +32%,
  Yas +25%), GT3 Laguna lead changes 0.1 → 0.9 a race, MX-5 DNFs 0.50 → 0.94 (± 0.27). Saved to
  `baselines/phase-h/` with the wet scenarios (8 seeds; Yas long rain 4): per race, Silverstone wet 57.6 passes, 4.0 contacts, 1.0 spins; MX-5 heavy rain 180 passes, 11.1
  spins, 29 incidents (in about four green laps: watch list 5); GT3 drying 56.4 passes, 5.0 spins;
  Yas long rain 87.3 passes, 14.0 contacts, 5.3 spins.
- **Tools**: `scripts/wet-report.ts <scenario> [seed] [weather JSON] [laps]` prints a wet race's story
  (water and rain every minute, line levels, stops and why, lap times by compound).
- **Checks**: `tests/weather.test.ts` (tyres in the wet, aquaplaning, spray, the soak time, a drying
  race: the line dries in 7–17 minutes and off it stays wet, wet laps slower, stops for slicks
  after the rain on several laps, line levels logged, determinism; the wet start; the schema).
  The schema now also rejects a rain point with neither a lap nor a minute.
- **Open**: one racecraft check still fails at its 4 default seeds (rear-ending a braking car:
  watch list 9); wet races run 2–3× slower (the wet surfaces and re-plans every 15 s; Silverstone
  wet's 14 laps take ~55 s); no inters at Silverstone wet (wets straight to slicks: one stop beats
  two); slicks' out-laps on a damp track with no blankets cost GT3 20–30 s; everyone's first time
  through a puddle is an aquaplane; G's softs and mediums overheat (100–107 °C) at Silverstone in
  the dry too; in a crossover a car on slicks and one on wets differ by more than CLASS_GAP, so
  G's multiclass rule treats them as different classes (the slower holds its line, no defence).

### Watch list (end of H)

Race clock, seed 1. Open with `?scenario=<name>&seed=1`.

1. Silverstone wet (`f1-constructors-silverstone-wet`), 1:29–1:40, lap 1: the whole field
   aquaplanes at T14, one after another (everyone's first time through the puddle; from lap 2 they
   lift there). Is a first-lap surprise for all twenty right, or should a driver lift seeing the car
   ahead go?
2. Silverstone wet, 0:00–7:35: steady rain, then easing; spray behind every car (effects on), and
   the water shading: the line drying from lap 5 as a dark band with wet edges.
3. Silverstone wet, 12:04–12:27, laps 7–8: Fontaine, Ito, Hughes and Olsen gamble on slicks a lap
   early; the leaders stop at 13:33–13:44, the rest 14:01–14:22. Did the gamble pay? (Fontaine P6.)
4. GT3 drying (`gt3-laguna-seca-drying`), 10:36–15:36, laps 7–10: stops spread over four laps;
   Walsh first from P16, Bianchi and Weber last from P1 and P2. Watch a slick out-lap on the damp
   track (GT3s have no blankets: 20–30 s lost).
5. MX-5 heavy rain (`mx5-cup-laguna-seca-wet`), 0:00–5:19: the safety-car start, two laps, the
   restart; then 6:49–6:55, lap 3: five spins at T8 (the Corkscrew) in six seconds. Too many? The
   batch has 11 spins and 180 passes a race in about four green laps.
6. Yas long rain (`f1-constructors-yas-long-rain`), 16:24–18:18, laps 12–13: the field splits
   between inters and wets as the rain builds (the leader Alvarez takes wets), then from 35:01,
   laps 23–25, back to slicks. 11 aquaplanes a race here.
7. Monza (`f1-constructors-monza`) s2, 0:14–5:57, laps 1–5: Abreu and Alvarez swap the lead 12
   times on the straights. Swap-backs are up 80% at Monza since the racecraft fix (passes +32%):
   real tow battles or ping-pong?
8. GT3 Laguna (`gt3-laguna-seca`) and MX-5 Laguna: lap-1 pinches down ~70% and contacts down
   since the racecraft fix; GT3 lead changes 0.1 → 0.9 a race, MX-5 DNFs 0.50 → 0.94. Watch lap 1
   at any seed: does holding a place across the road look right through T2–T3?
9. Racecraft check still failing (`tests/racecraft-rules.test.ts`, rear-ends on a braking car,
   limit 0): Yas s1 2:07, Murphy into Petrov in a queue at the T5 hairpin. Not a lateral move:
   G's check, not the fix. Proposal: a queue-braking fix in phase I (cars arriving at a slowing
   queue), keeping the limit at 0.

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
- **Rain** (phase H): water, rain, tyre grip in the wet, aquaplaning and spray in
  `src/core/race/weather.ts`; the race side (wet surfaces and lanes, line levels, the teams' wet
  calls, puddles drivers learn) in `Race` (`weatherStep`, `refreshWet`, `wetLanes`). Logs:
  `Race.rainLog` (rain, water on the line and the road every 15 s), `waterLog` (the water grid).
  Scenarios take `weather: { rain: [{ lap | minute, rain }], water? }`. Dry races never build any of it.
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
