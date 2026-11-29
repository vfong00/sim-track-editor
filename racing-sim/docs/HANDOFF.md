# Handoff: next session

Work on `main` in `racing-sim/` (the old `racing-sim` branch is merged and gone). Fetch first:
the user works from two computers. Phases 0–7 are done (7 as a CLI), plus the work since Phase 6
and sprint phases A–E. What landed for each is in git history (the docs at c0417b2 have A–D in
full: `git show c0417b2:racing-sim/docs/HANDOFF.md`); E's is still below.
`docs/PLAN.md` → **Feature map** lists what is next.

**In progress: E2, punctures and retiring off the track (an extension of E)**; next phase F,
the real-map remap. Phases A–J are in `docs/PLAN.md` → Feature map → "Next: the racing sprint".
They run in order: each one changes what the next one tunes against. Reordered 2026-11-29 (the
user's call): E2, then F the real-map remap of the watch tracks, G pit stops, strategy and tyre
management on F's real pit lanes, H rain, I marshalling, J the director.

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

> Racing sprint, phase F (real-map tracks). Read `racing-sim/docs/HANDOFF.md` (sprint loop, "Phase
> E2: what landed", "Phase E: what landed") and phase F in the sprint section of
> `racing-sim/docs/PLAN.md`, plus "Real-map tracks" further down the plan.
>
> Goal: the watch tracks (Monza, Yas, Laguna Seca) built from OpenStreetMap geometry instead of
> traced images (true length and corner radii; the plan lists what the traces get wrong), with
> each track's pit lane where OSM maps it, so phase G (pit stops, strategy and tyre management)
> gets a real lane. Querying OSM sends the area and names to a public service: ask the user
> first, and say exactly what will be sent.
>
> Open with one message (sprint loop step 1) and wait for the user's go: the design (how OSM
> ways become a track: width, start line, sectors; what happens to the scenarios, fixtures and
> baselines built on the traced tracks), how it's measured (lap times and corner speeds against
> real ones, then `batch` against `baselines/phase-e/` per track), and the questions for the user.
> Start the viewer (`racing-sim-dev`) when posting moments, link them as
> `?scenario=<name>&seed=N`, and stop it once the user says go.
>
> Left open: the MX-5 T3 queue pile-up (phase I, yellows); Yas passes −28% from D (re-measure on
> the real track). Done: the watch tracks on real geometry, the tests and examples moved over,
> `batch` against the baselines, a watch list, the full suite passing, and the G kickoff here.

## Phase E2: what landed (2026-11-29)

