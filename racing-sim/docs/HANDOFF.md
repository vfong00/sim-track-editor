# Handoff: next session

Work on `main` in `racing-sim/` (the old `racing-sim` branch is merged and gone). Fetch first:
the user works from two computers. Phases 0–7 are done (7 as a CLI), plus the work since Phase 6
and sprint phases A–I. What landed for each is in git history (the docs at c0417b2 have A–D in
full: `git show c0417b2:racing-sim/docs/HANDOFF.md`; E, F, G and H in the commits that ended them);
I's and F2's are below.
`docs/PLAN.md` → **Feature map** lists what is next.

**Phase I (marshalling) is built; next phase J**, width that varies along the lap. Phases A–K are in `docs/PLAN.md` → Feature map → "Next: the racing sprint".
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

> Racing sprint, phase J (width that varies along the lap). Read `racing-sim/docs/HANDOFF.md`
> (sprint loop, "Phase I: what landed" and its watch list) and phase J in the sprint section of
> `racing-sim/docs/PLAN.md`.
>
> Goal: a road width (or a half-width each side) per point instead of one per track, read
> everywhere the width is read now: racing-line bounds, lanes, off-track, corner room, marshal
> sectors and flags (I's edge and double-yellow tests use the half-width), the pit lane's merge,
> the viewer. Data: Yas's `area:highway` outline, the Epic Hyperway's lanes (`BuiltMap.widths`),
> Silverstone's width tags. Tracks without data must race exactly as before (fingerprint check:
> record `scripts/fingerprint.ts --save` before touching anything).
>
> Open with one message (sprint loop step 1) and wait for the user's go: what I left open (below),
> the design, how it's measured (`batch` against `baselines/phase-i/`), and the questions. Start the viewer (`racing-sim-dev`) when
> posting moments, link them as `?scenario=<name>&seed=N`, and stop it once the user says go.
>
> Left open from I: two racecraft checks fail at 4 seeds (three wide, straight braking: the
> user's call, watch list 6); DNFs up in long and wet races; hits on stopped cars in the rain;
> the VSC and the safety car 2 s apart; blue flags (after the sprint). Done: varying width on Yas,
> the Hyperway and Silverstone, unchanged fingerprints elsewhere, tests, `batch`, a watch list,
> the full suite, K's kickoff.

## Phase I: what landed (2026-12-07)

Flags, race control and the stewards. On by default (`race.flags: 'off'` replays H). The user's
rulings are in the sprint section of `docs/PLAN.md` (phase I).

- **Marshal sectors and flags** (`Marshals` in `src/core/race/marshal.ts`): sectors split halfway
  between corner apexes (150 m at least). A spin, crash, stopped car or debris shows a yellow 1.0 s
  after it happens (`FLAGS.show`). The flag binds a driver 1.0 s later, and only one who entered
  the sector at least 1 s after it went out (the user's ruling on safety-car Yas s3). Single yellow:
  0.95 of plan. Double yellow (a car on the road or at its edge): 0.72. Slowing uses 0.55 of the
  car's braking, looking 300 m into the next sector. No passing under either (see the stewards).
- **VSC** (a car out at the road edge, 3 cars spinning on the road in one sector, or 4 debris
  pieces on the road in one sector): every car at 0.62 of plan, changing speed at no more than
  4 m/s²; out for 20 s at least, with 10 s of "VSC ending". A stop under it is a cheap stop, as
  under the safety car.
- **Safety car called by race control**: a car out on the road, or 2 cars out (G's `auto` path is
  off with flags on). Scripted safety cars still run.
- **Red flag**: 3 cars out within 15 s, or rain above 1 with the road's mean water over 3 mm for
  60 s. The field crawls at 0.4 of plan for 8 s, waiting up to 40 s for the pit lane to empty. The
  stopped time isn't simulated: the weather fast-forwards (`wxOffset`, `wxT`) until it is raceable
  (rain ≤ 1, water ≤ 2.5 mm, at most 30 min). Cars are placed in grid slots in the order at the
  red, keeping their lap deficits. Restart: standing (lights), or behind the safety car when wet.
  If the leader would finish on the restart lap, the race ends at the red. The red flag lifts H's
  rain cap: `RAIN_MAX` 1.5, and above 1 needs flags on (schema).
- **Debris** (`DEBRIS`, the user's idea): contacts closing at 4 m/s or more, and barrier crashes,
  drop 1–6 pieces. Running over a piece punctures a tyre 5% of the time (E2's punctures, "from
  debris"); the piece is knocked aside or away. Marshals clear what's left 40 s later, under a
  yellow.
- **Stewards** (`Stewards` in `src/core/race/stewards.ts`): each case is decided 30 s after the
  incident, from the race log:
  - Rear-end: the car behind. Side contact: the car that moved across (by more than 0.5 m/s).
    Contact within 2 s of a rejoin: the rejoining car. Hitting a car out of the race: only if
    bound by a double yellow and too fast.
  - Scale: squeeze 5 s (the off is the squeeze). Collision 5 s, or 10 s if the other car went off,
    spun or punctured. Victim out of the race: drive-through (20 s added instead if it can't be
    served or 3 laps or fewer are left). G's unsafe release 5 s. Too fast through a binding double
    yellow (1.1 × the cap + 1 m/s for 0.5 s) 10 s.
  - Give-backs: a pass under yellow or the VSC, or a place gained off the road, must be given
    back. The owing car lifts to 0.88 of its plan. Not given back within max(30 s, a lap): 5 s
    (10 s under a double yellow). Excused when the passed car is out, pitting, punctured, or slower
    than 0.6 of its plan (of the VSC pace under the VSC) for 2 s. The 2 s came late: before it, a
    car braking for a moment behind the one lifting excused nearly every give-back. Each outcome
    is in the feed ("gives the place back", "needn't give the place back: X is too slow").
  - Track limits: off the road for under 2 s at 0.85 of plan or more, by the car's own fault, is a
    strike. Three warnings, then 5 s. Three penalties: the black flag (DSQ). A drive-through not
    served within 3 laps: the black flag too.
  - Time penalties are added at the flag: `Race.classification()` (finish time plus penalty,
    finished / running / dnf / dsq).
- **Queue braking** (H's open racecraft check, `trafficControls` in `controller.ts`): a car behind
  one braking harder than 8 m/s² below 40 m/s brakes as for a hazard. At 16 seeds: rear-ends on a
  braking car 6 → 2, and it passes at its 4 default seeds (0 of 6). A broader version made straight
  braking (51 → 78) and rule 5 (1 → 9) worse and was dropped.
- **Viewer** (`src/view/flags.ts`, `summary.ts`): yellow strips along the road edges for a yellow
  sector (two for a double, dashed all round for the VSC, red for the red flag); debris on the road;
  VSC / VSC ENDING / RED FLAG banners in the tower; a "+5 s" or DSQ tag in the tower; flag and
  stewards events in the feed and the timeline. The result panel shows the stewards'
  classification ("+5 s" by the time, DSQ) and a **Stewards** tab: each decided case with lap,
  time, driver and verdict; a click jumps the replay to 5 s before it, following the car under
  investigation. Checked in the preview at MX-5 Laguna s2 and Silverstone storm s1.
- **Scenario**: `f1-constructors-silverstone-storm` (14 laps; rain from minute 5 at 1.4, easing at
  minute 11). Seeds 1–2: red flag at 9:48, suspended 8 min, restart behind the safety car. It's in
  the fingerprint set, which now also hashes the flag log, debris and the stewards' cases.
- **Batch** (16 seeds against `baselines/phase-h/`; long races 6, wet 8). Flags are on in all of
  them, plus the queue-braking fix:
  - MX-5 Laguna: passes −23% (106 → 82), incidents −42%, spins −48%, DNFs 0.94 → 0.38, swap-backs
    −30% (give-backs and lifting under yellows).
  - MX-5 heavy rain: passes 180 → 136, incidents 29 → 20.
  - Contacts down 13–47% in most scenarios.
  - DNFs up in the long and wet races: Yas long 0.17 → 0.81 (± 0.48), Yas long rain 0 → 0.75, MX-5
    wet 0.25 → 1.0 (not looked into; watch list 7).
  - Per race, flags: yellow zones 0.3–9, double yellows 0.3–6, penalties 0.4–4 (MX-5 2.75, Monza
    2.0). VSC 0.38 and red 0.25 (MX-5 wet), safety car 1.3 (MX-5 wet). Track-limit warnings only at
    MX-5 (0.38). Black flags 0.06 (Yas long). Hits on a stopped or spinning car: MX-5 wet 3.9, GT3
    drying 2.5, else ≤ 1.
  - Saved to `baselines/phase-i/` (16 seeds each), plus the storm scenario (8 seeds).
- **Checks**: `tests/marshalling.test.ts` [slow]: a red flag and the restart order with a standing
  start; a yellow for a crash; a drive-through with no stationary time; three penalties → black
  flag → DSQ; the classification adds penalties and orders by time; every case decided;
  determinism with flags on; the schema (flags enum, rain above 1 needs flags on). Tests that check
  other things run with flags off: racecraft rules, the weather drying race, G's `auto` safety car.
  `view-summary` follows the stewards' classification.
- **Open**:
  - Two racecraft checks fail at their 4 default seeds (with flags off):
    - Three wide, the middle car moves: 1 of 1, limit 0. Monza s1 2:55.8, Bianchi between Alvarez
      and Abreu. At 16 seeds it was already 3 of 6 in H; 5 of 6 now.
    - Straight braking: 18 against a limit of 16. At 16 seeds unchanged (51 → 52).
    - Both are limits agreed with the user: their call (watch list 6).
  - Blue flags not built (the user's Q6: first after the sprint).
  - The VSC and the safety car can come 2 s apart (Silverstone wet s2 17:19).
  - Passes during the red-flag crawl are logged as passes (the restart order undoes them).
  - Stewards don't judge the rear-ends and side touches of the racecraft itself beyond the blame
    rules above (no avoiding-action call).

### Watch list (end of I)

Open with `?scenario=<name>&seed=N`. Open the result panel (r) at the end for the Stewards tab:
a row jumps to 5 s before the incident.

1. Silverstone storm (`f1-constructors-silverstone-storm`) s1, 9:30–10:15: rain at 1.4, the red
   flag at 9:48 (standing water), the crawl, then the restart behind the safety car "(suspended 8
   min)". Kowalski and Garcia pass during the crawl (9:54): harmless (the restart takes the order
   at the red), but should the crawl allow it at all?
2. Silverstone wet (`f1-constructors-silverstone-wet`) s2, 17:15–22:00: the VSC for debris, then
   the safety car 2 s later (2 cars out); Murphy 10 s for not slowing for the double yellow. Should
   race control go straight to the safety car?
3. MX-5 Laguna (`mx5-cup-laguna-seca`) s2, the Stewards tab: Walsh 10 s twice (0:43 into Tanaka,
   1:58 into Zhou), Eriksen 5 s for forcing Garcia off (0:59), two "light touch, no further action"
   calls. Fair verdicts?
4. MX-5 Laguna s1, 1:20–1:43: Ruiz passes Ueda under yellow and gives the place back 23 s later.
   Also 1:32 Laurent and 1:46 Vargas, 5 s each for forcing a car off.
5. Monza (`f1-constructors-monza`) s1, 10:14 and 11:32: Abreu 5 s twice for forcing Alvarez off
   in the lead battle. Squeezes or hard racing?
6. Racecraft checks, the user's call (`tests/racecraft-rules.test.ts`): three wide, the middle car
   moves at Monza s1 2:55.8 (Bianchi between Alvarez and Abreu; limit 0, 3 of 6 at 16 seeds already
   in H), and straight braking 18 against 16 at 4 seeds (16 seeds unchanged). Keep the limits and
   fix, or re-pin?
7. Hits on a stopped or spinning car: MX-5 heavy rain (`mx5-cup-laguna-seca-wet`) 3.9 a race, GT3
   drying 2.5. Watch any seed's yellows in the rain: do double yellows slow the cars enough? And
   DNFs are up in the long and wet races (Yas long 0.81, Yas long rain 0.75, MX-5 wet 1.0).
8. Any race, effects on: yellow strips, debris on the road after a contact, the +5 s tags in the
   tower. Readable at 1x?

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
- **Marshalling** (phase I): flags, the VSC, race control's safety car, the red flag and debris in
  `src/core/race/marshal.ts` (`Marshals`); the stewards (cases, give-backs, track limits, black
  flags) in `src/core/race/stewards.ts`. The race side: per-car flag limits and give-back lifts in
  `Race.step`, `redRestart`, drive-throughs in the pit code, `classification()`. Logs:
  `Marshals.log` (each sector's level and the mode over time), `debris`, `Stewards.cases`.
  Scenarios: `race.flags` ('on' by default). The viewer side is `src/view/flags.ts`.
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
