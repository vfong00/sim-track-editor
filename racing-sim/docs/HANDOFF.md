# Handoff: next session

Work on `main` in `racing-sim/` (the old `racing-sim` branch is merged and gone). Fetch first:
the user works from two computers. Phases 0–7 are done (7 as a CLI), plus the work since Phase 6
and sprint phases A–E. What landed for each is in git history (the docs at c0417b2 have A–D in
full: `git show c0417b2:racing-sim/docs/HANDOFF.md`); E's is still below.
`docs/PLAN.md` → **Feature map** lists what is next.

**Phase F (real-map tracks) is built; next phase G**, pit stops, strategy and tyre management on
F's real pit lanes. Phases A–K are in `docs/PLAN.md` → Feature map → "Next: the racing sprint".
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

> Racing sprint, phase G (pit stops, strategy and tyre management). Read `racing-sim/docs/HANDOFF.md`
> (sprint loop, "Phase F: what landed", "Phase E: what landed") and phase G in the sprint section of
> `racing-sim/docs/PLAN.md` (its tyre-management rulings from the user, 2026-11-29).
>
> Goal: stops for tyres down F's real pit lanes (`Track.pit`: the lane's polyline, where it leaves
> and rejoins the lap; Monza, Yas, Laguna and Silverstone), a speed limit and boxes along it;
> compounds so a stop is worth making; undercut and overcut; tyre management split the user's way
> (~60% driver, ~20% team, ~20% either). No refuelling. A punctured car limps to the pits instead
> of retiring.
>
> Open with one message (sprint loop step 1) and wait for the user's go: the design, how it's
> measured (`batch` against `baselines/phase-f/`), the questions (blankets, stop times, unsafe
> release, the safety car's cheap stop). Start the viewer (`racing-sim-dev`) when posting moments,
> link them as `?scenario=<name>&seed=N`, and stop it once the user says go.
>
> Left open from F: tight corners ~30% under real speeds on every class (Yas's road outline shows
> it isn't the width; likely low-speed grip); the GT3 preset ~7% slow at Laguna; width varies
> along a real lap but the sim has one per track; the MX-5 T3 queue pile-up (phase I). Done: pit
> stops and strategy in the watch races, tests, `batch`, a watch list, the full suite, H's kickoff.

## Phase F2: what landed (2026-11-30)

A street track beside phase G, in its own branch: the **Epic Hyperway** (the user's name), a loop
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

## Phase F: what landed (2026-11-30)

The watch tracks, and Silverstone (the user's call), on OpenStreetMap geometry instead of traced
images, with their real pit lanes, widths where known and real turn numbers. Lengths now match the
official ones to 0.15% (Monza 5,798 / 5,793 m, Yas 5,290 / 5,281, Laguna 3,600 / 3,602, Silverstone
5,892 / 5,891). Every example on these four tracks uses them; Nordschleife stays a PNG trace.

- **Data** (`tracks/osm/<name>.json`): Overpass answers for `way[highway=raceway]` and
  `way[raceway]` in a box round each circuit (the user agreed what was sent, 2026-11-29), plus
  `yas-area.json` (`area:highway` outlines; only Yas has one for the track). © OpenStreetMap
  contributors, ODbL: the viewer shows the credit on a map track.
- **Build** (`scripts/osm-track.ts`, config `MAPS` in it): the loop's ways in race order (all
  `oneway`) → metres about the circuit's centre → centripetal Catmull-Rom through the nodes → 1 m
  → the smoothest path within ±1.5 m of the mapped line (the racing-line solver on a 3 m corridor:
  takes the kinks at nodes out without reshaping corners) → a Gaussian, σ 3 m (the corridor's path
  still zigzags at metre scale, and the line solver turned that into a 1.8 m squiggle through
  Yas T12 and the chicanes: the user caught it in the viewer) → scaled back to the mapped length
  (the corridor cuts corners, 0.2–0.6% short) → rotated the way the circuit is usually drawn
  (`rotate`; the user's call: north-up looked wrong) → begun at the start line (the old trace's,
  carried over by fitting the trace onto the loop, 7–16 m rms). Output:
  `src/core/track/maps/<name>.json` (points, pit lane, width, turns, hash). Rebuild after changing
  the config; `tests/maps.test.ts` checks the stored maps are what the script builds.
- **Scenario**: `track: { type: 'map', name, width? }`; width defaults to the map's.
  `Track.pit` (polyline, entry and exit as s and d), `Track.cornerNames` (every real turn:
  `{ turn, name?, at }`), `Track.attribution`. The race names its corners by the nearest real turn,
  so events say "T3" (the user: the number alone in logs); the viewer labels "T3 Curva Grande".
  Real turns the race doesn't count as corners (Monza T3, Silverstone T8 Woodcote) are labelled
  too. Yas T10–T16 follow published turn guides; Silverstone T12–T13 are unnamed.
- **Widths** (one per track; the sim has no varying width): Monza 11 m (monzanet.it: 10–12), Yas
  13.5 (the median of its OSM outline: 13–14 m most of the lap, ~19 at T5 and T9, ~11 at T12),
  Laguna 12 (a guess: no figure found; the FIA minimum), Silverstone 15 (OSM tags and MotoGP data).
- **Lap times** (the pole, qualifying at the limit) and real: F1 Monza 1:16.9 (~1:19.3, real pole),
  F1 Yas 1:23.4 (~1:22.6), F1 Silverstone 1:22.5 (~1:25.8), MX-5 Laguna 1:39.2 (record ~1:37.2),
  GT3 Laguna 1:26.2 (IMSA GTD pole 1:20.9: the GT3 preset is ~7% slow, as it was on the trace).
  No preset retuned (the agreed rule: only if a class is >3% off on every track).
- **Corner speeds** (F1 Monza, km/h, sim vs real): Lesmo 1/2 193/184 (175–180), Parabolica 207
  (215), Ascari 215–262; Roggia 99 (110–120), Rettifilo 54 (74–86). Fast corners are right; tight
  ones are ~30% slow on every track and class (Yas T6 44, T12 54; the Corkscrew 47 for GT3). Not
  the width: 14 m at Monza changes Rettifilo by 4 km/h, and Yas's outline shows T6 and T12 are no
  wider than the rest. Most likely the cars' low-speed grip; not tuned (the user: judge the
  results once the work is done).
- **Batch** (16 seeds against `baselines/phase-e/`; new races, so compare means, not seeds):
  Monza passes 60 → 70 (+17%), contacts 5.0 → 9.1, lead changes 4.3 → 11.4 (Alvarez and Abreu
  swap on the straights), DNFs 0 → 0.25; Yas passes 20.9 → 17.7 (−16%, n.s.; the user: Yas is
  known to be processional), contacts 0.6 → 3.8, lap-1 contacts 0.5 → 1.3; safety-car Yas passes
  7.1 → 10.8, contacts 0.4 → 2.4, spins 0.2 → 1.3 (pile-ups at T6); GT3 and MX-5 Laguna level.
  Fastest laps 1–2% slower at Monza and Yas. Saved as the end of F: `baselines/phase-f/` (if the
  user agreed).
- **Checks**: `tests/maps.test.ts` (lengths, closed and not crossing, no node kinks, pit lane
  joined at both ends and beside the line, every corner a real turn in lap order, stored = built);
  the stuck-car retirement again (`tests/safety-car.test.ts`, marshals held back). The racecraft
  rule checks pass at their old limits on the real tracks. Before the squiggle fix three failed
  (rear-ends 5, squeezed off 3, three-wide 1), all at the squiggling corners.
- **From the user's rulings on F's moments**: Yas s2 T1 lap 1, Hughes squeezing Olsen: not an
  incident (Olsen dived and got past). Monza s4's lead swapping on the straights: no different
  from before. Monza s1 Rettifilo and Yas s2 T12 crashes: the squiggle, fixed.
- **Open**: tight corners too slow (above); the GT3 preset; width that varies along the lap (only
  Yas has the data, and there it wouldn't speed up the slow corners); Laguna's width is a guess;
  the line solver still leaves a ±7 cm ripple (period 3) in the tightest corners, as the traces had.

### Watch list (end of F)

Scanned at seeds 1–4 of the watch set (`npx tsx scripts/scan.ts --seeds 1-4`). Race clock.

1. Monza s2, 4:30–12:28: Alvarez and Abreu swap the lead 15 times, twice on the last lap, almost
   all on the straights. The tow on the real Monza's longer straights.
2. Monza s1, 6:37.2, lap 5, T11 Parabolica: Bianchi and Fontaine touch, Fontaine crashes out.
3. MX-5 s3, 6:31–6:58, lap 4, T8 Corkscrew: a 12-car pile-up, four abreast behind it. The queue
   problem (phase I: yellows).
4. Safety-car Yas s2, 3:11–3:15, lap 2, T6: six cars pile into a spun Hughes; s3 12:24.5 the same
   corner. T6 is the 44 km/h chicane.
5. GT3 s1, 0:16.4–0:18.0, lap 1, T2 Andretti Hairpin: four cars collide off the rolling start.
6. Yas s1–s3, 0:15–0:18, lap 1, T1: three abreast every time, no contact.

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
  `start` (metres along the trace to the start line); map tracks (`{ type: 'map', name }`, phase F)
  are Monza, Yas, Laguna and Silverstone from OpenStreetMap, plus the Epic Hyperway (`verona`,
  `verona-strict`, F2) (`src/core/track/maps/`, built by `scripts/osm-track.ts` from
  `tracks/osm/`). Examples shown in the viewer live in `scenarios/` and can change freely; the
  checks use their own copies in `tests/fixtures/scenarios/`, and examples taken out of the list
  stay there as fixtures (`RETIRED` in `tests/examples/examples.ts`: they hold the drawn and
  generated tracks and the spin, retire and grip events). Track images: `tests/fixtures/*.png` (Laguna and the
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