A grab bag of fixes after E (the user's name for it): punctures, retiring off the track, quicker
marshals in the run-off, more charts. Tyre management moved to G with pit stops (see PLAN). The
five watch scenarios are unchanged against `baselines/phase-e/` (16 seeds) except one MX-5 race
(an off-road puncture: DNFs 0.88 → 0.94); `scripts/fingerprint.ts` against E's code: 14 of 16
races bit-identical, the two MX-5 races differ by their punctures. The 40-lap Monza race
(`scenarios/f1-constructors-monza-long.json`, ~53 min on one set), E → E2 at 16 seeds: punctures
2.9 a race (2.7 on worn tyres), DNFs 0.06 → 2.25 (the rest limp to the flag), passes 162 → 155,
lap trend +1.02 → +0.74 s (the worst-worn cars retire instead of falling back), chaos 0.31 → 0.50.

- **Punctures** (`PUNCTURE`, `punctureRisk` in `tyres.ts`): 2% per off at over 15 m/s (the cause
  is the off), and from wear: none below 90% worn, `rate · w²` per second past it (~5% a lap on a
  worn-out tyre), ×(1 + (temp − 105)/10) on a hot one. The user's rules for a punctured car: on
  its last lap (or once the leader has the flag) it limps on to the flag at 60% grip; on its
  second-to-last only if it would still beat a car behind to the flag (`limpBeats`: its lap time
  on the punctured tyre against each car's plan lap time and gap; a guess, so it can be wrong);
  earlier, it retires "with a puncture". Worn tyres alone never retire a car. Puncture draws use
  their own stream per car (`punctureRng`), so a race without a puncture is the race it was.
  Event `puncture`; batch metrics `punctures`, `wornPunctures`.
- **Retiring** (`RETIRE_PARK`, `RETIRE_CRAWL` in `race.ts`): a retiring car drives off the nearer
  side into the run-off, 4 m past the edge, crawling at 6 m/s until it's there (stopping short
  left slow retirements on the road). So `safetyCar: "auto"` only reacts to a crash on the road.
  Marshals clear a car at rest clear of the road after 20 s (`INCIDENTS.clearAfterOff`), one on
  the road after 40 s. `Race.crash(i)` is a hook for the checks, like `spin(i)`.
- **Viewer**: punctures in the feed and on the timeline, and drawn (`src/view/effects.ts`: a
  burst of tyre rubber and smoke when it goes, then rim sparks behind the car while it still
  rolls, limping or crawling off; the user asked for it after watching); a Charts tab in the result panel (lap
  times, gap to the leader, position, lap by lap; `src/view/charts.ts`);
  `?scenario=<example>&seed=N` opens an example at a seed.
- **Tools**: `scripts/scan.ts` (kinds now include `puncture`), `scripts/decisions.ts`.
- **Checks**: `tests/punctures.test.ts` (from the log over 6 short races on tyres worn 20× faster:
  wear punctures only past 90% worn, off-road ones caused by an off, retire unless on the last
  lap (or the one before, limping), finish when limping, retired cars at rest clear of the road;
  none without tyres); `tests/safety-car.test.ts` ('auto' from a crash on the road; a retirement
  brings none out; a car boxed in by run-off wrecks waits for the marshals and finishes);
  `tests/view-charts.test.ts`.
- **Open**: worn-tyre punctures take 2–3 cars out of a 40-lap race with no tyre management to
  avoid them, and drivers going all out late on grip left is G's. The stuck-car retirement
  (`stuckAfter`) has no check of its own now (its staged test is the boxed-in car above, which
  the faster run-off clearing frees first). The long example adds ~40 s to one examples test
  file.

## Phase E: what landed (2026-11-28)

Measured against phase D at 16 seeds, paired by seed (`baselines/phase-d/`, re-saved from 651b164
with the new metrics, and GT3 Laguna as a rolling start, the user's call: same races otherwise);
`baselines/phase-e/` is the end of E. Contacts down
everywhere: Monza 8.6 → 5.0 (−42%), Yas 1.9 → 0.6 (−70%), GT3 −42%, MX-5 −20% (n.s.), safety car
−33% (n.s.); lap-1 contacts Monza −46%, Yas −71%; Monza spins −77%; DNFs Monza 0.5 → 0, Yas
0.31 → 0.06. Passes down for F1: Monza 76 → 60 (−21%; racing passes −14%), Yas 29 → 21 (−28%,
racing −26%), Yas lead changes 1.7 → 0.9 and swap-backs −45%; Monza swap-backs level (12 → 11.5).
GT3, MX-5 and the safety-car race: passes level (n.s.). Stuck time up 17–28% at Laguna and in the
safety-car race. Fastest laps 0.1–0.5 s slower (fuel, tyres just under their best); laps 0.04–0.4 s
quicker at the end of a race than on laps 2–4 (warm-up and fuel burn beat an hour-long tyre over
6–10 laps). Most of the drop in F1 contacts and passes is the E racecraft fixes (attackers judge a
car braking ahead where they'll reach it; racing on when already alongside), the rest the tyres
(tyres off, Monza had 69 passes at an earlier E build). **Yas at −28% passes is the one to watch**:
cleaner, but fewer moves.

- **Tyres** (`src/core/race/tyres.ts`): a temperature and a share of tread used per car. Grip is a
  window (85–105 °C, 0.25%/°C under it, 0.3%/°C over) times a wear curve (5% down to 75% worn,
  then a cliff to −15% worn out). The tyre body heats from tyre work over the last ~15 s
  (`workTau`; heat straight from each tick swung F1 tyres 20 °C through Monza's braking zones):
  grip used cubed times speed, plus sliding, plus the downforce lost in dirty air (a share of the
  car's grip, so a wingless car loses none), and cools toward the track temperature, faster at
  speed (settles in ~50 s). Calibrated per class and track from the class's clean-air lap at the
  average driver's race pace (`tyreCalibration`, `calibrationFor`): that lap sits mid-window at
  30 °C and uses a set in an hour (the user's ruling: an hour is the longest race to spectate, so
  a 10-minute race fades only a little). A car alone: F1 Monza 93 °C, 17% worn in 10 laps; GT3
  Laguna 95 °C; worn out at 60 minutes (84% grip, last lap ~2 s off), and laps get slightly
  quicker through a 10-lap race (fuel beats wear).
- **Styles' long-run cost**: extra tyre work by phase (`styleWork`, ±15% at a dial's extremes: a
  late braker under braking, an aggressive throttle on the way out, a U driver through the
  corner; a point-mass car has no slip, so this stands in for it), plus a flat spot (1% of the
  tread) per lock-up. Over an hour (GT3 Laguna): late braking and aggressive throttle ~0.25 s a
  lap quicker early, at the cliff by 50 minutes and ~5.5 s off at 60; early, smooth drivers 92%
  worn at 60 and still on pace. Over 10 minutes the difference is ~0.5% of grip. D's mistake
  costs stay as they were.
- **Cold tyres** off a standing start (and a rolling one): 60 °C after the formation lap, ~6%
  grip down, in the window within about two minutes. On lap 1 each car keeps the plan it started
  with until grip falls below it: re-planning up as its own tyres warmed had the pack on
  different speeds, and Yas lap-1 contacts tripled. The lap-1 caution wasn't reduced (the user's
  ruling B allowed it if the trade held up; it didn't: lap 1 got worse with cold tyres first).
- **Fuel**: minutes of running at the reference lap's engine work; an hour's fuel weighs 10% of
  the empty car; a car spec is the car with 10 minutes on board (`FUEL.specMinutes`), so the
  presets keep their lap times. Mass (`CarModel` `mass`) divides engine, downforce and drag per
  kilogram; mechanical grip and top speed hold. Default fuel: the race distance plus a lap, at
  most 60 minutes. No refuelling (the user: no races over an hour, so no fuel stops).
- **Re-planning**: drivers re-plan when grip is 1% under the plan (at once) or 2.5% over, or the
  mass is 1% off. Plans on part-worn tyres or with fuel aren't cached (one per car and level
  would fill memory in a batch). A race takes ~1.5–2× as long to run as without tyres (it was
  3.4× at 0.5% steps).
- **Scenario**: `race.trackTemp` (°C, default 30), `race.tyreWear` (multiplier), `race.fuel`
  (minutes). `RaceOptions.tyres: false` is the phase D car (qualifying runs that way).
- **Viewer**: follow panel rows Tyres (temperature, blue cold / red hot, % worn, grip) and Fuel
  (minutes); the ideal race lap is for the tyres and fuel last planned for (`Race.planLog`), the
  style fit on new tyres. Logs: `Race.tyreLog` (every 30 ticks), `Race.planLog`.
- **From the user's rulings on D's moments**:
  - rule 2's overlap counts only if the defender had time to see it: alongside 0.5 s before the
    defender braked (Monza s2 Murphy/Quinn: fair); the check is back at 0.004;
  - a car more than ROOM_LEVEL behind isn't level in a touch, so it isn't owed room (Monza s5:
    Kowalski three wide into T9, "a few meters behind"; the log had blamed Nakamura);
  - the attacker must avoid the car ahead: once it brakes, a committed attacker counts its line
    to where it's steering, not only where it is (Yas s2 Quinn into Murphy, s6 Nakamura into
    Jovanovic);
  - already side by side into a corner, a car races for it on its side's line instead of
    driving the racing line shifted across (Monza s1: Hughes beside Chen into T11 planned
    200 km/h against Chen's 276 on the line, and Fontaine ran into him);
  - Monza ping-pong, Laurent at T8–T10, Ito and Quinn: no change (hard but fair while two wheels
    stay on the road).
- **GT3 Laguna** example is a rolling start (the user's call).
- **Metrics**: swap-backs (a pass undone within 30 s), lead changes, lap trend (two quickest of
  the last three laps against two quickest of laps 2–4; meaningless in the safety-car race).
- **Rule checks**: `tests/tyres.test.ts` (log invariants, cold start, an hour's set, wear and
  fuel trends, styles' wear, track temperature, dirty air); in `tests/racecraft-rules.test.ts`
  rear-ends on a braking car (0 of 7 contacts from behind) and two wheels on the road (1, pinned:
  Monza seed 2 lap 1 T1, Eriksen onto Hughes. Eriksen's target is away from Hughes, but braking at
  the limit leaves no grip to steer, so his car follows the line's sweep. A car-model limit; D had
  1 too). Kerb-spin check searches Monza seeds 1–40 (it needs one race with a kerb spin in it).
- **Open**: the MX-5 T3 queue pile-up (s7 at D: cars stopped behind a spun car are run into at
  35–57 km/h; the gap rule assumes the car ahead brakes, but collisions stop it faster); passes
  set up over two corners (Laguna; PLAN → Later); calibration is per class and track, so tracks
  don't differ in how hard they are on tyres.

### Watch list (end of E)

Scanned at seeds 1–4 of the four watch scenarios (10-lap races, the scenarios as saved), checked
in the event log. Times are race clock.

1. Monza s1, 0:28 to 12:34: Alvarez and Abreu swap the lead seven times, twice on the last lap
   (11:53, 12:34). Abreu wears his tyres ~7% faster than Alvarez (−4%); the follow panel's Tyres
   row shows the gap growing. Monza s4 has the same pair, three lead changes in laps 9–10.
2. Yas s2, 0:14.5–0:17.5, T1 lap 1: three abreast several times and four (Kowalski, Laurent,
   Hughes, Quinn) at 0:17.0, no contact. Yas lap-1 contacts are down 71% from D.
3. GT3 s1, 0:19.6–0:23.9, T3 lap 1 (rolling start, tyres at 60 °C): six contacts, Chen and
   Kowalski spin. Rolling start plus cold tyres; GT3's other three seeds have 0–1 lap-1 contacts.
4. MX-5 s1, 0:26.5–0:29.4, T3 lap 1: Abreu spins on cold tyres, Garcia spins avoiding him, they
   collide and both crash out; Quinn is run off beside Ueda. T3 is MX-5's spin corner (5 of 6
   crashes in these 4 races).
5. MX-5 s2, 2:11.6–2:12.8, T3 lap 2: Abreu spins, Bianchi hits him, then Fontaine spins and
   Bianchi crashes out. The T3 queue problem from D (cars stopped by a collision are run into).
6. Monza s3, 11:58.6, lap 10: Eriksen squeezes Hughes wide. The same pair and type as the pinned
   rule-check case, late in the race.

### Roster styles (with tyres)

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
for now the styles cost tyres without buying much. Worth the user's look before F's tyre
management uses them.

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
  `start` (metres along the trace to the start line). Examples shown in the viewer live in
  `scenarios/` and can change freely; the checks use their own copies in
  `tests/fixtures/scenarios/`. Track images: `tests/fixtures/*.png` (Laguna and the
  Nordschleife are cleaned-up, upscaled versions of the originals).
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
