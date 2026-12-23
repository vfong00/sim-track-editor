# Handoff: next session

Work on `main` in `racing-sim/` (the old `racing-sim` branch is merged and gone). Fetch first:
the user works from two computers. Phases 0–7 are done (7 as a CLI), plus the work since Phase 6
and sprint phases A–K. What landed for each is in git history (the docs at c0417b2 have A–D in
full: `git show c0417b2:racing-sim/docs/HANDOFF.md`; E, F, G, H, I and J in the commits that
ended them); K's and F2's are below.
`docs/PLAN.md` → **Feature map** lists what is next.

**The racing sprint is done (2026-12-08): phase K, the auto-director and You be the steward, was
the last.** Next: a tuning pass over everything F to K left open (the user, 2026-12-08: not only
K), then a standalone item (below: "The sprint, wrapped up", and the kickoff prompt). Phases A–K are in `docs/PLAN.md` → Feature map → "Next: the racing sprint".
They ran in order: each one changed what the next one tuned against. Reordered 2026-11-29 (the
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
   - Since K (the user, 2026-12-08): the user may go without answering. Then build on the
     recommended answers and log each question in HANDOFF with an id (K-Q1…), the choice made and
     how sure you are, so they can rule on it later and ask "why X?" against it.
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

> Tuning pass after the racing sprint (phases A–K done, 2026-12-08): everything F through K left
> to tune or rule on, not only K. Read `racing-sim/docs/HANDOFF.md` ("The sprint, wrapped up",
> "Phase K: decisions to adjudicate", the sprint loop) and the sprint section of `docs/PLAN.md`.
>
> 1. Gather, then open with one message and wait for the go. One numbered list, by phase, of
>    what is open: each phase's watch list and "left open" from the commit that ended it (F
>    `ca6b7f5`, F2 `344a3ea`, G `9ef7321`, H `8f6b891`, I `11b7d81`, J `8511b91`, K `9ac688b`:
>    `git show <hash>:racing-sim/docs/HANDOFF.md`), K's decisions K-Q1 to K-Q5, and the two failing
>    checks (three wide; examples-2's wreck hit). Re-check each item on today's races first (later
>    phases changed them): drop what's gone, update times and seeds. Known ones: F's tight corners
>    ~30% under real speeds and the GT3 preset ~7% slow; G's GT3 undercuts that never work and short
>    races at push +1; H's wet runs 2–3× slower; I's DNFs in long and wet races, the VSC and safety
>    car 2 s apart, passes in the red-flag crawl; J's Yas pinches and Yas rain. Write it to
>    `docs/TUNING.md` with a recommendation and confidence for each (ids F-1, G-2…), start the viewer
>    (`racing-sim-dev`) and link the moments as `?scenario=<name>&seed=N`.
> 2. Tune in phase order on the user's rulings (an early change moves everything after it); where
>    they don't rule, go with the recommendation and log it. Each change: `batch` against
>    `baselines/phase-k/`, fingerprints for viewer-only ones, a watch list, the full suite, a
>    commit per group of changes (never push). Racecraft rule limits stay the user's.
> 3. Done: `docs/TUNING.md` with every item ruled, tuned or logged; new baselines; HANDOFF and
>    PLAN updated. Blue flags and the other standalone items come after this.

## Phase K: what landed (2026-12-08)

The auto-director and a first playable mode, the sprint's last phase. Viewer only: every race is the
same as phase J's (fingerprints of the 22 races identical; `batch` at 16 seeds against
`baselines/phase-j/` the same, saved again to `baselines/phase-k/`).

