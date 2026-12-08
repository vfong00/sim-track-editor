# Handoff: next session

Work on `main` in `racing-sim/` (the old `racing-sim` branch is merged and gone). Fetch first:
the user works from two computers. Phases 0–7 are done (7 as a CLI), plus the work since Phase 6
and sprint phases A–J. What landed for each is in git history (the docs at c0417b2 have A–D in
full: `git show c0417b2:racing-sim/docs/HANDOFF.md`; E, F, G, H and I in the commits that ended
them); J's and F2's are below.
`docs/PLAN.md` → **Feature map** lists what is next.

**Phase J (width along the lap) is built; next phase K**, the auto-director and a first playable mode, the sprint's last. Phases A–K are in `docs/PLAN.md` → Feature map → "Next: the racing sprint".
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
5. **Tests, full suite once**, re-save the baselines, then one commit for the phase, without
   waiting to be asked (the user, 2026-12-07; never push). The user catches up on watch lists
   later: don't block on them. Tests come in three kinds:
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

> Racing sprint, phase K (auto-director and a first playable mode), the sprint's last. Read
> `racing-sim/docs/HANDOFF.md` (sprint loop, "Phase J: what landed" and its watch list) and phase K
> in the sprint section of `racing-sim/docs/PLAN.md` (and "Auto-director camera" further down it).
>
> Goal: a Director camera mode next to Overview / Follow / Battle (`src/view/main.ts`, `camMode`)
> that follows the closest live battle and cuts to incidents as they happen, read only from the
> race logs (`RaceAt`, events, `Marshals.log`, `Stewards.cases`); and "You be the steward": the
> director takes you to each stewards' case, you make the call, and it shows how close you were
> to the stewards' verdict (I's Stewards tab in `src/view/summary.ts` already jumps to each case).
> K is viewer work: races must not change (fingerprint check: record `scripts/fingerprint.ts
> --save` first; `batch` against `baselines/phase-j/` should match exactly).
>
> Open with one message (sprint loop step 1) and wait for the user's go: what J left open (below),
> the design, how it's checked in the preview at 1x, and the questions (what makes a battle worth
> a cut, how long to hold a shot, how the steward's score works). Start the viewer
> (`racing-sim-dev`) when posting moments, link them as `?scenario=<name>&seed=N`, and stop it
> once the user says go.
>
> Left open from J and before: Yas's outline pinches (~9 m before T3 and before T16) unconfirmed;
> Yas rain races changed most (DNFs 0.75 → 1.3); two checks fail (three wide, the user's call
> since I; the MX-5 Laguna wet example, which ends at a red flag: fix the check); blue flags
> (after the sprint). Done: the director
> mode, the steward game, tests for their pure parts, a watch list, the full suite, the sprint's
> wrap-up in HANDOFF/PLAN.

## Phase J: what landed (2026-12-07)

The road's width along the lap, where the maps have data. The user's calls on the opening are in
the sprint section of `docs/PLAN.md` (phase J).

