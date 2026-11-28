# Handoff: next session

Work on `main` in `racing-sim/` (the old `racing-sim` branch is merged and gone). Fetch first:
the user works from two computers. Phases 0–7 are done (7 as a CLI), plus the work in
`docs/PLAN.md` → **Feature map** → "Done since Phase 6". The same section lists what is next.

**Next: phase F of the racing sprint** (A–E are done), phases A–I in `docs/PLAN.md` → Feature map → "Next: the racing
sprint". They run in order: each one changes what the next one tunes against.

**Pending, any time (the user's ask, 2026-11-28, not started): docs slim-down and repo cleanup.**
No sim behaviour changes. (1) Move finished history out of `docs/PLAN.md` into a new
`docs/HISTORY.md`: Phases 0–7, "Done since Phase 6", A–E's detail, done items under Race starts,
Overtaking bugs and Driving styles. PLAN keeps vision, design rules, architecture, scenario
format, F–I and after, and Later/Dropped. Design rule 8 should say: stop the dev server when idle.
(2) Move the A–D "what landed" sections below into HISTORY; keep the top, sprint loop, kickoff,
E, racecraft rules, where things are, determinism, soft spots. No fact lost. (3) Propose deletions
(dead exports, stale scripts, `baselines/phase-a`–`c` if unreferenced) and wait for the user's OK.
Move the scratchpad watch-list tools (a scan for adjudication moments, a per-car decision logger)
into `scripts/`. (4) List possible splits of `race.ts`, `racecraft.ts`, `view/main.ts`; don't do
them. Done: `npm test` and typecheck pass; commit only when asked.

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
   still open, what the next phase should know. Then write the next phase's kickoff prompt
   under "Kickoff prompt" below, replacing the old one, and show it to the user. If the app can
   start sessions, also propose the next phase as a new session with that prompt as the brief,
   so the user can start it with a click.

Watch set for the whole sprint, so phases compare like for like: F1 constructors at Monza and
Yas, GT3 and MX-5 at Laguna, and the safety-car race.

## Kickoff prompt

The ending phase rewrites this. It should stand on its own for a fresh session: which phase,
its goal and scope from `docs/PLAN.md`, what the last phase left open, the files to start
from, and what done looks like. Keep it to about 15 lines and point to this file and the plan
rather than copying them.

> Racing sprint, phase F (pit stops and strategy). Read `racing-sim/docs/HANDOFF.md` (rules 1–9, sprint
> loop, "Phase E: what landed") and phase F in the sprint section of `racing-sim/docs/PLAN.md`.
>
> Open with one message (sprint loop step 1) and wait for the user's go: fixes from E you want to
> make, the design (a pit lane per track drawn by hand, stops for tyres, stint length, undercut
> and overcut, tyre management: drivers choosing to drive under the limit to save tyres, which
> the user put in F), and the adjudication list.
>
> The adjudication list stays clean: a numbered list, one situation per line, each with scenario,
> seed, race time, cars and corner, then the one question it answers, with the viewer's build
> fingerprint at the top. Find the moments in the watch set first (scan in parallel), check each
> in the race log, and leave out any whose answer changes nothing.
>
> From E, for the user:
> - Tyres last about an hour of racing (the user's ruling: an hour is the longest race to
>   spectate), so in the 6–10 lap watch races they barely fade; fuel is minutes of running, at
>   most 60, and a car spec is the car with 10 minutes on board. Stops only matter in races of
>   30–60 minutes: F needs long examples (one per class) in the watch set.
> - E against D: contacts −42% Monza, −70% Yas; F1 passes −21% Monza, −28% Yas (Yas lead
>   changes halved). Mostly the E fixes (attackers judge a car braking ahead where they'll reach
>   it; racing on when already alongside), some the tyres. Yas's lost passes are worth a look
>   in F's opening: cleaner racing, but fewer moves.
> - Open: the MX-5 T3 queue pile-up (cars stopped behind a spun car are run into: the gap rule
>   assumes the car ahead brakes, not that a collision stops it); setting up a pass over two
>   corners (Laguna, the user's point) is on PLAN → Later.
> - Roster styles: shown to the user at the end of E with their tyre costs; still provisional.
> - Batch in parallel (`scripts/batch-all.sh`), 8 seeds while iterating, 16 to finish. With
>   tyres a race takes ~1.5–2× as long to run (re-planning as tyres and fuel change).
>
> Files: `src/core/race/tyres.ts` (tyres, fuel), `src/core/race/race.ts` (`tyresStep`, re-plans),
> `src/core/agents/racecraft.ts`. Baselines: `baselines/phase-e/` (16 seeds).
> Done: the agreed design built, rule checks for it, `batch` against the baselines, a watch list,
> the full suite passing, and the phase G kickoff written here.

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

## Phase D: what landed (2026-11-27)

Measured against phase C batches for the watch set at 16 seeds (`baselines/phase-c/`, saved
from 14549a8, the same races as 7af9c6a), paired by seed; `baselines/phase-d/` is the end of D.
Laps 1–3% quicker everywhere (the fastest line). Contacts down at Yas (−75%), the safety-car race
(−82%) and MX-5 (−21%, n.s.), Monza −14% (n.s.); spins down 40–81% (MX-5, Yas, safety car). Racing
passes (not after an incident) Monza +13%, Yas −1%, GT3 −21% (n.s.), MX-5 −27%, safety car −31%:
fewer incident passes everywhere, and at Laguna fewer outside moves into the tight corners (below).
DNFs: Monza 0.13 → 0.5 a race (+0.38 ± 0.20), MX-5 0.44 → 0.69 (n.s.; mid-D it was 1.38), GT3
0.06 → 0, Yas and safety car unchanged. Lap-1 pinches Monza +27%. Stuck time Monza +48%, Yas +24%,
GT3 −25%.

- **The fastest line** (`src/core/track/fastline.ts`). The old racing line (`racingLine`) never
  converged at the fine scale, so it got slower the more road it had (GT3 Laguna 85.5 s at 3 m
  from the edge, 86.7 s at 1.5 m). Now: the least-bending line solved exactly (`bendLine`, a
  banded least-squares solve with the edges as an active set), then lap-time descent for the car
  (`refineLine`: smooth bumps every 10 m, each one's effect timed on a window of the lap), from
  both it and the old line, keeping the quicker. One line per car class (`fastLanes`, cached per
  track, class and grip; F1 teams share their class's line), timed with the braking drivers plan
  with. Laps about 2–5% quicker for the same cars (F1 Yas 84.9 → 82.6 s, MX-5 Laguna 100.1 →
  98.2 s on the plan). 2–8 s to work out per class on this Mac; the viewer and `batch` cache it.
  `new LaneSet(track)` still builds the old line (the tests that don't care keep it).
- **Kerbs as width** (`lineBounds`): the line keeps EDGE_KEEP (0.6 m, 1.5 m centre to edge, as
  before) from a plain edge and may go KERB_REACH (0.6 m) further onto a kerb. It hardly does: at
  0.9 grip the width isn't worth it (longer kerbs, or 0.95 grip, didn't change a lap). Kerbs stay
  where phase A put them (from the geometric line, `surfaceFor`), so they don't move with lines.
  0.4 m from the edge left a sliding car no room: spins more than doubled at Laguna.
- **Each car on its own line**: `Entrant.lanes`, `RaceCar.lanes`; a car's `st.delta` is from its
  own line. Collisions put the other car's sideways speed in one frame (`collide.ts`).
- **Styles** (`DriverStyle`: braking, line, throttle, kerbs, each 0–1; `gripUse` in `model.ts`):
  - the car's balance (`CarSpec.trail`, the exponent of its grip limit: MX-5 and civilian 2, road
    1.95, GT3 1.85, LMP 1.8, F1 1.7; F1 cars are 1.7: a stand-in for weight distribution);
  - line: a U driver uses all the car's combined grip and 97% of its peak braking and traction,
    a V driver (V_SHAPE 1.7) less combined grip and all of the peak. MX-5 suits U, F1 suits V,
    GT3 the middle (±0.1–0.4% a lap); braking style: the share of the brakes planned (0.915–0.965,
    ±0.1%); throttle: traction share 95–100% (±0.03%); kerbs: how far a driver leans onto a kerb
    where the line runs near one (`kerbLean`, real corners only).
  - Costs (until tyres): late brakers lock up more, U drivers run wide more, aggressive throttle
    gets loose on the power (new mistake, `power`) and spins on kerbs more.
  - Lines don't change with style: worked out per style, the fastest lines differed by under 10 cm
    (a point-mass car has no rotation). Visible U/V lines wait for vehicle dynamics (PLAN → Later).
  - Roster styles are provisional (`roster.ts`), from each driver's risk and consistency: for the
    user to review. Scenarios take `drivers[].style`. The viewer's Driver & car shows the dials, the
    car's balance and the style fit (ideal lap against the same driver neutral).
- **Three lines per corner** (`racecraft.ts`): racing, inside (the dive), outside (`outsideLine`: a
  car's width outside the racing line from 120 m before the apex, eased back after it; worked out
  from the corner, not from the leader). The cutback (`cutback` plan): when the defender dives,
  or a quicker car is held up in dirty air, run the outside line through the corner and attack on
  the way out. The switchback: the outside plan weighs 2.5× when the next braking corner turns the
  other way within 200 m (the user's Monza T9/T10 ruling). Styles weigh the plans: late brakers
  dive, U drivers go round the outside, V drivers cut back. An attacker waiting in the tow takes
  its own line when the leader is 2 m off its line with braking close (the Abreu ruling).
- **Fixes from C**:
  - flat-out kinks aren't corners for racecraft (`brakingCorners`): attacks ended and defences
    began on Laguna's front-straight kinks;
  - a pass ends once the attacker is clear ahead (Abreu, leading, shadowed Alvarez across Monza's
    straight: the move only ended a car and a half later);
  - a car queued behind another at a hairpin stays "racing" down to 40% of its plan (`QUEUE_SHARE`):
    taken for a wreck, it made Eriksen brake at 11 g out of a 360 km/h tow at Yas seed 2;
  - attack choices are logged at the pull-out, not when a car starts waiting in the tow;
  - double-file restarts after a rolling start (`doubleFile`, columns fixed as the form-up lap
    starts, side held to the first braking zone after the green); standing starts restart single
    file; the example `gt3-laguna-seca-rolling.json` (rolling start, safety car on lap 4);
  - batch metrics: racing passes (not after an incident) and lap-1 pinches (moved from the lap-1
    test, too noisy for a unit test).
- **Rule checks**: no hard braking on a straight with nothing to brake for; the middle car of three
  holds its line; lines (faster with room, drivable, kerb bounds); style fit (`tests/lines.test.ts`).
- **From the user's D rulings (late in D)**:
  - once-per-corner decisions (gave up a move, defended, weighed a cutback, kept a move going)
    reset at each new corner. They were only replaced by the same decision at another corner, so a
    car that gave up a move into Monza T1 never attacked into it again (Abreu behind Alvarez, seed
    4: 24 km/h of run, lifted to 15 m behind). Yas passes +40% from this alone;
  - defending stays a weighted roll (the user: drivers make mistakes), likelier the plainer the
    threat: a committed move (+0.5) or a run out of the tow (up to +0.4 at 6 m/s), weighed from
    2.5 s before the apex (was 220 m, 2 s at Monza T1), and only once there's someone to defend
    against. No cover toward a car alongside or within two car lengths of it on that side (a chop:
    Monza contacts went +81% without this);
  - the dive stops a car's width short of a car already alongside on the inside (three wide into
    Monza T1, the middle car dived for the edge with Dlamini on it; the user's Ito ruling);
  - no move to the outside of a tight corner (radius < 25 m) inside OUTSIDE_FROM: committed 83 m
    out at Laguna T3, the car crossed a car's width while braking and turning in, braking fell to
    1 m/s², and it went into the outside barrier. MX-5 T3 crashes 22 → ~5 in 16 races, DNFs 1.38 →
    0.69. Bigger corners keep the late outside move (Laguna passes fall more without that);
  - the dummy switches sides only with time to get across before reaching the leader (Abreu cut
    back behind Dlamini at Monza and braked 60 km/h);
  - the straight-braking check measured from the end of its window (counting every braking zone's
    end) and only against the clean-air plan: 692 → 16, the rest mostly cars lifting to tuck in
    behind one moving back across;
  - viewer: style dials are plain numbers with the scale in the tooltip ("0 early · 1 late"); style
    fit is + when the style suits the car; the latest feed event is a tinted row (the bar covered
    the time); the tower interval never shows "+-0.012" just after a pass.
- **Speed**: the grip ellipse (1 − u^p)^(1/p) is a table per exponent (built with fmath, exact
  near u = 1) and the backward pass skips nodes it can't lower: Yas loads in ~14 s (was ~57 s),
  a driver switch costs 0.16 s (was 1 s). `scripts/batch-all.sh` batches the watch set in parallel
  (8.5 min against ~30) and `batch --save-to FILE` saves while comparing with `--baseline`.
- **Tests** that need a race with a moment in it search a seed range for one (`effects`, kerb
  spins) instead of a fixed seed that broke at every phase; the qualifying pole test runs both
  drivers on neutral styles (Alvarez's U style suits the car and took every pole).
- **Check changes, agreed at the close of D**: track character (Phase 4), straights ≥ 2× the twisty
  track's passes → 1.5× (phase C 75 vs 20, D 70 vs 45 at 16 seeds: the corner lines let stuck
  cars by on the twisty one). Three tuning checks failed at the end of D and the user pinned them
  at their D values (2026-11-28): rule 2 roomShare 0.004 → 0.009 (2 of 249), straight braking
  0 → 16, slipstream +30% → +10% (19 held up as raced, 21 without the tow).

### Watch list (end of D)

- Monza seeds 1–4, T1 and T4: three wide into the chicanes, the dive short of a car alongside,
  covers; contacts and DNFs (0.5 a race) are up from C.
- Yas seed 1, whole race: more passes than mid-D (the gave-up fix). Lap 1 tangles (seeds 2, 6).
- MX-5 seeds 1–8, T3: fewer crashes; outside moves into T3 should be set up before braking.
- GT3 any seed: fewer passes at Laguna than C. Too few now?

### Roster styles (provisional, for the user)

From risk and consistency; braking, line (U 0 → V 1), throttle, kerbs. See `roster.ts`. Late,
V-ish and aggressive: Walsh, Ruiz, Quinn, Hughes, Tanaka, Ito, Abreu. Early, U and smooth: Petrov,
Bianchi, Alvarez, Weber, Moreau, Reyes. Dlamini is the odd one: late braker (0.6) on a U line (0.3).

## Phase C: what landed (2026-11-26)

Measured against phase B batches for the watch set at 16 seeds (`baselines/phase-b/`, saved from
f36283f), paired by seed. Lap-1 contacts: Monza 5.1 → 1.3, Yas 5.1 → 4.1, MX-5 18.4 → 6.5, GT3
2.2 → 1.7, safety-car Yas 5.6 → 2.0. Contacts over the race: flat for F1, −38% GT3, −44% MX-5.
DNFs: Monza 0.88 → 0.13, MX-5 1.9 → 0.4, Yas 0.13 → 0.31. Passes −19% to −45%, and fastest laps
+0.4% to +4% (laps no longer beat the ideal; Monza most, where the tow is worth most).

- **Laps no longer beat physics** (`flatOut` in `racecraft.ts`): a car keeps speed over its plan
  only where the plan is capped by top speed, not by grip (a corner at a steady radius is flat
  too). Qualifying laps were 1.7% under the push plan at Yas; now +0.1% (−0.2% to +0.3%).
- **Lights out** (`race.ts`, `LIGHTS`, `REACTION`, `JUMP_RATE`, `LAUNCH`): the race clock starts
  at the first red light, one a second, a 0.2–3 s hold, lights out at 5.2–8 s. Reaction 0.15–0.35 s
  from consistency and racecraft; a jump start (moving before the lights go out, about 0.1 a
  race) is logged (`jump` event, a penalty once H has them). Launch: a share of the drive for 2 s
  by consistency (wheelspin, bog-down). The viewer draws the gantry; `race.lightsOut` has the time.
- **Grid side to T1** (`Craft.gridD`): every car holds its grid side down to T1's braking or its
  approach (`LAP1_HOLD_TO`); attacking and defending moves still override it. Off the grid side
  before braking: 53% of cars at B, 3% now.
- **Car size per preset** (`CAR_SIZES` in `model.ts`): F1 5.6 × 2.0, LMP and GT3 4.7 × 2.0, MX-5
  3.9 × 1.73; the field's largest is the race's `size`, and `useCarSize` (each step) sets
  `HIT_LEN`, `HIT_W`, `SIDE_GAP`, `SQUEEZE` and `ALONGSIDE` from it. Road edges keep the default
  width, so lane plans don't depend on the field. Grid slots by length (F1 8 m). The bigger F1
  cars are the main reason passes fell (Monza 4 seeds: 64 a race, 98 with the old size).
- **Rule 3 amended** (from the user's Monza seed 5 rulings): under braking, with a car alongside
  on that side, following the racing line toward it is a move too: hold your place across the
  road (`HOLD_REACH`). First into a gap owns it; taking the open side is fair.
- **Hazards and braking cars** (`controller.ts`): a spinning car is a hazard at any speed (plan to
  reach it at `SPIN_END` of its speed; the user's Monza seed 3 ruling). A braking car ahead I'm
  within `BRAKING_MARGIN` of sideways counts as in line (Jovanovic into Hughes, same race).
- **Lap 1 caution** (`LAP1_CAUTION`, `LAP1_FOLLOW`, `CONTACT_TOLERANCE`): a margin under race
  pace, 6% into T1 and 2% after at bravery 0; extra following room on lap 1 (most of the lap-1
  gain: contacts were nose to tail at 3–4 km/h); classes that tolerate bumps (MX-5 0.6, GT3 0.3,
  F1 0) keep less of it. The tolerance lever is weak: it barely moved MX-5.
- **Rolling start** (`race.start: 'rolling'`, `ROLLING`): two-wide, 150 m further back, at 35% of
  the slowest car's top speed, green when the leader reaches the line. The formation lap isn't
  driven. Open: the field reaches T1 too tight (squeezes); SC restarts are still single file.
- **Ideal race lap** in the car details (the race plan's clean-air lap at race pace, with grip and
  damage now; tyre wear comes with E).
- **Rule checks**: `tests/lap1-rules.test.ts` (amended rule 3 on lap 1, grid side, lights out).
  `tests/racecraft-rules.test.ts` limits re-pinned (see the kickoff above). Rule 1 fell from its
  15% pin to 1 of 57.
- **Safari parity** (before C proper): the viewer decodes PNGs in code (bb9c67e) and core uses an
  engine-exact `hypot` (f36283f); see Determinism.

## Phase B: what landed (2026-11-26)

Measured against Phase A batches saved for the watch set at 16 seeds (`baselines/phase-a/`,
from 61f0087; the official `baselines/*.json` are unchanged). All paired by seed.

- **Mixed strategy** (`racecraft.ts`): an attacker picks a plan by weight (`inside`, `outside`,
  `dummy`: show the inside, switch once within `DUMMY_LEAD` of braking); a defender picks a cover
  (`inside`, `mirror` the side shown, `line` to protect the exit) and early or late (within
  `LATE_LEAD` of braking, still legal). Aggression and racecraft shape the weights.
- **Reading the opponent**: each driver remembers each rival's covers and attack sides
  (`Craft.memory`); high racecraft leans against the habit (`READ_GAIN`).
- **Backing out**: when the door shuts, a brave, low-racecraft driver sometimes stays in the
  gap (`STAY_RATE`); otherwise it gives the move up as before.
- **Corner capacity** (rule 7, `cornerRoom`): no move into a corner that would make one car too
  many, checked when the move starts, at the pull-out, and while committed but not yet level.
- **Rule 3 for every car**, from half a second before braking (a move started then is still
  going under braking). **Exit room** (rule 6, `GapRuleRelax.exitRoom`, `EXIT_MARGIN`).
  **Rule 5**: a car in line behind a battle near a braking zone holds its place across the road
  and brakes with `BATTLE_BRAKE` of its braking.
- **Squeeze blame**: a squeeze off the road is the squeezer's fault only if the squeezed car was
  level (`lastTouchLevel`); else "X runs out of room beside Y". `RaceEvent.blame` records it.
- **Tow speed kept** (rule 1 bug, found by the extended check): a car over its plan's top speed
  from a tow braked down to it on pulling out, and `feasibleDelta` thought every lane too fast to
  take, so pull-outs crawled. A lane with no braking in it for the next second (`flatOut`) no
  longer limits speed. Pull-outs also start early enough to clear sideways (`PULL_LATERAL`).
- **Decision log**: `Race.decisions` (`DecisionLog`); `batch` prints each driver's choices and a
  variety score (normalised entropy of plans and covers; F1 drivers 0.8–0.95). Viewer: the
  follow panel's Racecraft row shows the latest decision for 6 s (`RaceAt.decision`,
  `decisionText`).
- **Viewer fix**: a car steering back onto the road was drawn drifting into the corner it left.

Batch, 16 seeds, Phase A → Phase B:

| Scenario | Passes | Contacts | Lap-1 contacts | Incidents | DNFs |
|---|---|---|---|---|---|
| F1 Monza | 127.5 → 115.8 | 18.8 → 9.7 | 7.9 → 5.1 | 20.0 → 10.5 | 0.50 → 0.88 |
| F1 Yas | 66.4 → 63.3 | 13.6 → 7.6 | 10.5 → 5.1 | 10.7 → 7.9 | 0.44 → 0.13 |
| GT3 Laguna | 44.4 → 35.1 | 10.4 → 3.5 | 7.7 → 2.2 | 9.7 → 5.4 | 0.44 → 0.19 |
| MX-5 Laguna | 192.4 → 187.4 | 45.9 → 34.0 | 22.4 → 18.4 | 33.1 → 27.9 | 1.56 → 1.88 |
| Safety car Yas | 34.4 → 24.1 | 8.6 → 6.9 | 6.5 → 5.6 | 8.6 → 5.3 | 0.25 → 0.13 |

Rule checks (`RULE_SEEDS=16`, F1 at Yas and Monza, 32 races), Phase A → B: rule 3 12 → 0; rule 2
15 of 938 → 2 of 818; rule 1 27 of 265 → 15 of 208; exit room 0 → 0; capacity 22 → 1; rule 5 7
of 2694 → 2 of 1907. Check changes, all agreed or explained to the user: rule 3 counts a move on
the road as well as against the line (the line moving under a car isn't a move); rule 1 counts
lifting (from `pedals`), not slowing, and not a car queued in its own lane or braking for its
own lane's corner; Monza added to all of them. Dirty air holds again: held-up races 10 with it,
5 without (16 seeds × 3 gaps), so its assertion is back, counted in races.

Seeds re-picked because the races changed: `tests/effects.test.ts` (6), `tests/view-at.test.ts` (44),
the kerb-spin check in `tests/racecraft-rules.test.ts` (3 and 4).

## Phase A: what landed (2026-11-24)

- **Lane-edge kink.** A car that began to spin turned on the spot by the racing line's slope:
  its sideways speed is relative to the line while driven, across the road once spinning.
  `toFrame` in `car.ts` converts it; contacts compare cars in the line frame (`lineSideSpeed`).
  A driven car holding the edge now eases onto it (`EDGE_STOP`, a limit on position that stores
  no sideways speed) instead of stopping dead: big sideways jumps at the edge fell by about
  half. Left: jumps when a slide, a squeeze or a push releases a car from the edge.
  Tried and reverted, because each threw cars back across the road into the car beside them:
  holding the speed across the road at zero on the edge, and converting the frame on the way
  into the run-off (that doubled contacts at Monza).
- **Kerbs** (`src/core/track/surface.ts`): a surface grip grid per node across the road (rain
  writes into it later). Kerbs (`kerbsFor`, moved from the viewer) have `KERB_GRIP` 0.9; a car
  has the mean over its tyres. The speed plans pay for it per lane (`LaneSet.grips`), about
  +0.1% lap time on the line at Monza, 0.7% at Yas. Power down near the limit on a kerb can spin
  a car (`INCIDENTS.kerbSpin*`), logged as a slide first: 0.1–0.5 a race.
  The kerbs only cost: they sit inside the road, and the line keeps `LINE_MARGIN` from the edge
  whatever the kerbs. Real kerbs give width (a wider line, a faster corner) for grip and spin
  risk, and how much kerb a driver uses is a style. Belongs with D (corner lines, styles).
- **Monza 5:27 (seed 1)**: Alvarez alongside Abreu holds his side through the chicane (inside
  into part 1, outside of part 2: the switchback), and the throttle blip between the parts is
  the racing line's own minimum-time input (79 → 98 → 65 km/h). Not a controller fault. What
  breaks a rule, maybe: Abreu runs him onto the grass on the exit. Open with the user.
- **Rule checks** (`tests/racecraft-rules.test.ts`, `[slow]`, from the race log): rule 3 (no
  move toward a pulled-out attacker under braking: 16 in 4 races, pinned), rule 2 (room at
  turn-in: 0 of 60), rule 1 (tow kept on a straight: 0 of 6), and kerbs (spins only under power on
  a kerb, logged; the grip cost). Skip slow ones while iterating with
  `npx vitest run --testNamePattern='^(?!.*\[slow\])'`.
- **Dirty-air check fails** (`tests/racing-wake.test.ts`, committed failing with the user's
  agreement). Races of 48 (16 seeds × 3 pace gaps) where the faster car is held up over 30 s:
  HEAD before A 13, dirty air off 8, slipstream off 23; after A 5, 6 and 14. Passing got much
  easier (likely the edge change: cars no longer stuck pinned to the edge) and dirty air
  hardly holds a car up now. For B to settle (and E re-tunes dirty air); the check itself is
  also all-or-nothing per seed (0 or 150–285 s stuck), so count held-up races instead.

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
keep `npm run dev` running (launch config `racing-sim-dev` in `.claude/launch.json`), add
visible output and verify it in the browser at **1x**; commit as "racing-sim: ..." and don't
push unless asked. If a check looks wrong, stop, explain and propose a change rather than
loosening it.

npm on this Mac: Artifactory may be unreachable. Install with
`npm ci --registry=https://registry.npmjs.org/ --replace-registry-host=always --no-audit`.

## Where things are today

- **Physics** (`src/core/physics/model.ts`): one model for planner and integrator (rule 1). Grip
  is `g·(grip + downforce·v²)`. `CAR_PRESETS` holds the quick configurations; scenario cars
  take `preset` and override any field.
- **Racing line** (`src/core/track/line.ts`): minimum curvature, coarse to fine. Lanes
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
  defender. Pinned at 15% of cases in `tests/racecraft-rules.test.ts`.
- Overtaking: late lunges are rare and capped, and on a corner exit nobody owns their lane (a car
  alongside gets edged out and lifts). Causes and fixes in `docs/PLAN.md` → "Overtaking bugs".
- Many Phase 4 checks use 4–8 seeds and sit near their thresholds. Use the batch runner
  (`npm run sim -- batch <scenario> --runs N`) or more seeds before reading a change into them.
  The traffic-rule checks run with the standard car, which has no downforce, so they don't
  exercise dirty air by downforce; `tests/dirty-air.test.ts` does.