- **Director camera** (`src/view/director.ts`, a fourth `CamMode`, button "Director", key `d`,
  `?cam=director`). A pure plan of shots from the race logs (frames, orders, events, decisions,
  pit stops), in ticks of 0.5 s of race time. Each tick reads the logs 6 s ahead (the viewer
  computes the race that far ahead while the director is on), so a shot once planned never
  changes: rewinding shows the same shots, and the plan made while the race is computed equals
  the plan made after it (tested). Shots:
  - **Incident**: a crash (priority 100), the winner taking the flag (90), a spin (80), a contact
    something came of within 3 s (70: a spin, off, crash or puncture it caused, or an
    investigation), a puncture (60), a lead change (60). Cut 3 s before it (the caption says
    "Watch X and Y" until it happens, then the event's text), held 6 s after; a higher priority
    elsewhere takes over, the same cars extend the shot.
  - **Battle**: two neighbours in the running order within 1.0 s (gap by distance over the
    chaser's speed), scored (closeness + action) × place weight (1 / (1 + (P − 1) / 6)); action is
    attacks between the two, passes between them and side by side in the last 10 s. Held at least
    8 s, until the gap passes 1.2 s; switched for one scoring 1.5× as much before 30 s, for any better
    one after. A pair where a car takes the flag within 6 s isn't started.
  - **Leader** when nobody is racing (after the flag, the field coming home), held at least 4 s.
  - Framing is the Battle cam's on the shot's car, with the shot's cars added (a crashed one
    too); the tower marks them; a caption over the track says what the shot is. Picking a car
    (tower, feed, result) hands the camera back to Follow.
  - Watch set, seed 1 (MX-5 seed 2): 39–71 shots a race, median 9–11.5 s, 1–2 under 3 s (cut short by
    an incident or the flag). Battles 79–97% of the time, incidents 2% (Yas, GT3: processional,
    few incidents) to 18% (Monza: the lead changes ~10 times between Abreu and Alvarez).
- **You be the steward** (`src/view/steward.ts`, button "Steward", key `j`, `?steward=1`). On, the
  Director camera takes you to each stewards' case: 6 s before it the replay starts at 0.5x,
  following the cars involved; 3 s after it the race pauses on a card: no further action, or
  warning / 5 s / 10 s / drive-through for one of the cars (in entrant order: the card doesn't
  say who is under investigation). Your call, then the stewards' verdict and your score out of 100,
  a running tally ("165 / 300 · 1 of 3 exact") on the card and the caption, Watch again, Skip, then
  back to the race at its speed. Cases within 2 s are one replay judged one after the other.
  While it's on, the feed hides the stewards' lines for cases not yet judged; the result's
  Stewards tab adds your call and score beside each verdict. Cases passed over (skipped ahead,
  or before turning it on) aren't asked. Checked in the preview: MX-5 Laguna s2 0:43.3 (Walsh 10 s).
- **Checks**: `tests/view-director.test.ts`: battle scores and place weights; the scoring ladder;
  [slow] on MX-5 Laguna s2 and safety-car Yas s1: the plan made while computing equals the plan
  after; shots follow on; a battle shot shorter than its hold only for an incident or a car
  leaving; every crash on screen when it happens, cut before it; incident shots cut `lead` s
  before; the 0:43 pile-up is one replay of two cases; every case with a driver under
  investigation is in the game, known from the logs at its time.
- **examples-2** (MX-5 Laguna wet): the check now accepts a race ended under the red flag (the
  winner short of the distance). It still fails, on the next check down, which the old failure
  hid: a wreck hit at 9:26.5, Weber pulling away at 4 km/h after a spin touches Moreau's wreck
  4 m ahead (watch list 6). A racecraft fix: it would change races, so not in K.
- **Open**: the full suite is 369 of 371: three wide (the user's call) and examples-2's wreck hit. Not done: the timeline's marks and the tower's
  penalty chips still show a track-limits penalty before you've judged it (decided at once, not
  30 s later); racing incidents (nobody under investigation) aren't in the game (K-Q5).

## Phase K: decisions to adjudicate (the user, 2026-12-08: rule on them after the sprint)

The opening's questions, answered with my recommendation and built that way. When something in the
director or the steward game looks wrong, it's probably one of these; each is a constant or a few
lines in `src/view/director.ts` (`DIRECTOR`, `INCIDENT_PRIORITY`) or `src/view/steward.ts`
(`STEWARD_GAME`, `STEP`).

- **K-Q1, what makes a battle worth a cut** (medium confidence). Neighbours within 1.0 s,
  scored (closeness + action) × place weight, so a close fight for P8 (0.2 s) beats a 0.9 s gap
  for the lead. Not "the lead always wins within 1 s". Why: "within 1 s" alone is most of the
  field (pairs within 1 s mid-race: Monza 13, MX-5 Laguna 24, Yas 8, GT3 Laguna 7).
- **K-Q2, how long to hold a shot** (medium-low: taste). A battle at least 8 s; 8–30 s switch only
  for a battle scoring 1.5× as much; after 30 s for any better one; an incident cuts in at once and
  holds 6 s after.
- **K-Q3, cut before an incident or after** (medium-high). Before, by 3 s, from the logs computed
  ahead (no TV director can); the caption doesn't say what is about to happen. The viewer computes
  8 s ahead while the director or the game is on, so this holds at any playback speed.
- **K-Q4, the steward's score** (low-medium: the numbers are made up). Out of 100: exact 100;
  the right car, 35 off a rung (NFA, warning, 5 s, 10 s, drive-through; 20 s counts as a
  drive-through); the wrong car 0, even with the right penalty; no further action against a
  penalty scores by the penalty's size alone (NFA against 5 s: 30).
- **K-Q5, which cases are in the game** (medium). Every case with a driver under investigation,
  light touches (NFA) included: knowing when to do nothing is part of it. Cases within 2 s are one
  replay (safety-car Yas s1 0:43.3 and 0:44.0, Monza s2 0:27.3 and 0:27.9). Racing incidents are
  left out: one is kept only if something came of it, known 30 s later, so it can't be scheduled
  from the logs before it happens.
- **The opening's moments** (from the logs; not watched before posting): MX-5 Laguna s2 0:43.3
  Walsh 10 s (would you?); safety-car Yas s1 0:43–0:44 (one shot, two cases?); Monza s2 0:27
  light touches (in the game? should the director cut to a touch nobody lost anything from? it
  doesn't: K-Q1/Q3's "contact something came of"); Monza s1 0:23–1:36 P2 at 0.02 s against the
  P4–P10 pack (which to watch?). All on the watch list below.

### Watch list (end of K)

Open with `?scenario=<name>&seed=N`, plus `&cam=director` or `&steward=1`.

1. Monza (`f1-constructors-monza`) s1 `&cam=director`, 0:00–3:00 at 1x: the lead fight (Abreu and
   Alvarez swap the lead ~10 times) takes most of the shots; P3–P10 get 8 s now and then. Enough of
   the field? (K-Q1, K-Q2.)
2. Safety-car Yas s1 `&cam=director`, 0:13–0:23: "Watch Alvarez and Dlamini" 3 s before their
   contact at 0:17.0, then the contact. Too much warning, too little? (K-Q3.)
3. MX-5 Laguna (`mx5-cup-laguna-seca`) s2 `&steward=1`: 0:43.3 Walsh and Tanaka (stewards 10 s),
   0:59.5 Eriksen squeezes Garcia (5 s), 1:59.0 Walsh and Zhou (10 s), 2:19.0 Yilmaz (no further
   action, a light touch). Is the card readable, the replay long enough, the score fair? (K-Q4.)
4. Safety-car Yas s1 `&steward=1`, 0:43–0:44: two cases in one replay (Hughes into Kowalski 10 s,
   Nakamura into Hughes 5 s). And Monza s2 `&steward=1` 0:27.3 / 0:27.9, two light touches. (K-Q5.)
5. GT3 Laguna (`gt3-laguna-seca`) s1 or Yas s1 `&cam=director`: processional races, battles 96–97%
   of the time, two incidents. Does it find the races worth watching?
6. MX-5 Laguna wet (`mx5-cup-laguna-seca-wet`) s1, 9:22–9:27: Moreau crashes out at T11, Weber
   spins beside him and, pulling away at 9:26.5, touches the wreck (examples-2's failing check).

## The sprint, wrapped up (A–K, 2026-11-24 to 2026-12-08)

A to K are done: racecraft fixes and kerbs (A), racecraft decisions (B), starts and lap 1 (C),
driving styles and corner lines (D), tyres and fuel (E, E2), real-map tracks (F) and a street
track (F2), pit stops, strategy and tyre management (G), rain (H), marshalling (I), width along
the lap (J), the auto-director and You be the steward (K). What each landed is in its commit's
HANDOFF. Left open, for the user to pick from:

- **To tune and rule on** (the next session, the user 2026-12-08: all of F to K, not only K): K's decisions (above), and every watch list and "left open" from F to K (in their commits; the kickoff prompt lists them).
- **Failing checks** (2 of 371): three wide, the middle car moves (`racecraft-rules`; the user's
  call since I); examples-2's wreck hit (watch list 6).
- **From J**: Yas's outline pinches (~9 m before T3 and T16) unconfirmed; Yas rain races changed
  most (DNFs 0.75 → 1.3).
- **From I**: the VSC and the safety car 2 s apart; passes during the red-flag crawl logged as
  passes; blue flags (first after the sprint).
- **Standalone** (`docs/PLAN.md` → Feature map): blue flags, run-off from data, real-map tracks
  beyond the watch tracks with corner names, scenery and track looks, race starts' formation lap,
  phone layout.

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
  the result panel are DOM-free modules (`stats.ts`, `tower.ts`, `minimap.ts`, `summary.ts`), and
  so are the auto-director's plan (`director.ts`) and the steward game's cases and scoring
  (`steward.ts`, phase K). Cameras: Overview, Follow, Battle, Director (`camera.ts`).
- **Batch runs** (`src/core/race/batch.ts`, CLI `batch`): one track and lane set, many seeds;
  `runBatch` / `summarize` work in Node and the browser. Use it to tune instead of single races.
  A generated field draws its drivers per seed, so per-driver figures cover only the races each
  driver was in (`DriverSummary.races`); baselines hold per-race numbers and pair by seed.
- **Speed** (speed pass, 2026-11-29; numbers in its commit). `npm run sim` runs an esbuild
  bundle of the CLI (not tsx; `scripts/build-cli.mjs`), and `batch` spreads seeds over worker threads (`--jobs N`, default
  one per core but one; `src/cli/parallel.ts`). Lane plans solve each lane on first use. Solved
  racing lines are kept on disk between processes (`src/cli/line-store.ts`, plugged into core by
  `useLineStore`; `RACING_SIM_LINE_STORE=off` turns it off). The store's version is a hash of only
  the code that solves lines (`src/core/line-code.ts`, bundled and tree-shaken); a new
  `storedOffsets` call goes in a function exported there (`tests/line-store.test.ts` checks). Multi-seed test checks go in files
  of their own (`examples-1..4`, `incident-rates-*`): vitest runs files side by side, not the
  tests in a file. For a change meant to be speed only, record `npx tsx scripts/fingerprint.ts
  --save <file>` before and `--check <file>` after: every race must hash the same (it runs
  RACING_SIM_JOBS scenarios at once, default one per core but one).
- **Speed, second pass** (2026-12-09, H-1 and G-4; fingerprints unchanged). Seconds for one race,
  `node sim.mjs scenario`, warm line store, before → after: Yas long rain 90.5 → 40.7, Yas long
  21.7–24.1 → 17.0–18.8, Monza 11.0 → 10.4, Silverstone 9.7 → 8.9 (the viewer's default race;
  10.4–11.0 s of main thread in Chrome, the same split). Where the time went, and what changed:
  - Wet: the marshals' red-flag check summed the whole water grid every tick (37% of a wet race)
    though it only counts with the rain over `RED.rainCap`: the rain is checked first now. Each
    wet refresh built every lane's grip for every new lane set (12%): `LaneSet.grip(k)` works a
    lane's out on first use. The rest of `refreshWet` (new surfaces, the wet lines from the store)
    is ~7%.
  - Re-plans: a car going back to plans it had (push levels flip in a fight and back: 4 in 10
    re-plans at Monza, about half at Silverstone) gets them back from `replan`'s per-car
    `RECENT_PLANS` instead of solving the same lanes again.
  - What's left, dry and wet alike: ~45% solving lane speed profiles (`solveSpeedProfile`, asked
    lazily by racecraft's `feasibleDelta` and `flatOut` after each re-plan: tyre, fuel, push, a
    wet refresh), ~15% sampling envelopes, ~10% racecraft itself; collisions, strategy, the
    stewards and marshals are each under 1%. Tried and dropped (no gain): skipping the solver's
    second round where nothing changed, and effects as numbers instead of objects in the solver.
  - The first run after a change to the code that solves racing lines (the solver, the car model,
    kerbs, the wet reference road), or to a car's numbers, solves its lines again: ~15 s more for a
    wet Yas race, a few s dry. Time races on the second run. (Until 2026-12-22 any change to core did.)
  - Third pass (2026-12-22, fingerprints unchanged): braking envelopes are solved 256 nodes at a
    time where a driver looks (`BlockEnvelope`, `src/core/physics/envelope.ts`), not a whole lap per
    lane, and each car's own envelope speed is worked out once a tick for all its neighbours. CPU
    seconds for one race, warm line store: Silverstone wet 37 → 28, Monza 13.5 → 12.6, GT3 Laguna
    9.1 → 8.2. A block has to give the full solve's bits: it starts only from a node the next one
    clears by a margin (`CLEAR`); without it, F1 Yas was another race.
  - The viewer solves lines before the race, not in it (2026-12-22): `lineJobs` (`src/core/scenario/lines.ts`)
    lists every line a scenario can ask for, and `src/view/lines.ts` reads them from the browser's
    database or has workers (at most 6) solve them. In a wet race one step used to solve ten: the
    page froze for 11 s, twice a race. A new way for a race to ask for a line goes in `lineJobs`
    (`tests/scenario-lines.test.ts` checks). The database uses the same version as Node's store
    (`virtual:line-code`, vite.config.ts). Silverstone wet: ~11 s with progress shown on the first
    view, none after; the browser's race matched Node's in every frame. Steps that change the line
    level still take ~0.8 s (new lanes and plans for every car).
  - Shared pieces: `Track.wrap` / `node` / `gap` (the lap arithmetic that was written out in
    race, collide, stewards, batch, surface, weather and lanes); racecraft's `brakingIn(s)`,
    `holdZone` and `pinnedToward` for rule 3, rule 3 amended and the sweep hold (two copies of
    the same loop). `brakingIn` should also replace the `plans.envelope(ahead + st.v * X, …) <
    st.v - 1` tests in the attack and defend code once the tuning pass's edits there are in.
  - Two tests fail at d688056, before this pass and after it alike: `examples-2`
    (`mx5-cup-laguna-seca-wet`: a car hits a stopped one, 566.5 Contact: Moreau and Weber) and
    `racecraft-rules` (three wide, the middle car moves: 1 of 1 cases).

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