- **Data** (`scripts/osm-track.ts`, `MapConfig.edges`; stored as `edges` in the map JSON, left and
  right half-widths per point, interleaved):
  - **Yas** from its `area:highway` outline (relation 18145580, `tracks/osm/yas-area.json`): each
    point's normals cast onto the outline, capped at 11 m a side where it opens into run-off or
    another layout, a running median over ±10 m, then split into a width (a lower envelope that
    grows by at most 0.1 m a metre, `EDGE_TAPER` a side) and the road's middle (a running mean over
    ±15 m: the OSM centreline sits up to 3 m off the outline's middle, so the sides differ by
    metres). The OSM centreline is kept (the user's call: moving it would move the corners and the
    pit lane). Median 13.3 m (10–90% 11.4–14.6), ~16.5 at T5, ~16.8 at T9, 11–13 through T12–T14,
    and two pinches of ~9 m: before T3 (700 m) and before T16 (5,000 m), on the watch list.
    A taper on each side alone (first try) brought Yas T5's inside edge in 2.4 m through the apex,
    and the OSM centreline's wander made every side "narrow" at 1 m in 50 m (median 12.1 m).
  - **The Epic Hyperway** (both maps) from the streets' lanes (`roadWidth`, merged across Northern
    Lights' carriageways on `verona`), half each side, the same envelope. `verona`: median 7.2 m,
    10–90% 6.9–15.4, 3.6 m where the loop keeps Northern Lights' one-lane carriageway, up to 22 m
    merged. `verona-strict` (the user's call): each carriageway's own width, 3.6 m on Northern
    Lights northbound, 7.2 m on most of the rest (it was 3.6 m everywhere); its nominal width is
    now 7.2 m. New lettered kinks the line finds on the real widths: T2A, T3A, T10A, T10B, T18A on
    `verona` (the old T18A/B are T18B/C), T6A on `verona-strict` (the old T6A–C are T6B–D).
  - **Silverstone**: no variation. Its width tags are 15 m on all three tagged ways, and the
    Overpass query for an outline (approved by the user, 2026-12-07) found only footways and a
    geoglyph. It stays at 15 m. Monza and Laguna have no data either.
  - A scenario that gives a width on a map makes it one width again (`trackFromMap`,
    `normalizeTrack`'s `real`).
- **Track** (`src/core/track/track.ts`): `halfL` / `halfR` per sample, `varies`, `maxL` / `maxR`,
  `half(s, side)`, `halfAt(i, side)`, `widthAt(s)`, `offEdge(s, d, margin)`, `gridOff` /
  `gridSpan` for grids across the road. With one width every read returns exactly `width / 2`, so
  those tracks race bit for bit as before (fingerprints: 18 of 22 races identical, the 4 that differ
  are Yas; line store on and off). `tests/track-width-races.test.ts` also races Yas with edges that
  are all 6.75 m against Yas at 13.5 m: identical, dry, wet and GT3.
- **Where it's read**:
  - Lanes (`lanes.ts`): each lane clamped to the road at each point (`shiftedLane` takes per-node
    bounds); `limAt`, `wallAt`, `clampD`, `clampWall`, `within`, `limMin`, `nominal`; `hardAt`,
    `wallAt`, `offShare(track, s, d)`, `isOffRoad(track, s, d)`. `lim` / `wall` stay as the widest,
    for the lane count.
  - Racing lines: `lineBounds` and `racingLine` per node; the fast line's start held within them.
    Line-store keys take the edges only when they vary.
  - Racecraft and the controller: every road limit at the car's point; corner room by the width at
    the apex (`apexLim`).
  - **Room for a move is judged by the road ahead** (`limAhead`, `ROOM_LOOK` 200 m, up to the apex
    plus `ROOM_EXIT` 40 m): the narrowest road limit on that side between here and the corner's
    exit. Into Yas T5 cars dived for the inside edge where it was and ran out of road at the apex.
    At 16 seeds, F1 Yas without it: contacts 1.3, incidents 4.3, track-limit warnings 1.1, passes
    25.3; with it: 0.1, 2.3, 0.4, 23.8.
  - Off the road, edge holding, the barrier, collisions (`collide.ts`), parking a retired car, the
    pit lane's merge (`pit.ts`: the lane clears the edge on its side there), the pit approach and
    exit lines, the grid slots, the safety car's double-file columns (`nominal`).
  - Marshals: hazard levels, race control's car-out and spin counts, debris on the road and where
    debris lands (each side's barrier where it lands).
  - Kerbs and the surface grid (`surface.ts`), road kinds and the water grid (`weather.ts`): the
    grid spans the widest road; with a width that varies, cells off the road at their node are dead
    (no water, out of `mean()`, which the red flag reads), the paint is the road's own edge cells,
    and puddles sit at the node's own edges.
  - Viewer: the road, run-off and barrier as strokes along the road's middle grouped by width
    (`midline` in `draw.ts`: filling between the edges breaks where the run-off folds in a
    hairpin), edge lines, kerbs, sector lines, flag strips (`flags.ts`), water (`weather.ts`).
    Checked in the preview at Yas.
- **Batch** (16 seeds against `baselines/phase-i/`):
  - F1 Yas: passes 29.4 → 23.8 (−19%), contacts 2.2 → 0.1, lap-1 pinches 10.1 → 0.7 (T1 is
    14.8 m now, on its right), spins 0.7 → 0.2, penalties 0.44 → 0.06, track-limit warnings
    0 → 0.38, in a train 43% → 47%. Cleaner and more processional.
  - Yas long: passes 57.9 → 47.8, contacts 8.2 → 2.6, DNFs 0.81 → 0.19 (I's open item), pit lane
    +3 s (the lane leaves the narrower right edge sooner).
  - Yas long rain: contacts 11.9 → 5.6, incidents 7.8 → 11.3, DNFs 0.75 → 1.31, yellows 2.9 → 6.2,
    lap trend +0.22 → −0.48 s, wear spread +71% (water only on the road, puddles at its edges).
  - Safety-car Yas (GT3): passes 12.7 → 20.0, contacts 2.0 → 3.9, incidents 2.8 → 8.0, hits on
    a stopped car 0 → 0.63, chaos 0.25 → 0.41.
  - Every other scenario: the same races as phase I (no width data).
  - The Epic Hyperway (no baseline; against F2's numbers): MX-5 passes 19.9 → 39.1, contacts
    1.6 → 3.1, spins 1.5 → 2.0, DNFs 0.3 → 0.2, chaos 0.22 → 0.31, best laps ~2:27; GT3 passes
    8.4 → 15.5, contacts 0.9 → 0.7, chaos 0.15 → 0.25, best ~2:05. Less processional: the merged
    road is wide and the streets narrow. Civilian hotlap at the road limits 3:06 → 3:02.7.
  - Saved to `baselines/phase-j/` (16 seeds each), plus the two Hyperway races.
- **Checks** (rule checks that read the road edge now read it where the car is: `racecraft-rules`,
  `incident-helpers`): `tests/track-width.test.ts` (which maps have edges; one width reads exactly
  width / 2; Yas's profile; the taper and smoothness; every lane, the geometric line and the class
  line on the road at each point; off the road by the local edge on its side; a scenario width
  makes it one width); `tests/track-width-races.test.ts` [slow] (offs logged past the local edge,
  nobody beyond the local barrier, Yas and the Hyperway; the plumbing check above);
  `tests/maps.test.ts` (the road-limits map's widths).
- **Open**:
  - Yas's pinches (~9 m before T3 and before T16) and T12's right edge 3.3 m from the centreline:
    the outline's or the real road's? (watch list 2.)
  - Yas rain races changed most; not looked into beyond the numbers (watch list 5).
  - The full suite: 358 of 360. Two fail, both already failing at I's commit (11b7d81):
    - Three wide, the middle car moves (`racecraft-rules`, limit 0; the user's call, I's watch
      list 6). Straight braking, I's other failing check, passes at its 4 seeds now (Yas changed).
    - `examples-2`: MX-5 Laguna wet expects the winner to finish all 6 laps, but the race ends
      at the red flag after 4 (I's "the leader would finish on the restart lap" rule; I didn't
      report it). The check should allow a race ended at the red.
  - From I, still open: the VSC and the safety car 2 s apart; passes during the
    red-flag crawl logged as passes; blue flags (after the sprint).
  - Run-off is still 10 m everywhere (the user asked, 2026-12-07, whether there's data on it: not
    yet; Yas's outline seems to include paved run-off where it opens out, and OSM can map barriers
    and gravel). A standalone item after the sprint.

### Watch list (end of J)

Open with `?scenario=<name>&seed=N`.

1. Yas (`f1-constructors-yas`) s2, 0:17–0:22: three abreast into T1 and T2 (Laurent, Hughes,
   Kowalski) on the wider T1 (14.8 m). Does the road look the width the cars use?
2. Yas, any seed: the outline's shape. Before T3 (~0:21 into lap 1) and before T16 the road is
   ~9 m; T12's right edge sits 3.3 m from the centreline (s1 4:18.7 Reyes and 8:33.4 Nakamura run
   off there). Real, or the outline? If not real, a floor (12 m, the FIA minimum) is one line.
3. Yas s1, 0:32–0:35: Kowalski and Olsen pass Murphy into T5, the hairpin, now 16.5 m with its
   inside edge moving out on the approach. Is the hairpin raced the way it looks?
4. Epic Hyperway MX-5 (`mx5-epic-hyperway`) s1, 0:35–0:40: the pile-up at T2A (Ito squeezes
   Kowalski, Kowalski spins, Quinn crashes out) where the merged road narrows back to one
   carriageway. And GT3 (`gt3-epic-hyperway`) s3 9:17 Zhou and 10:07 Xu spin on the new kerbs.
5. Yas long rain (`f1-constructors-yas-long-rain`) s1: water only on the road, puddles at the
   real edges. DNFs went 0.75 → 1.3 and yellows doubled. Plausible?
6. Any Yas or Hyperway race at 1x: edges, kerbs, flag strips and water following the width.
   Readable?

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
- **Open**: the merged Northern Lights centre cuts its bends ~0.4%. (Width per point landed in J:
  both maps race the streets' real widths now, and GT3 is less processional.)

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
- **Marshalling** (phase I): flags, the VSC, race control's safety car, the red flag and debris in
  `src/core/race/marshal.ts` (`Marshals`); the stewards (cases, give-backs, track limits, black
  flags) in `src/core/race/stewards.ts`. The race side: per-car flag limits and give-back lifts in
  `Race.step`, `redRestart`, drive-throughs in the pit code, `classification()`. Logs:
  `Marshals.log` (each sector's level and the mode over time), `debris`, `Stewards.cases`.
  Scenarios: `race.flags` ('on' by default). The viewer side is `src/view/flags.ts`.
- **Width along the lap** (phase J): `Track.halfL` / `halfR` per sample where a map has data (Yas,
  both Hyperway maps; `edges` in the map JSON, built by `scripts/osm-track.ts`). Read through
  `track.half(s, side)`, `offEdge`, and the lane set's `limAt` / `wallAt` / `clampD` / `within` /
  `limAhead`, never `track.width / 2` (that's the nominal width only). Tracks with one width read
  exactly width / 2 everywhere and race as before.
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
